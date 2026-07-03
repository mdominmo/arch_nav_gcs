# ROS 2 interface & naming reference

This is the source of truth for how `arch_nav_gcs` names and shapes its ROS 2
wire contract. `arch_nav` (the kernel) and its drivers have no ROS 2
dependency and define none of this themselves — everything below was
designed from scratch for this repo, so keep it consistent as the system
grows.

## 1. Vehicle identity

Each UAV has a `vehicle_id`: a bare token matching `^[a-zA-Z0-9_]+$` (e.g.
`1`, `uav1`), injected via the `VEHICLE_ID` env var at container launch (see
`docker/entrypoint-uav.sh`).

The onboard `arch_nav_flight_plan_executor` node is always launched into the
ROS 2 namespace `/uav_<vehicle_id>` (`-r __ns:=/uav_<id>`). The node derives
its own `vehicle_id` from `get_namespace()` (stripping the `/uav_` prefix) as
the source of truth, falling back to an explicit `vehicle_id` parameter only
when run outside that namespace convention (local dev). This avoids two
representations of the same fact (namespace vs. a separately-set param)
drifting apart.

The `gcs_backend`'s `GCS_KNOWN_VEHICLES` env var (comma-separated) uses the
same bare `vehicle_id` values, e.g. `GCS_KNOWN_VEHICLES=1,2`. The dispatcher
builds each vehicle's topic/action names as `/uav_<vehicle_id>/...` — do not
put `uav_` in `GCS_KNOWN_VEHICLES` itself.

## 2. Interface naming table

| Interface | Type | Resolved name |
|---|---|---|
| Mission execution | `arch_nav_gcs_interfaces/action/ExecuteFlightPlan` | `/uav_<id>/flight_plan_executor/execute_flight_plan` |
| Telemetry | `arch_nav_gcs_interfaces/msg/VehicleTelemetry` | `/uav_<id>/flight_plan_executor/telemetry` |

Both are owned by the onboard node named `flight_plan_executor`, running in
namespace `/uav_<id>`.

## 3. Enum value tables

`VehicleTelemetry`'s `arm_state`, `control_state`, and `operation_status`
fields use **exactly the same integer values as `arch_nav::constants::*`** —
not renumbered, so there is only one place (the kernel headers) that owns
these mappings:

| `arm_state` (int8) | meaning |
|---|---|
| -1 | UNKNOWN |
| 0 | DISARMED |
| 1 | ARMED |

| `control_state` (int8) | meaning |
|---|---|
| -1 | UNKNOWN |
| 0 | KERNEL_CONTROLLED |
| 1 | EXTERNAL |

| `operation_status` (int8) | meaning |
|---|---|
| -2 | HANDOVER |
| -1 | DISARMED |
| 0 | IDLE |
| 1 | RUNNING |
| 2 | FAILED |
| 3 | SUPERVISED |

`executor_state` (uint8) is specific to this repo's `FlightPlanExecutor` (no
kernel equivalent):

| `executor_state` | meaning |
|---|---|
| 0 | IDLE_NO_MISSION |
| 1 | WAITING_ARM |
| 2 | ARMING |
| 3 | WAITING_IDLE_TO_START_OP |
| 4 | EXECUTING_OPERATION |
| 5 | CANCELING |
| 6 | DONE |

The GCS backend's `VehicleRegistry.is_busy()` cache treats states 1-5 as
busy. This cache is a UI hint only — see §5.

## 4. `mission_id` correlation

The GCS backend generates a `mission_id` (UUID4) per dispatched mission. It
threads through: REST dispatch request/response → `ExecuteFlightPlan` action
goal (`goal.mission_id`) → action feedback is correlated by the goal handle
itself → `VehicleTelemetry.active_mission_id` while the mission is in flight
→ WebSocket `mission_event` messages (`mission_id` field). Use it to
correlate a REST call with the WebSocket events it produces.

## 5. Busy-vehicle enforcement

The onboard node's action server (`handle_goal`) is the single source of
truth for whether a vehicle can accept a new mission: it rejects a second
goal while one is executing, and validates the flight-plan JSON *before*
accepting. The GCS backend's `VehicleRegistry.is_busy()` is a
telemetry-derived cache for fast UI feedback only — every dispatch request
still round-trips through the actual action-goal accept/reject outcome,
which becomes the REST response (`202` accepted / `409` rejected). Never
special-case the cache to short-circuit a dispatch attempt.

