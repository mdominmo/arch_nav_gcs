"""Telemetry/vehicle-state DTOs. TelemetryDTO mirrors
arch_nav_ros2_interfaces/msg/VehicleTelemetry field-for-field, including the
same int8 enum values (identical to arch_nav::constants::*, see
docs/topics.md) - not renumbered.
"""
from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel


class TelemetryDTO(BaseModel):
    vehicle_id: str
    stamp: datetime

    latitude: float
    longitude: float
    altitude: float
    heading_rad: float
    vx: float
    vy: float
    vz: float

    arm_state: int          # -1 UNKNOWN, 0 DISARMED, 1 ARMED
    control_state: int      # -1 UNKNOWN, 0 KERNEL_CONTROLLED, 1 EXTERNAL
    operation_status: int   # -2 HANDOVER, -1 DISARMED, 0 IDLE, 1 RUNNING, 2 FAILED, 3 SUPERVISED

    executor_state: int     # 0..6, see docs/topics.md
    active_mission_id: str


class VehicleSummary(BaseModel):
    vehicle_id: str
    is_busy: bool
    has_telemetry: bool
    active_mission_id: str | None = None


class VehicleDetail(VehicleSummary):
    telemetry: TelemetryDTO | None = None
