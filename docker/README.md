# Docker packaging

- `gcs_backend.Dockerfile` — Planner/Dispatcher/Coordinator + REST/WebSocket API. No `arch_nav` kernel dependency, but does depend on `arch_nav_gcs_interfaces` from the sibling repo `arch_nav_ros2_interfaces` (under `onboard/managers/`), so **this Dockerfile's build context is the `arch_nav_ws` workspace root, not this repo's root** — see the note at the top of the file.
- `frontend.Dockerfile` — React + TypeScript + MapLibre GL JS UI. All dev/build/test happens through this image (no local node/npm expected). `dev` target runs the Vite dev server; `production` target builds static assets and serves them via nginx, reverse-proxying `/api/` and `/ws/` to the `gcs_backend` service (see `nginx.conf`) so the frontend needs no CORS configuration and uses relative URLs.
- `docker-compose.yml` — local dev stack: `gcs_backend` + `frontend` only. Per-UAV onboard containers (`arch_nav` + a MAVSDK driver + the obstacle avoidance supervisor + `arch_nav_flight_plan_executor`) are owned by `onboard/docker/Dockerfile`, not duplicated here — build/run that separately and point `GCS_KNOWN_VEHICLES` at the same vehicle IDs.

## ROS 2 discovery across containers

ROS 2 Humble's default RMW (Fast-DDS) uses UDP multicast discovery, which generally works on a Compose user-defined bridge network (as used here). If discovery proves flaky in your environment, the documented fallback is:
- Align `ROS_DOMAIN_ID` across all services (unset = domain 0 for everyone, which is fine for a single dev stack).
- Switch to CycloneDDS with a static peer list (`RMW_IMPLEMENTATION=rmw_cyclonedds_cpp` + a `CYCLONEDDS_URI` XML config listing each service's container name/IP).

## Building images

```bash
# frontend: context is the arch_nav_gcs repo root (no cross-repo dependency)
docker build -f docker/frontend.Dockerfile --target production -t arch_nav_gcs/frontend ..

# gcs_backend: context must be the arch_nav_ws workspace root (common
# ancestor of arch_nav_gcs under centralized_software/, and
# arch_nav_ros2_interfaces under onboard/managers/), since it copies files
# from the sibling repo
docker build -f docker/gcs_backend.Dockerfile -t arch_nav_gcs/gcs_backend ../../..

docker-compose -f docker/docker-compose.yml up --build   # or `docker compose` if the plugin is installed
```

Frontend served at http://localhost:8080, `gcs_backend` REST/WS directly at http://localhost:8000.

For the onboard container (one per UAV: `arch_nav` + a MAVSDK driver + the OAS supervisor + `arch_nav_flight_plan_executor`), see `onboard/docker/Dockerfile` at the workspace root — build args, entrypoint env vars (`VEHICLE_ID`, `ARCH_NAV_DRIVER`, `ARCH_NAV_DRIVER_CONFIG`), and driver/supervisor ref pinning are documented in its header comment.
