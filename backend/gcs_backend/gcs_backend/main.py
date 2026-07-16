"""Process wiring for the gcs_backend: rclpy spins on a dedicated background
thread while FastAPI/uvicorn owns the main thread's asyncio loop (see
gcs_backend/dispatcher/ros_asyncio_bridge.py for how calls cross between
them). Vehicle discovery is config-driven (GCS_KNOWN_VEHICLES) for this
phase, not ROS-graph introspection - see docs/topics.md.
"""
from __future__ import annotations

import threading

import rclpy
import uvicorn
from rclpy.executors import SingleThreadedExecutor

from gcs_backend.api.app import create_app
from gcs_backend.config import load_config
from gcs_backend.coordinator.coordinator import Coordinator
from gcs_backend.coordinator.events import EventBus
from gcs_backend.coordinator.mission_builder import MissionBuilderRegistry, build_waypoint_route
from gcs_backend.coordinator.registry import VehicleRegistry
from gcs_backend.dispatcher.dispatcher_node import DispatcherNode
from gcs_backend.planner.hungarian_waypoint import HungarianWaypointStrategy
from gcs_backend.planner.registry import PlannerRegistry
from gcs_backend.planner.vrp_min_sum import VrpMinSumStrategy
from gcs_backend.planner.vrp_mtsp import VrpMTSPStrategy


def main() -> None:
    cfg = load_config()

    rclpy.init()

    registry = VehicleRegistry(cfg.known_vehicle_ids)
    event_bus = EventBus()

    planner_registry = PlannerRegistry()
    # Registration order matters: PlannerRegistry.get() defaults to the
    # first-registered strategy for a task_type when none is specified -
    # Hungarian stays the default, matching prior behavior.
    planner_registry.register(HungarianWaypointStrategy())
    planner_registry.register(VrpMinSumStrategy())
    planner_registry.register(VrpMTSPStrategy())

    mission_builder = MissionBuilderRegistry()
    mission_builder.register_route("waypoint", build_waypoint_route)

    coordinator = Coordinator(
        registry=registry,
        planner_registry=planner_registry,
        mission_builder=mission_builder,
        event_bus=event_bus,
    )

    node = DispatcherNode(
        cfg.known_vehicle_ids,
        on_telemetry=coordinator.on_telemetry,
        on_mission_event=coordinator.on_mission_event,
    )
    coordinator.dispatcher = node

    executor = SingleThreadedExecutor()
    executor.add_node(node)
    ros_thread = threading.Thread(target=executor.spin, daemon=True)
    ros_thread.start()

    app = create_app(coordinator, cors_origins=cfg.cors_origins)

    try:
        uvicorn.run(app, host=cfg.host, port=cfg.port)
    finally:
        executor.shutdown()
        node.destroy_node()
        rclpy.shutdown()
        ros_thread.join(timeout=2)


if __name__ == "__main__":
    main()