## 6. Shared JSON flight-plan schema

`ExecuteFlightPlan.Goal.flight_plan_json` uses **the exact same JSON schema**
as `arch_nav_json_flight_plan`'s mission files:

```json
{
  "operations": [
    { "takeoff": { "height": 10.0, "frame": "LOCAL_NED" } },
    { "change_yaw": { "yaw_rad": 3.14159, "frame": "BODY_FCS" } },
    { "waypoints": [ { "latitude": 52.1, "longitude": -6.6, "altitude": 12.0 } ] },
    { "set_roi": { "latitude": 52.1, "longitude": -6.6, "altitude": 0.0, "frame": "GLOBAL_WGS84" } },
    { "land": {} }
  ]
}
```

`waypoints` may also be `{ "frame": "...", "items": [...] }`. Reference
frames: `GLOBAL_WGS84`, `LOCAL_NED`, `LOCAL_ENU`, `BODY_FCS`. Defaults:
`takeoff.frame = LOCAL_NED`, `change_yaw.frame = BODY_FCS`,
`waypoints.frame = GLOBAL_WGS84`, `set_roi.frame = GLOBAL_WGS84`.

This schema is **independently implemented in three places** — the
`arch_nav_json_flight_plan` README/parser (unmodified, used only as a
template), `arch_nav_flight_plan_executor`'s `FlightPlanParser` (C++, in the
sibling `arch_nav_ros2_onboard` repo), and `backend/gcs_backend`'s
`gcs_backend.models.mission` (Pydantic). A schema change must be made in the
latter two consistently; the first is out of scope to touch per the
project's constraint that `arch_nav` and its existing satellite packages are
never modified.

## 7. REST / WebSocket routes (frontend-facing, `gcs_backend`)

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/v1/vehicles` | List known vehicles + busy/telemetry summary |
| GET | `/api/v1/vehicles/{id}` | Full detail incl. latest telemetry |
| POST | `/api/v1/vehicles/{id}/missions` | Dispatch a `MissionPlan` (202 accepted / 409 rejected) |
| DELETE | `/api/v1/vehicles/{id}/missions/active` | Cancel the vehicle's active mission |
| GET | `/api/v1/planning/strategies` | List registered `{task_type: [strategy_name, ...]}` |
| POST | `/api/v1/planning/assign` | Dry-run assignment proposal, does not dispatch |
| POST | `/api/v1/planning/assign_and_dispatch` | Assign then dispatch each mission; per-vehicle partial-failure results |
| WS | `/ws/vehicles` | `registry_snapshot` on connect, then `vehicle_telemetry` / `mission_event` pushes |

## 8. QoS

Telemetry publisher uses `rclcpp::QoS(5)` (reliable, depth 5, not
best-effort) — this is small, low-rate state data, not a sensor stream.
Publish rate is the node's `telemetry_rate_hz` parameter (default `5.0`).

## 9. Versioning

`arch_nav_gcs_interfaces` is versioned independently of the other packages
in this repo. Breaking wire-format changes (removing/renaming a field,
changing an enum's meaning) must bump its version; additive changes (new
optional field, new operation type) should not require action/topic name
changes.

## 10. Future extension points

- **New task types**: register a new `PlanningStrategy` in
  `gcs_backend.planner.registry.PlannerRegistry` and a matching builder in
  `gcs_backend.coordinator.mission_builder.MissionBuilderRegistry` — no
  changes needed to the dispatcher, onboard node, or wire schema.
- **New operation types**: `ExecuteFlightPlan.Feedback`'s generic
  `progress_current`/`progress_target`/`detail` fields already accommodate
  operation types beyond takeoff/waypoints without a message-shape change;
  only `FlightPlanParser` (C++) and `gcs_backend.models.mission` (Python)
  need the new operation's fields added, per §6.
- **Dynamic vehicle discovery**: this phase uses a static
  `GCS_KNOWN_VEHICLES` list; replacing it with ROS graph introspection
  (`ros2 node list` / `ros2 topic list` pattern matching against
  `/uav_*/flight_plan_executor/...`) is a documented future enhancement, not
  built here to avoid startup-ordering races between `gcs_backend` and the
  onboard containers.
