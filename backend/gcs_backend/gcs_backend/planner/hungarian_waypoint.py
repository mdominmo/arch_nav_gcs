"""Hungarian-assignment strategy for the 'waypoint' task type: assigns each
UAV to at most one waypoint task, minimizing total great-circle distance.
"""
from __future__ import annotations

import math

from scipy.optimize import linear_sum_assignment

from gcs_backend.models.assignment import AssignmentProposal, Assignment, Task, VehicleSnapshot
from gcs_backend.planner.base import PlanningStrategy

_EARTH_RADIUS_M = 6_371_000.0


def _haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    return 2 * _EARTH_RADIUS_M * math.asin(min(1.0, math.sqrt(a)))


class HungarianWaypointStrategy(PlanningStrategy):
    name = "hungarian"
    task_type = "waypoint"

    def plan(self, vehicles: list[VehicleSnapshot], tasks: list[Task]) -> AssignmentProposal:
        if not vehicles or not tasks:
            return AssignmentProposal(
                assignments=[],
                unassigned_vehicle_ids=[v.vehicle_id for v in vehicles],
                unassigned_task_labels=[t.label for t in tasks],
            )

        cost = [
            [
                _haversine_m(
                    v.latitude, v.longitude, t.waypoint.latitude, t.waypoint.longitude
                )
                for t in tasks
            ]
            for v in vehicles
        ]

        row_idx, col_idx = linear_sum_assignment(cost)

        assignments = [
            Assignment(
                vehicle_id=vehicles[r].vehicle_id,
                task_label=tasks[c].label,
                cost=cost[r][c],
            )
            for r, c in zip(row_idx, col_idx)
        ]

        assigned_vehicle_ids = {a.vehicle_id for a in assignments}
        assigned_task_labels = {a.task_label for a in assignments}

        return AssignmentProposal(
            assignments=assignments,
            unassigned_vehicle_ids=[
                v.vehicle_id for v in vehicles if v.vehicle_id not in assigned_vehicle_ids
            ],
            unassigned_task_labels=[
                t.label for t in tasks if t.label not in assigned_task_labels
            ],
        )
