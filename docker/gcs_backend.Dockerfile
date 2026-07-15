# GCS backend image: Planner + Dispatcher + Coordinator (REST/WebSocket API).
# Does NOT link the arch_nav C++ kernel - only talks ROS 2 to the onboard
# per-UAV nodes - so this image only needs rclpy + the interfaces package.
#
# arch_nav_gcs_interfaces lives in the sibling arch_nav_ros2_interfaces repo,
# under onboard/managers/ at the arch_nav_ws workspace root (this repo,
# arch_nav_gcs, lives under centralized_software/) - so the build context for
# this Dockerfile is the arch_nav_ws root, not this repo's own root.
#
# Build from the arch_nav_ws root:
#   docker build -f centralized_software/arch_nav_gcs/docker/gcs_backend.Dockerfile -t arch_nav_gcs/gcs_backend .

ARG ROS_DISTRO=humble
FROM ros:${ROS_DISTRO}-ros-base

ARG ROS_DISTRO=humble
ENV ROS_DISTRO=${ROS_DISTRO}

SHELL ["/bin/bash", "-o", "pipefail", "-c"]

RUN apt-get update && apt-get install -y --no-install-recommends python3-pip \
    && rm -rf /var/lib/apt/lists/*

COPY onboard/managers/arch_nav_ros2_interfaces/arch_nav_gcs_interfaces /opt/ws/src/arch_nav_gcs_interfaces
COPY centralized_software/arch_nav_gcs/backend /opt/ws/src/backend

WORKDIR /opt/ws
RUN pip3 install --no-cache-dir \
      "fastapi>=0.110" "uvicorn[standard]>=0.27" "pydantic>=2" "scipy" "ortools>=9.9" "websockets>=12"

RUN source /opt/ros/${ROS_DISTRO}/setup.bash && \
    colcon build --packages-select arch_nav_gcs_interfaces gcs_backend

COPY centralized_software/arch_nav_gcs/docker/entrypoint-gcs-backend.sh /entrypoint-gcs-backend.sh
RUN chmod +x /entrypoint-gcs-backend.sh

EXPOSE 8000
ENTRYPOINT ["/entrypoint-gcs-backend.sh"]
