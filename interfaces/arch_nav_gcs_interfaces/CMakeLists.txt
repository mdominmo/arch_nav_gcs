cmake_minimum_required(VERSION 3.8)
project(arch_nav_gcs_interfaces)

find_package(ament_cmake REQUIRED)
find_package(rosidl_default_generators REQUIRED)
find_package(std_msgs REQUIRED)
find_package(action_msgs REQUIRED)

rosidl_generate_interfaces(${PROJECT_NAME}
  "action/ExecuteFlightPlan.action"
  "msg/VehicleTelemetry.msg"
  DEPENDENCIES std_msgs action_msgs
)

ament_package()
