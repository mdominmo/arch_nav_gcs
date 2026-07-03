"""Planning-strategy interface. No rclpy import anywhere in this module -
strategies are pure functions of (vehicles, tasks) -> AssignmentProposal, so
they are independently unit-testable and reusable outside ROS 2 entirely.
"""
from __future__ import annotations

from abc import ABC, abstractmethod
from typing import ClassVar

from gcs_backend.models.assignment import AssignmentProposal, Task, VehicleSnapshot


class PlanningStrategy(ABC):
    name: ClassVar[str]
    task_type: ClassVar[str]

    @abstractmethod
    def plan(
        self, vehicles: list[VehicleSnapshot], tasks: list[Task]
    ) -> AssignmentProposal:
        ...
