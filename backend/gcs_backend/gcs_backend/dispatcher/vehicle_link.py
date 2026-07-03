from __future__ import annotations

from dataclasses import dataclass

from rclpy.action import ActionClient
from rclpy.subscription import Subscription


@dataclass
class VehicleLink:
    vehicle_id: str
    action_client: ActionClient
    telemetry_sub: Subscription
    active_goal_handle: object | None = None  # rclpy_action.client.ClientGoalHandle
