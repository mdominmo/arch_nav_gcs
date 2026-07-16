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
| Mission execution | `arch_nav_ros2_interfaces/action/ExecuteFlightPlan` | `/uav_<id>/flight_plan_executor/execute_flight_plan` |
| Telemetry | `arch_nav_ros2_interfaces/msg/VehicleTelemetry` | `/uav_<id>/flight_plan_executor/telemetry` |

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

`mission_event` messages with `event == "progress"` also carry
`ExecuteFlightPlan.action`'s Feedback fields verbatim: `operation_type`,
`operation_index`, `progress_current`, `progress_target` (all `null` on
every other event). For `operation_type == "WAYPOINT_FOLLOWING"`,
`progress_current` is the 0-based index of the waypoint the vehicle just
reached — this is the real, already-computed
`MAVSDK::subscribe_mission_progress` signal threaded through
`dispatcher_node.py`'s `feedback_callback`, not a client-side distance
calculation. The frontend's `VehiclesContext` exposes it as
`VehicleState.currentWaypointIndex` (reset to `null` on `"accepted"` and on
any terminal event), which `MapView` uses to prune the already-traveled
part of a confirmed plan's route line.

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

Multi-stop routes produced by the global planner (§11) reuse this same
`items: [...]` list unchanged — a `VehicleRoute`'s ordered `stops` are
flattened into one `waypoints` operation's `items`, in order. No onboard/wire
schema change was needed for multi-waypoint routing; this is an additive use
of an already-supported shape, not a new one (see §9).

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
| POST | `/api/v1/planning/confirm` | Dispatch a previously-computed `AssignmentProposal` verbatim (echoed back by the client) — no re-planning; per-vehicle partial-failure results |
| WS | `/ws/vehicles` | `registry_snapshot` on connect, then `vehicle_telemetry` / `mission_event` pushes |

`assign`/`assign_and_dispatch`'s request body accepts an optional
`vehicle_count: int | None`, capping how many of the eligible vehicles the
strategy may use. The caller only ever sends a number — never a
pre-selected subset of vehicle ids — the strategy itself decides *which*
ones, as part of the same optimization it already does for routing/
assignment. See §11.

It also accepts an optional `formation_diameter_m: float | None`, consumed
only by the `VRP min-sum` strategy (see §11) — ignored by every other
strategy.

## 8. QoS

Telemetry publisher uses `rclcpp::QoS(5)` (reliable, depth 5, not
best-effort) — this is small, low-rate state data, not a sensor stream.
Publish rate is the node's `telemetry_rate_hz` parameter (default `5.0`).

## 9. Versioning

`arch_nav_ros2_interfaces` is versioned independently of the other packages
in this repo. Breaking wire-format changes (removing/renaming a field,
changing an enum's meaning) must bump its version; additive changes (new
optional field, new operation type) should not require action/topic name
changes.

The planning-flow DTOs in §11 (`RouteStop`/`VehicleRoute`/`AssignmentProposal`/
etc.) went through one free breaking redesign (the old single-`task_label`-
per-vehicle `Assignment` shape was replaced outright, not extended) precisely
*because* they had zero consumers at the time — nothing in the frontend
called `/api/v1/planning/*` yet. That is a one-time exception, not a
precedent: now that the frontend depends on this shape, further changes to
these DTOs must follow the same breaking-vs-additive discipline as the rest
of this document.

## 11. Planning-flow DTOs (`gcs_backend.models.assignment`)

A vehicle is assigned an ordered **route** (one or more stops), not a single
task — this is what lets a 1-stop Hungarian assignment and an N-stop VRP
route share one shape:

