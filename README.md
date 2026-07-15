# arch_nav_gcs

Ground Control Station for multi-UAV missions built on the [arch-nav](https://github.com/mdominmo/arch_nav) navigation kernel.

## Layout

| Path | What |
|---|---|
| `backend/gcs_backend/` | GCS backend: Planner (task/vehicle assignment) + Dispatcher (ROS 2 action clients) + Coordinator (REST/WebSocket API) |
| `docker/` | Dockerfiles + `docker-compose.yml` for the GCS-backend and frontend images |
| `docs/topics.md` | ROS 2 naming convention, enum mappings, shared JSON flight-plan schema, REST/WebSocket route table |
| `frontend/` | React + TypeScript + MapLibre GL JS UI: view selector (dark/light mode), map with waypoint placement/editing, UAS selector + mission dispatch popup, UAS info, operation log |

`gcs_backend` depends directly on **`arch_nav_ros2_interfaces`** (the ROS 2 action/message definitions, the wire contract), which lives in the sibling repo `arch_nav_ros2_interfaces` under `onboard/managers/` at the `arch_nav_ws` workspace root, resolved as a colcon workspace sibling (the same way `arch_nav_mavsdk_px4_driver` depends on `arch_nav`).

The other side of that wire contract is `arch_nav_flight_plan_executor` (repo `arch_nav_ros2_onboard`, also under `onboard/managers/`), the per-UAV onboard node — `gcs_backend` doesn't build or depend on it directly, it only needs the shared interfaces package. The onboard node itself is built as part of the onboard container, see `onboard/docker/Dockerfile` at the workspace root.

See `docs/topics.md` for the full interface reference before adding a new topic, action, or REST route.

## Quick start (backend, no vehicle required)

```bash
source /opt/ros/humble/setup.bash
colcon build --packages-select arch_nav_ros2_interfaces arch_nav_flight_plan_executor gcs_backend
source install/setup.bash
GCS_KNOWN_VEHICLES=1 ros2 run gcs_backend gcs_backend
# in another terminal: curl http://localhost:8000/api/v1/vehicles
```

Running a real mission additionally requires an onboard `arch_nav_flight_plan_executor` instance connected to a live or SITL autopilot — built/run separately from `onboard/docker/Dockerfile` at the workspace root (see its header comment), not from this repo.

## Quick start (full stack, Docker)

The frontend has no local dev workflow outside Docker — build/run/test it through `docker/frontend.Dockerfile` (see `docker/README.md`):

```bash
docker-compose -f docker/docker-compose.yml up --build
# open http://localhost:8080
```

Or use `scripts/run_gcs.sh` from the workspace root.