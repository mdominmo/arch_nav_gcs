"""rclpy node owning one ActionClient + one telemetry Subscription per known
vehicle. vehicle_id here is the bare id (e.g. "1"), matching what the
onboard node resolves from its namespace: /uav_<vehicle_id>.
See docs/topics.md for the full naming convention.
"""
from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Callable

import rclpy
from rclpy.action import ActionClient
from rclpy.node import Node

from arch_nav_ros2_interfaces.action import ExecuteFlightPlan
from arch_nav_ros2_interfaces.msg import VehicleTelemetry

from gcs_backend.dispatcher.ros_asyncio_bridge import await_rclpy
from gcs_backend.dispatcher.vehicle_link import VehicleLink
from gcs_backend.models.assignment import DispatchResult, CancelResult
from gcs_backend.models.telemetry import TelemetryDTO

logger = logging.getLogger(__name__)


class MissionEvent:
    def __init__(
        self,
        event: str,
        mission_id: str,
        detail: str = "",
        operation_type: str | None = None,
        operation_index: int | None = None,
        progress_current: float | None = None,
        progress_target: float | None = None,
    ) -> None:
        self.event = event  # "accepted" | "rejected" | "progress" | "completed" | "canceled" | "aborted"
        self.mission_id = mission_id
        self.detail = detail
        # Only populated for "progress" events - mirrors
        # ExecuteFlightPlan.action's Feedback fields verbatim (see
        # onboard/managers/arch_nav_ros2_interfaces). For "WAYPOINT_FOLLOWING",
        # progress_current is the 0-based index of the waypoint just reached.
        self.operation_type = operation_type
        self.operation_index = operation_index
        self.progress_current = progress_current
        self.progress_target = progress_target


def _namespace_for(vehicle_id: str) -> str:
    return f"/uav_{vehicle_id}"


class DispatcherNode(Node):
    def __init__(
        self,
        known_vehicle_ids: list[str],
        on_telemetry: Callable[[str, TelemetryDTO], None],
        on_mission_event: Callable[[str, MissionEvent], None],
    ) -> None:
        super().__init__("gcs_dispatcher")
        self._on_telemetry = on_telemetry
        self._on_mission_event = on_mission_event
        self._links: dict[str, VehicleLink] = {}

        for vehicle_id in known_vehicle_ids:
            self._add_vehicle(vehicle_id)

    def _add_vehicle(self, vehicle_id: str) -> None:
        ns = _namespace_for(vehicle_id)
        action_client = ActionClient(self, ExecuteFlightPlan, f"{ns}/flight_plan_executor/execute_flight_plan")
        telemetry_sub = self.create_subscription(
            VehicleTelemetry,
            f"{ns}/flight_plan_executor/telemetry",
            lambda msg, vid=vehicle_id: self._handle_telemetry(vid, msg),
            10,
        )
        self._links[vehicle_id] = VehicleLink(
            vehicle_id=vehicle_id, action_client=action_client, telemetry_sub=telemetry_sub
        )

    def _handle_telemetry(self, vehicle_id: str, msg: VehicleTelemetry) -> None:
        dto = TelemetryDTO(
            vehicle_id=msg.vehicle_id or vehicle_id,
            stamp=datetime.now(timezone.utc),
            latitude=msg.latitude,
            longitude=msg.longitude,
            altitude=msg.altitude,
            heading_rad=msg.heading_rad,
            vx=msg.vx,
            vy=msg.vy,
            vz=msg.vz,
            arm_state=msg.arm_state,
            control_state=msg.control_state,
            operation_status=msg.operation_status,
            executor_state=msg.executor_state,
            active_mission_id=msg.active_mission_id,
        )
        self._on_telemetry(vehicle_id, dto)

    async def send_mission(
        self, vehicle_id: str, mission_id: str, flight_plan_json: str
    ) -> DispatchResult:
        link = self._links.get(vehicle_id)
        if link is None:
            return DispatchResult(
                accepted=False, vehicle_id=vehicle_id, mission_id=mission_id,
                reason="unknown vehicle_id",
            )

        if not link.action_client.server_is_ready():
            return DispatchResult(
                accepted=False, vehicle_id=vehicle_id, mission_id=mission_id,
                reason="onboard flight_plan_executor action server not reachable",
            )

        goal = ExecuteFlightPlan.Goal()
        goal.mission_id = mission_id
        goal.flight_plan_json = flight_plan_json

        def feedback_callback(feedback_msg: object) -> None:
            fb = feedback_msg.feedback  # type: ignore[attr-defined]
            self._on_mission_event(
                vehicle_id,
                MissionEvent(
                    "progress",
                    mission_id,
                    detail=fb.detail,
                    operation_type=fb.operation_type,
                    operation_index=fb.operation_index,
                    progress_current=fb.progress_current,
                    progress_target=fb.progress_target,
                ),
            )

        goal_handle = await await_rclpy(
            link.action_client.send_goal_async(goal, feedback_callback=feedback_callback)
        )

        if not goal_handle.accepted:
            self._on_mission_event(vehicle_id, MissionEvent("rejected", mission_id))
            return DispatchResult(
                accepted=False, vehicle_id=vehicle_id, mission_id=mission_id,
                reason="vehicle busy or invalid plan",
            )

        link.active_goal_handle = goal_handle
        self._on_mission_event(vehicle_id, MissionEvent("accepted", mission_id))

        # Await the result in the background - do not block the caller
        # (typically a REST handler) past goal acceptance.
        async def _await_result() -> None:
            result_wrapper = await await_rclpy(goal_handle.get_result_async())
            result = result_wrapper.result
            link.active_goal_handle = None
            event = "completed" if result.success else (
                "canceled" if result.message == "canceled" else "aborted"
            )
            self._on_mission_event(vehicle_id, MissionEvent(event, mission_id, detail=result.message))

        import asyncio
        asyncio.ensure_future(_await_result())

        return DispatchResult(accepted=True, vehicle_id=vehicle_id, mission_id=mission_id)

    async def cancel_mission(self, vehicle_id: str) -> CancelResult:
        link = self._links.get(vehicle_id)
        if link is None:
            return CancelResult(accepted=False, vehicle_id=vehicle_id, reason="unknown vehicle_id")
        if link.active_goal_handle is None:
            return CancelResult(accepted=False, vehicle_id=vehicle_id, reason="no active mission")

        await await_rclpy(link.active_goal_handle.cancel_goal_async())
        return CancelResult(accepted=True, vehicle_id=vehicle_id)
