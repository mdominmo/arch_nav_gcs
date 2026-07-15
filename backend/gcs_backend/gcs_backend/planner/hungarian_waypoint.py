"""Hungarian-assignment strategy for the 'waypoint' task type: assigns each
UAV to at most one waypoint task, minimizing total great-circle distance.
Produces single-stop VehicleRoutes so its output shares the exact same shape
as VrpWaypointStrategy's multi-stop routes - see planner/base.py.
"""
from __future__ import annotations

from scipy.optimize import linear_sum_assignment

from gcs_backend.models.assignment import PlanResult, RouteStop, Task, VehicleRoute, VehicleSnapshot
from gcs_backend.planner.base import PlanningStrategy
from gcs_backend.planner.geo import haversine_m


class HungarianWaypointStrategy(PlanningStrategy):
    name = "hungarian"
    task_type = "waypoint"

    def plan(
        self,
        vehicles: list[VehicleSnapshot],
        tasks: list[Task],
        vehicle_count: int | None = None,
    ) -> PlanResult:
        if not vehicles or not tasks:
            return PlanResult(
                routes=[],
                unassigned_vehicle_ids=[v.vehicle_id for v in vehicles],
                unassigned_task_labels=[t.label for t in tasks],
            )

        cost = [
            [
                haversine_m(
                    v.latitude, v.longitude, t.waypoint.latitude, t.waypoint.longitude
                )
                for t in tasks
            ]
            for v in vehicles
        ]

        row_idx, col_idx = linear_sum_assignment(cost)
        pairs = sorted(zip(row_idx, col_idx), key=lambda rc: cost[rc[0]][rc[1]])

        # linear_sum_assignment already finds the globally cheapest complete
        # matching; when capped to vehicle_count, keeping its N cheapest
        # pairs is the matching-consistent way to pick "the best N" - the
        # rest fall through to unassigned_vehicle_ids/unassigned_task_labels
        # below exactly like any other leftover.
        if vehicle_count is not None and vehicle_count < len(pairs):
            pairs = pairs[:vehicle_count]

        routes = [
            VehicleRoute(
                vehicle_id=vehicles[r].vehicle_id,
                stops=[
                    RouteStop(
                        task_label=tasks[c].label,
                        waypoint=tasks[c].waypoint,
                        order=0,
                        leg_distance_m=cost[r][c],
                    )
                ],
                total_distance_m=cost[r][c],
            )
            for r, c in pairs
        ]

        assigned_vehicle_ids = {route.vehicle_id for route in routes}
        assigned_task_labels = {route.stops[0].task_label for route in routes}

        return PlanResult(
            routes=routes,
            unassigned_vehicle_ids=[
                v.vehicle_id for v in vehicles if v.vehicle_id not in assigned_vehicle_ids
            ],
            unassigned_task_labels=[
                t.label for t in tasks if t.label not in assigned_task_labels
            ],
        )
