"""Planning-strategy interface. No rclpy import anywhere in this module -
strategies are pure functions of (vehicles, tasks) -> PlanResult, so they are
independently unit-testable and reusable outside ROS 2 entirely. PlanResult
deliberately has no proposal_id/timestamp/excluded_vehicles fields - a
strategy cannot fabricate orchestration metadata that is the coordinator's
responsibility (see Coordinator.propose_assignment).
"""
from __future__ import annotations

from abc import ABC, abstractmethod
from typing import ClassVar

from gcs_backend.models.assignment import PlanResult, Task, VehicleSnapshot


class PlanningStrategy(ABC):
    name: ClassVar[str]
    task_type: ClassVar[str]

    @abstractmethod
    def plan(
        self,
        vehicles: list[VehicleSnapshot],
        tasks: list[Task],
        vehicle_count: int | None = None,
        formation_diameter_m: float | None = None,
    ) -> PlanResult:
        """vehicle_count, when given, caps how many of the eligible vehicles
        this plan may use. Which specific vehicles make the cut is entirely
        up to the strategy's own optimization criteria - callers only ever
        pass a number, never a pre-selected subset (see docs/topics.md).

        formation_diameter_m is only consumed by VrpMinSumStrategy, where
        every selected vehicle flies the same shared route and needs a
        physical offset per vehicle to avoid converging on the same point.
        Every other strategy accepts and ignores it (task partitioning
        already keeps vehicles from occupying the same waypoint), purely so
        callers can pass it uniformly regardless of which strategy is
        selected - see docs/topics.md §11."""
        ...
