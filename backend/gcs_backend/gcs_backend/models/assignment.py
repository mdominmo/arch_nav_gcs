"""DTOs for the assignment (planner) flow: vehicle<->task matching."""
from __future__ import annotations

from pydantic import BaseModel

from gcs_backend.models.mission import Waypoint


class VehicleSnapshot(BaseModel):
    """Minimal vehicle state the planner needs - decoupled from TelemetryDTO
    so planner/ never has to import ROS-flavoured types."""
    vehicle_id: str
    latitude: float
    longitude: float
    altitude: float = 0.0


class Task(BaseModel):
    label: str
    waypoint: Waypoint
    task_type: str = "waypoint"


class Assignment(BaseModel):
    vehicle_id: str
    task_label: str
    cost: float


class AssignmentProposal(BaseModel):
    assignments: list[Assignment]
    unassigned_vehicle_ids: list[str]
    unassigned_task_labels: list[str]


class DispatchResult(BaseModel):
    accepted: bool
    vehicle_id: str
    mission_id: str
    reason: str | None = None


class CancelResult(BaseModel):
    accepted: bool
    vehicle_id: str
    reason: str | None = None
