#!/usr/bin/env bash
set -eo pipefail

: "${VEHICLE_ID:?VEHICLE_ID env var is required - one container = one vehicle}"
: "${ARCH_NAV_DRIVER:?ARCH_NAV_DRIVER env var is required (e.g. mavsdk_px4, mavsdk_ardupilot)}"

# ROS 2's setup.bash references unset variables internally, incompatible
# with `set -u`, so it is intentionally left off for these two lines.
source "/opt/ros/${ROS_DISTRO}/setup.bash"
source /opt/arch_nav_gcs/install/setup.bash

set -u
exec ros2 run arch_nav_flight_plan_executor arch_nav_flight_plan_executor \
  --ros-args \
  -r __ns:="/uav_${VEHICLE_ID}" \
  -p driver:="${ARCH_NAV_DRIVER}" \
  -p config:="${ARCH_NAV_DRIVER_CONFIG:-}" \
  -p telemetry_rate_hz:="${TELEMETRY_RATE_HZ:-5.0}"
