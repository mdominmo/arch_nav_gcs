"""Hungarian-assignment strategy for the 'waypoint' task type: assigns each
UAV to at most one waypoint task, minimizing total great-circle distance.
Produces single-stop VehicleRoutes so its output shares the exact same shape
as VrpWaypointStrategy's multi-stop routes - see planner/base.py.

When there are more tasks than eligible vehicles, tasks are matched in
priority tiers (0 = highest, see Task.priority): every tier's tasks compete
for vehicles only against each other, so a lower-priority task can never
take a vehicle that a higher-priority task still needs. Within a tier
(including the common case where every task shares the default priority),
selection is purely distance-optimal, unchanged from before priority
existed - see _solve_tier.
"""
from __future__ import annotations

from itertools import groupby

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
        formation_diameter_m: float | None = None,
    ) -> PlanResult:
        # formation_diameter_m: unused - each vehicle gets at most one
        # distinct waypoint here, so there's no convergence to space out
        # (see PlanningStrategy.plan docstring).
        if not vehicles or not tasks:
            return PlanResult(
                routes=[],
                unassigned_vehicle_ids=[v.vehicle_id for v in vehicles],
                unassigned_task_labels=[t.label for t in tasks],
            )

        cap = vehicle_count if vehicle_count is not None else len(vehicles)
        remaining_vehicles = list(vehicles)
        routes: list[VehicleRoute] = []

        for _, tier_iter in groupby(sorted(tasks, key=lambda t: t.priority), key=lambda t: t.priority):
            if not remaining_vehicles or len(routes) >= cap:
                break
            tier_routes = _solve_tier(remaining_vehicles, list(tier_iter), cap - len(routes))
            routes.extend(tier_routes)
            used_vehicle_ids = {r.vehicle_id for r in tier_routes}
            remaining_vehicles = [v for v in remaining_vehicles if v.vehicle_id not in used_vehicle_ids]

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


def _solve_tier(vehicles: list[VehicleSnapshot], tasks: list[Task], cap: int) -> list[VehicleRoute]:
    """Optimal 1:1 matching between `vehicles` and `tasks` alone, capped to
    `cap` cheapest pairs. This is the same matching HungarianWaypointStrategy
    always did before priority tiers existed - a single call to this with
    the full task list reproduces the exact prior behavior."""
    if not vehicles or not tasks or cap <= 0:
        return []

    cost = [
        [haversine_m(v.latitude, v.longitude, t.waypoint.latitude, t.waypoint.longitude) for t in tasks]
        for v in vehicles
    ]

    row_idx, col_idx = linear_sum_assignment(cost)
    pairs = sorted(zip(row_idx, col_idx), key=lambda rc: cost[rc[0]][rc[1]])

    # linear_sum_assignment already finds the globally cheapest complete
    # matching; when capped, keeping its N cheapest pairs is the
    # matching-consistent way to pick "the best N" - the rest fall through
    # to unassigned_vehicle_ids/unassigned_task_labels like any other
    # leftover.
    if cap < len(pairs):
        pairs = pairs[:cap]

    return [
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