| Type | Fields | Notes |
|---|---|---|
| `RouteStop` | `task_label`, `waypoint`, `order` (0-based), `leg_distance_m` | One stop within a vehicle's route |
| `VehicleRoute` | `vehicle_id`, `stops: list[RouteStop]`, `total_distance_m` | `stops` must be non-empty and ordered `0..N-1` contiguously (validated) |
| `ExcludedVehicle` | `vehicle_id`, `reason: "busy" \| "no_telemetry"` | Filtered out **before** reaching the planning strategy — never offered a route at all |
| `PlanResult` | `routes`, `unassigned_vehicle_ids`, `unassigned_task_labels` | Pure output of `PlanningStrategy.plan()` — no orchestration metadata, a strategy cannot fabricate a `proposal_id` or `excluded_vehicles` |
| `AssignmentProposal` | `proposal_id`, `task_type`, `strategy`, `generated_at`, `routes`, `unassigned_vehicle_ids`, `unassigned_task_labels`, `excluded_vehicles` | Coordinator-authored envelope (`PlanResult` + metadata), returned by `POST /assign`. A `vehicle_id` appears in exactly one of `routes`/`excluded_vehicles`/`unassigned_vehicle_ids` (validated) |
| `ProposalDispatchResult` | `proposal_id`, `results: list[DispatchResult]` | Returned by both `POST /assign_and_dispatch` and `POST /confirm` |

`unassigned_vehicle_ids` vs `excluded_vehicles` answer different questions:
"the strategy considered this vehicle and gave it nothing" vs "this vehicle
was never offered to the strategy at all" (busy, or no telemetry yet).

**Preview-then-confirm, without re-planning**: `POST /assign` is a pure dry
run (`Coordinator.propose_assignment`, no dispatch side effects). The client
is expected to render that `AssignmentProposal` for operator review, then
echo it back **verbatim** to `POST /confirm`
(`Coordinator.dispatch_proposal`), which dispatches each `VehicleRoute`
exactly as previewed — it does not re-derive the assignment from the
original `tasks`/`vehicle_ids`, so the dispatched plan can never silently
differ from what was shown. Each `RouteStop` already carries its resolved
`Waypoint`, so no join back to the original task list is needed either.
Staleness between preview and confirm (e.g. a vehicle went busy in the
interim) is still caught — per vehicle, not all-or-nothing — by
`dispatch_mission`'s real action-goal accept/reject round-trip (§5); this is
never bypassed.

`Task` (`gcs_backend.models.assignment`) carries `label`, `waypoint`,
`task_type`, and `priority: int = 0` — 0 is highest priority, larger numbers
are lower priority. Only `HungarianWaypointStrategy` consults it today;
`VrpMinSumStrategy` and `VrpMTSPStrategy` ignore it since neither ever
leaves a task unassigned in the first place.

Three `PlanningStrategy` implementations exist today, all `task_type="waypoint"`
so they share one `MissionBuilderRegistry` builder (`build_waypoint_route`):
- `hungarian` (`HungarianWaypointStrategy`) — 1:1 bipartite matching
  (`scipy.optimize.linear_sum_assignment`, cost = haversine distance),
  produces single-stop routes, can leave leftovers on either side. When
  tasks outnumber eligible vehicles, tasks are matched in ascending
  `priority` tiers: all priority-0 tasks compete for vehicles first (an
  optimal distance matching among themselves), then whatever vehicles are
  still free are offered to priority-1 tasks, and so on — a lower-priority
  task can never take a vehicle a higher-priority task still needs. Within
  one tier (including the common case where every task shares the default
  priority) selection is purely distance-optimal, unchanged from before
  priority existed.
- `VRP min-sum` (`VrpMinSumStrategy`) — computes ONE distance-optimal open
  tour through every waypoint (an OR-Tools single-vehicle open TSP with
  mandatory visits, starting from the centroid of the eligible fleet), then
  sends *every* selected vehicle along that same tour in a rigid formation:
  each vehicle occupies a fixed slot on a circle of `formation_diameter_m`
  centered on each waypoint (including the final one, so the landing point
  is spaced out too), computed via the great-circle "destination point given
  bearing and distance" formula (`planner/geo.destination_point`). This is
  what "min-sum" always optimized (the single shared tour minimizes total
  distance) — the difference from before is that the whole selected fleet
  now flies it together instead of only the nearest vehicle, leaving the
  rest idle. With a single vehicle in the formation, or `formation_diameter_m
  <= 0`, no offset is applied (identical to the un-formationed waypoint).
