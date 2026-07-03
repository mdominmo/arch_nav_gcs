#!/usr/bin/env bash
set -eo pipefail

# ROS 2's setup.bash references unset variables internally, incompatible
# with `set -u`, so it is intentionally left off for these two lines.
source "/opt/ros/${ROS_DISTRO}/setup.bash"
source /opt/ws/install/setup.bash

set -u
exec ros2 run gcs_backend gcs_backend
