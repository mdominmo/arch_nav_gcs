"""DTOs for the assignment (planner) flow: vehicle<->route matching.

A vehicle is assigned an ordered VehicleRoute (one or more RouteStops) rather
than a single task, so a 1-stop Hungarian assignment and an N-stop VRP route
share the exact same shape - see docs/topics.md for the full wire contract.
"""
from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, model_validator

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
    # 0 is highest priority, larger numbers are lower priority - only
    # consulted by strategies that can be oversubscribed (e.g. Hungarian,
    # see HungarianWaypointStrategy). Defaulting to 0 makes every task
    # equal-priority unless the operator says otherwise, which keeps
    # existing single-tier behavior unchanged.
    priority: int = Field(default=0, ge=0)


class RouteStop(BaseModel):
    task_label: str
    waypoint: Waypoint
    order: int  # 0-based position within the vehicle's route
    leg_distance_m: float  # distance from the previous stop (or from the vehicle, if order==0)


class VehicleRoute(BaseModel):
    vehicle_id: str
    stops: list[RouteStop]
    total_distance_m: float

    @model_validator(mode="after")
    def _stops_non_empty_and_contiguous(self) -> "VehicleRoute":
        if not self.stops:
            raise ValueError("VehicleRoute must have at least one stop")
        if [s.order for s in self.stops] != list(range(len(self.stops))):
            raise ValueError("stops must be ordered 0..N-1 contiguously")
        return self


class ExcludedVehicle(BaseModel):
    vehicle_id: str
    reason: Literal["busy", "no_telemetry"]


class PlanResult(BaseModel):
    """Pure output of PlanningStrategy.plan() - no orchestration metadata
    (no proposal_id/timestamp/excluded_vehicles - those are the coordinator's
    responsibility, see Coordinator.propose_assignment)."""
    routes: list[VehicleRoute]
    unassigned_vehicle_ids: list[str]
    unassigned_task_labels: list[str]


class AssignmentProposal(BaseModel):
    """Coordinator-authored envelope: PlanResult + orchestration metadata.
    Returned by POST /assign; the client echoes it back verbatim to
    POST /confirm so the dispatched plan can never differ from the one
    previewed (see Coordinator.dispatch_proposal)."""
    proposal_id: str
    task_type: str
    strategy: str
    generated_at: datetime
    routes: list[VehicleRoute]
    unassigned_vehicle_ids: list[str]
    unassigned_task_labels: list[str]
    excluded_vehicles: list[ExcludedVehicle]

    @model_validator(mode="after")
    def _vehicle_ids_disjoint(self) -> "AssignmentProposal":
        routed = {r.vehicle_id for r in self.routes}
        excluded = {e.vehicle_id for e in self.excluded_vehicles}
        unassigned = set(self.unassigned_vehicle_ids)
        if (routed & excluded) or (routed & unassigned) or (excluded & unassigned):
            raise ValueError("a vehicle_id must appear in exactly one of routes/excluded_vehicles/unassigned_vehicle_ids")
        return self


class DispatchResult(BaseModel):
    accepted: bool
    vehicle_id: str
    mission_id: str
    reason: str | None = None


class ProposalDispatchResult(BaseModel):
    proposal_id: str
    results: list[DispatchResult]


class CancelResult(BaseModel):
    accepted: bool
    vehicle_id: str
    reason: str | None = None
