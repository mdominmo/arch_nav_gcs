# GCS backend image: Planner + Dispatcher + Coordinator (REST/WebSocket API).
# Does NOT link the arch_nav C++ kernel - only talks ROS 2 to the onboard
# per-UAV nodes - so this image only needs rclpy + the interfaces package.
#
# Build from the repo root:
#   docker build -f docker/gcs_backend.Dockerfile -t arch_nav_gcs/gcs_backend ..

ARG ROS_DISTRO=humble
FROM ros:${ROS_DISTRO}-ros-base

ARG ROS_DISTRO=humble
ENV ROS_DISTRO=${ROS_DISTRO}

SHELL ["/bin/bash", "-o", "pipefail", "-c"]

RUN apt-get update && apt-get install -y --no-install-recommends python3-pip \
    && rm -rf /var/lib/apt/lists/*

COPY interfaces /opt/ws/src/interfaces
COPY backend /opt/ws/src/backend

WORKDIR /opt/ws
RUN pip3 install --no-cache-dir \
      "fastapi>=0.110" "uvicorn[standard]>=0.27" "pydantic>=2" "scipy" "websockets>=12"

RUN source /opt/ros/${ROS_DISTRO}/setup.bash && \
    colcon build --packages-select arch_nav_gcs_interfaces gcs_backend

COPY docker/entrypoint-gcs-backend.sh /entrypoint-gcs-backend.sh
RUN chmod +x /entrypoint-gcs-backend.sh

EXPOSE 8000
ENTRYPOINT ["/entrypoint-gcs-backend.sh"]
