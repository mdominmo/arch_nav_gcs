"""Turns one vehicle's assigned VehicleRoute into a concrete MissionPlan -
kept separate from planner/ (assignment) so a future task type can reuse an
existing assignment algorithm with a different templating step, and vice
versa. Keyed by task_type only (not by strategy name), so
HungarianWaypointStrategy's 1-stop routes and VrpMinSumStrategy's/
VrpMTSPStrategy's N-stop routes - all task_type="waypoint" - flow through
the same builder.
"""
from __future__ import annotations

from typing import Callable

from gcs_backend.models.assignment import VehicleRoute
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
        self._route_builders: dict[str, Callable[..., MissionPlan]] = {}

    def register_route(self, task_type: str, builder: Callable[..., MissionPlan]) -> None:
        self._route_builders[task_type] = builder

    def build_route(self, route: VehicleRoute, task_type: str, skip_takeoff: bool = False) -> MissionPlan:
        try:
            builder = self._route_builders[task_type]
        except KeyError as e:
            raise UnknownTaskTypeError(f"No mission builder for task_type={task_type!r}") from e
        return builder(route, skip_takeoff=skip_takeoff)


def build_waypoint_route(
    route: VehicleRoute, skip_takeoff: bool = False, takeoff_height: float = 10.0
) -> MissionPlan:
    """(takeoff unless skip_takeoff) -> ordered multi-stop waypoint_following -> land."""
    ordered_stops = sorted(route.stops, key=lambda s: s.order)
    operations = []
    if not skip_takeoff:
        operations.append(MissionOperation(takeoff=TakeoffPayload(height=takeoff_height)))
    operations.append(
        MissionOperation(
            waypoints=WaypointsPayloadObject(
                frame=ReferenceFrame.GLOBAL_WGS84,
                items=[
                    Waypoint(
                        latitude=stop.waypoint.latitude,
                        longitude=stop.waypoint.longitude,
                        altitude=stop.waypoint.altitude,
                    )
                    for stop in ordered_stops
                ],
            )
        )
    )
    operations.append(MissionOperation(land=LandPayload()))
    return MissionPlan(operations=operations)
