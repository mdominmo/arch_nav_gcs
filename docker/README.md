# Docker packaging

- `gcs_backend.Dockerfile` — Planner/Dispatcher/Coordinator + REST/WebSocket API. No `arch_nav` kernel dependency, but does depend on `arch_nav_gcs_interfaces` from the sibling repo `arch_nav_ros2_interfaces`, so **this Dockerfile's build context is `arch_nav_ws/src/`, not this repo's root** — see the note at the top of the file.
- `uav.Dockerfile` — one instance per UAV: builds `arch_nav` + a MAVSDK driver + `arch_nav_flight_plan_executor` from source. That node lives in the sibling repo `arch_nav_ros2_onboard`, and also needs `arch_nav_gcs_interfaces` from `arch_nav_ros2_interfaces` — so **this Dockerfile's build context is also `arch_nav_ws/src/`**. Vehicle identity is injected purely via the `VEHICLE_ID` env var (see `entrypoint-uav.sh`) — nothing in the kernel or drivers is modified.
- `frontend.Dockerfile` — React + TypeScript + MapLibre GL JS UI. All dev/build/test happens through this image (no local node/npm expected). `dev` target runs the Vite dev server; `production` target builds static assets and serves them via nginx, reverse-proxying `/api/` and `/ws/` to the `gcs_backend` service (see `nginx.conf`) so the frontend needs no CORS configuration and uses relative URLs.
- `docker-compose.yml` — local dev stack: `gcs_backend` + `frontend` + two `uav_*` services, proving the packaging/wiring. Vehicle flight itself is **not** exercised — see the note in the compose file and `docs/topics.md`; PX4 SITL integration is the next phase.

## ROS 2 discovery across containers

ROS 2 Humble's default RMW (Fast-DDS) uses UDP multicast discovery, which generally works on a Compose user-defined bridge network (as used here). If discovery proves flaky in your environment, the documented fallback is:
- Align `ROS_DOMAIN_ID` across all services (unset = domain 0 for everyone, which is fine for a single dev stack).
- Switch to CycloneDDS with a static peer list (`RMW_IMPLEMENTATION=rmw_cyclonedds_cpp` + a `CYCLONEDDS_URI` XML config listing each service's container name/IP).

## Building images

```bash
# frontend: context is the arch_nav_gcs repo root (no cross-repo dependency)
docker build -f docker/frontend.Dockerfile --target production -t arch_nav_gcs/frontend ..

# gcs_backend and uav: context must be arch_nav_ws/src/ (parent of
# arch_nav_gcs, arch_nav_ros2_interfaces, and arch_nav_ros2_onboard), since
# they copy files from sibling repos
docker build -f docker/gcs_backend.Dockerfile -t arch_nav_gcs/gcs_backend ../..
docker build -f docker/uav.Dockerfile -t arch_nav_gcs/uav ../..

docker-compose -f docker/docker-compose.yml up --build   # or `docker compose` if the plugin is installed
```

Frontend served at http://localhost:8080, `gcs_backend` REST/WS directly at http://localhost:8000.

`uav.Dockerfile` build args (see the file header for the full list): `DRIVER` (`px4` | `ardupilot` | `both`), `MAVSDK_VERSION`, and `*_REF` args to pin the `arch_nav`/driver git refs. `MAVSDK_VERSION` should be checked against the [latest MAVSDK release](https://github.com/mavlink/MAVSDK/releases) for your target platform before building.