- `VRP mTSP` (`VrpMTSPStrategy`) — Google OR-Tools routing solver
  (`ortools.constraint_solver.pywrapcp`), partitions and orders *every* task
  across the eligible fleet into open (no-return-leg) multi-stop routes; task
  nodes are mandatory (no `AddDisjunction`), so it never leaves a task
  unassigned as long as at least one vehicle is eligible. Unlike a plain
  min-sum VRP (which has no term discouraging concentrating every task onto
  a single vehicle — see below), this strategy adds a load-balancing term to
  the objective: minimize `sum_v L_v + lambda * (max_v L_v - min_v L_v)`,
  where `L_v` is vehicle `v`'s route length. The second term is implemented
  via OR-Tools' `RoutingDimension.SetGlobalSpanCostCoefficient` on a
  `Distance` dimension, with `lambda = len(vehicles)` (the eligible fleet
  size) so the two terms stay comparable in magnitude regardless of fleet
  size. This is the standard **min-max mTSP** formulation for parallel
  multi-agent routing — a plain min-sum objective has no guarantee of using
  more than one vehicle (França, Gendreau, Laporte & Müller, "The
  m-traveling salesman problem with minmax objective", *Transportation
  Science* 29(3), 1995; Bertazzi, Golden & Wang, "Min–max vs. min–sum
  vehicle routing: A worst-case analysis", *European Journal of Operational
  Research* 240(2), 2015, quantify exactly this pathology). The same
  objective applied specifically to multi-UAV routing is in Avellar,
  Pereira, Pimenta & Iscold, "Multi-UAV Routing for Area Coverage and Remote
  Sensing with Minimum Time", *Sensors* 15(11), 2015. This span-coefficient
  penalty is a soft balance, not a hard "minimize the max" objective — OR-
  Tools' local-search metaheuristics need a non-degenerate gradient signal,
  which a hard min-max lacks (many solutions tie on the same max value).

  This balancing objective assumes a **homogeneous cruise speed across the
  fleet** — distance-span and time-span are only equivalent when every
  vehicle flies at the same speed (the shared speed constant cancels out of
  both the max and the min terms). This holds for the fleet as configured
  today: both `arch_nav_mavsdk_px4_driver` and
  `arch_nav_mavsdk_ardupilot_driver` ship the same `default_speed_m_s: 5.0`
  in their `mavsdk_config.yaml`, and `gcs_backend` has no visibility into
  per-vehicle speed today (`VehicleSnapshot`/`TelemetryDTO` carry no speed
  field). Supporting heterogeneous per-vehicle speeds would require
  threading that value from each driver's config through telemetry up to
  the GCS (touching `arch_nav_ros2_interfaces` and the MAVSDK drivers'
  telemetry publisher) and switching the balanced dimension from distance to
  `distance / vehicle_speed` (a per-vehicle transit callback, OR-Tools'
  standard "heterogeneous fleet VRP" pattern) — not done as part of this
  change.

`PlanningStrategy.plan()` takes an optional `vehicle_count: int | None` -
when given, it caps how many of the eligible vehicles the plan may use,
with the strategy itself choosing which ones as part of its own
optimization criteria (never a frontend pre-filter):
- `HungarianWaypointStrategy` computes the same full optimal matching as
  always, then keeps only its `vehicle_count` cheapest pairs (the rest fall
  through to `unassigned_vehicle_ids`/`unassigned_task_labels`, same as any
  other leftover).
- `VrpMinSumStrategy` picks the `vehicle_count` vehicles nearest to the
  fleet centroid to join the formation; the rest fall through to
  `unassigned_vehicle_ids`.
- `VrpMTSPStrategy` adds a hard constraint to the CP model — a vehicle
  is "used" iff its route's first hop doesn't go straight to its own end
  node, and the sum of those booleans across all vehicles is constrained to
  `<= vehicle_count` (`solver.MakeIsDifferentCstVar` + `solver.Add`). This
  is an exact cap the solver satisfies while still optimizing the balanced
  objective above, not a soft nudge via fixed per-vehicle costs.

## 12. Future extension points

- **New planning strategies**: register a new `PlanningStrategy` in
  `gcs_backend.planner.registry.PlannerRegistry`. Registration order in
  `main.py` sets the default (`PlannerRegistry.get()` returns the
  first-registered strategy for a `task_type` when none is specified) —
  `hungarian` is registered before `VRP min-sum`/`VRP mTSP` so it stays the
  default.
- **New task types**: also register a matching builder in
  `gcs_backend.coordinator.mission_builder.MissionBuilderRegistry` via
  `register_route(task_type, builder)` — no changes needed to the
  dispatcher, onboard node, or wire schema.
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
