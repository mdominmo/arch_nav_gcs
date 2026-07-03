# Per-UAV onboard image: arch_nav kernel + a MAVSDK driver + the
# arch_nav_flight_plan_executor node (from the sibling arch_nav_ros2_onboard
# repo), all built from source. One container = one vehicle; identity is
# injected purely via the VEHICLE_ID env var at `docker run` time (see
# entrypoint-uav.sh) - nothing in the kernel or drivers is modified.
#
# arch_nav_flight_plan_executor lives in its own repo (arch_nav_ros2_onboard)
# but still needs arch_nav_gcs_interfaces (the ROS 2 msg/action definitions,
# which also live in their own repo, arch_nav_ros2_interfaces, since
# gcs_backend depends on them too). So the build context for this Dockerfile
# is the PARENT of all three repos: arch_nav_ws/src/, not arch_nav_gcs/
# itself.
#
# Build from arch_nav_ws/src/:
#   docker build -f arch_nav_gcs/docker/uav.Dockerfile -t arch_nav_gcs/uav .
#
# Build args let you pick which driver(s) to compile in and pin versions:
#   --build-arg ARCH_NAV_REF=main
#   --build-arg DRIVER=px4        (px4 | ardupilot | both)
#   --build-arg MAVSDK_VERSION=2.12.9   (verify against the latest MAVSDK
#     release for your target platform before building - see
#     https://github.com/mavlink/MAVSDK/releases)

ARG ROS_DISTRO=humble

FROM ros:${ROS_DISTRO}-ros-base AS builder

ARG ARCH_NAV_REF=main
ARG PX4_DRIVER_REF=main
ARG ARDUPILOT_DRIVER_REF=main
ARG DRIVER=px4
ARG MAVSDK_VERSION=2.12.9

SHELL ["/bin/bash", "-o", "pipefail", "-c"]

RUN apt-get update && apt-get install -y --no-install-recommends \
      build-essential cmake git wget ca-certificates \
      libyaml-cpp-dev \
    && rm -rf /var/lib/apt/lists/*

# MAVSDK C++ SDK (official prebuilt .deb - required by the MAVSDK drivers).
RUN ARCH="$(dpkg --print-architecture)" && \
    wget -q "https://github.com/mavlink/MAVSDK/releases/download/v${MAVSDK_VERSION}/libmavsdk-dev_${MAVSDK_VERSION}_${ARCH}.deb" \
      -O /tmp/libmavsdk-dev.deb && \
    apt-get update && apt-get install -y --no-install-recommends /tmp/libmavsdk-dev.deb && \
    rm -f /tmp/libmavsdk-dev.deb && rm -rf /var/lib/apt/lists/*

# arch_nav kernel - plain CMake project (not a ROS 2 package), installed
# system-wide so downstream `find_package(arch_nav CONFIG REQUIRED)` calls
# resolve, exactly as documented in arch_nav_json_flight_plan's README.
RUN git clone --depth 1 --branch "${ARCH_NAV_REF}" https://github.com/mdominmo/arch_nav.git /opt/src/arch_nav && \
    cmake -B /opt/src/arch_nav/build -S /opt/src/arch_nav -DCMAKE_INSTALL_PREFIX=/usr/local -DBUILD_TESTING=OFF && \
    cmake --build /opt/src/arch_nav/build -j"$(nproc)" && \
    cmake --install /opt/src/arch_nav/build && \
    ldconfig

# MAVSDK driver plugin(s) - installed to <prefix>/lib/arch_nav/drivers,
# dynamically loaded by the kernel via ARCH_NAV_DRIVER at runtime.
RUN if [ "${DRIVER}" = "px4" ] || [ "${DRIVER}" = "both" ]; then \
      git clone --depth 1 --branch "${PX4_DRIVER_REF}" https://github.com/mdominmo/arch_nav_mavsdk_px4_driver.git /opt/src/px4_driver && \
      cmake -B /opt/src/px4_driver/build -S /opt/src/px4_driver -DCMAKE_INSTALL_PREFIX=/usr/local && \
      cmake --build /opt/src/px4_driver/build -j"$(nproc)" && \
      cmake --install /opt/src/px4_driver/build; \
    fi
RUN if [ "${DRIVER}" = "ardupilot" ] || [ "${DRIVER}" = "both" ]; then \
      git clone --depth 1 --branch "${ARDUPILOT_DRIVER_REF}" https://github.com/mdominmo/arch_nav_mavsdk_ardupilot_driver.git /opt/src/ardupilot_driver && \
      cmake -B /opt/src/ardupilot_driver/build -S /opt/src/ardupilot_driver -DCMAKE_INSTALL_PREFIX=/usr/local && \
      cmake --build /opt/src/ardupilot_driver/build -j"$(nproc)" && \
      cmake --install /opt/src/ardupilot_driver/build; \
    fi

# The ROS 2 interfaces (sibling arch_nav_ros2_interfaces repo) and the
# onboard flight-plan executor node (sibling arch_nav_ros2_onboard repo) -
# see the context note at the top of this file.
COPY arch_nav_ros2_interfaces/arch_nav_gcs_interfaces /opt/ws/src/arch_nav_gcs_interfaces
COPY arch_nav_ros2_onboard/arch_nav_flight_plan_executor /opt/ws/src/arch_nav_flight_plan_executor

WORKDIR /opt/ws
RUN source /opt/ros/${ROS_DISTRO}/setup.bash && \
    colcon build \
      --packages-select arch_nav_gcs_interfaces arch_nav_flight_plan_executor \
      --cmake-args -DCMAKE_BUILD_TYPE=Release

FROM ros:${ROS_DISTRO}-ros-base AS runtime

ARG ROS_DISTRO=humble
RUN apt-get update && apt-get install -y --no-install-recommends libyaml-cpp0.8 \
    || apt-get install -y --no-install-recommends libyaml-cpp0.7 \
    ; rm -rf /var/lib/apt/lists/*

COPY --from=builder /usr/local/lib/ /usr/local/lib/
COPY --from=builder /usr/local/include/arch_nav /usr/local/include/arch_nav
COPY --from=builder /opt/ws/install /opt/onboard_ws/install
RUN ldconfig

COPY arch_nav_gcs/docker/entrypoint-uav.sh /entrypoint-uav.sh
RUN chmod +x /entrypoint-uav.sh

ENV ROS_DISTRO=${ROS_DISTRO}
ENTRYPOINT ["/entrypoint-uav.sh"]
