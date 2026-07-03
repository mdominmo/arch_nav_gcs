"""Turns one assigned Task into a concrete MissionPlan - kept separate from
planner/ (assignment) so a future task type can reuse an existing assignment
algorithm with a different templating step, and vice versa.
"""
from __future__ import annotations

from typing import Callable

from gcs_backend.models.assignment import Task
from gcs_backend.models.mission import (
    MissionOperation,
    MissionPlan,
    TakeoffPayload,
    LandPayload,
    Waypoint,
    WaypointsPayloadObject,
    ReferenceFrame,
)


class UnknownTaskTypeError(KeyError):
    pass


class MissionBuilderRegistry:
    def __init__(self) -> None:
        self._builders: dict[str, Callable[[Task], MissionPlan]] = {}

    def register(self, task_type: str, builder: Callable[[Task], MissionPlan]) -> None:
        self._builders[task_type] = builder

    def build(self, task: Task) -> MissionPlan:
        try:
            builder = self._builders[task.task_type]
        except KeyError as e:
            raise UnknownTaskTypeError(f"No mission builder for task_type={task.task_type!r}") from e
        return builder(task)


def build_waypoint_mission(task: Task, takeoff_height: float = 10.0) -> MissionPlan:
    """takeoff -> single waypoint_following -> land."""
    return MissionPlan(
        operations=[
            MissionOperation(takeoff=TakeoffPayload(height=takeoff_height)),
            MissionOperation(
                waypoints=WaypointsPayloadObject(
                    frame=ReferenceFrame.GLOBAL_WGS84,
                    items=[
                        Waypoint(
                            latitude=task.waypoint.latitude,
                            longitude=task.waypoint.longitude,
                            altitude=task.waypoint.altitude,
                        )
                    ],
                )
            ),
            MissionOperation(land=LandPayload()),
        ]
    )
