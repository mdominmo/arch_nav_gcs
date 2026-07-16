"""VRP min-sum strategy for the 'waypoint' task type: computes ONE
distance-optimal open tour through every waypoint (an open-route TSP with
mandatory visits, starting from the swarm's centroid), then sends every
selected vehicle along that exact same tour in a rigid formation - each
vehicle occupies a fixed slot on a circle of `formation_diameter_m`
centered on each waypoint (including the last one, so the landing point is
spaced out too), so vehicles never converge on the same physical point and
don't collide passing through a waypoint or landing.

This is the direct counterpart to VrpMTSPStrategy: that strategy PARTITIONS
tasks across vehicles to balance load; this one keeps the single
minimum-total-distance tour (hence "min-sum", the objective this strategy
always optimized even before this rewrite) and multiplies it across the
whole selected fleet in formation, instead of sending only the nearest
vehicle and leaving the rest idle - see docs/topics.md §11.
"""
from __future__ import annotations

from ortools.constraint_solver import pywrapcp, routing_enums_pb2

from gcs_backend.models.assignment import PlanResult, RouteStop, Task, VehicleRoute, VehicleSnapshot
from gcs_backend.models.mission import Waypoint
from gcs_backend.planner.base import PlanningStrategy
from gcs_backend.planner.geo import destination_point, haversine_m

_SOLVE_TIME_LIMIT_S = 5
_DUMMY_END = 0
_START = 1

# Used when the caller (frontend) doesn't specify a diameter - matches the
# same "sane client-side default" pattern as DEFAULT_ALTITUDE in
# WaypointsContext.tsx.
DEFAULT_FORMATION_DIAMETER_M = 5.0


class VrpMinSumStrategy(PlanningStrategy):
    name = "VRP min-sum"
    task_type = "waypoint"

    def plan(
        self,
        vehicles: list[VehicleSnapshot],
        tasks: list[Task],
        vehicle_count: int | None = None,
        formation_diameter_m: float | None = None,
    ) -> PlanResult:
        if not vehicles or not tasks:
            return PlanResult(
                routes=[],
                unassigned_vehicle_ids=[v.vehicle_id for v in vehicles],
                unassigned_task_labels=[t.label for t in tasks],
            )

        cap = vehicle_count if vehicle_count is not None else len(vehicles)
        if cap <= 0:
            return PlanResult(
                routes=[],
                unassigned_vehicle_ids=[v.vehicle_id for v in vehicles],
                unassigned_task_labels=[t.label for t in tasks],
            )

        centroid_lat = sum(v.latitude for v in vehicles) / len(vehicles)
        centroid_lon = sum(v.longitude for v in vehicles) / len(vehicles)

        # Which vehicles join the formation: the `cap` nearest to the
        # centroid, same "strategy decides which, caller only passes a
        # number" convention as every other strategy (see
        # PlanningStrategy.plan docstring) - minimizes how far the
        # furthest-out selected vehicles have to reposition to join.
        by_distance_to_centroid = sorted(
            vehicles, key=lambda v: haversine_m(v.latitude, v.longitude, centroid_lat, centroid_lon)
        )
        selected = sorted(by_distance_to_centroid[:cap], key=lambda v: v.vehicle_id)
        leftover_ids = [v.vehicle_id for v in by_distance_to_centroid[cap:]]

        ordered_tasks = _solve_single_tour(centroid_lat, centroid_lon, tasks)

        diameter = formation_diameter_m if formation_diameter_m is not None else DEFAULT_FORMATION_DIAMETER_M
        radius_m = max(diameter, 0.0) / 2.0
        formation_size = len(selected)

        routes = [
            _build_formation_route(vehicle, slot, formation_size, ordered_tasks, radius_m)
            for slot, vehicle in enumerate(selected)
        ]

        return PlanResult(
            routes=routes,
            unassigned_vehicle_ids=leftover_ids,
            # Mandatory-coverage strategy, same guarantee as before this
            # rewrite: every task is covered as long as at least one
            # vehicle is eligible.
            unassigned_task_labels=[],
        )


def _build_formation_route(
    vehicle: VehicleSnapshot,
    slot: int,
    formation_size: int,
    ordered_tasks: list[Task],
    radius_m: float,
) -> VehicleRoute:
    prev_lat, prev_lon = vehicle.latitude, vehicle.longitude
    stops: list[RouteStop] = []
    total_distance = 0.0

    for order, task in enumerate(ordered_tasks):
        if formation_size <= 1 or radius_m <= 0.0:
            # Solo formation (or a zero diameter): no offset, identical to
            # the un-formationed waypoint - avoids a pointless detour when
            # there's nobody to avoid colliding with.
            lat, lon = task.waypoint.latitude, task.waypoint.longitude
        else:
            bearing_deg = 360.0 * slot / formation_size
            lat, lon = destination_point(task.waypoint.latitude, task.waypoint.longitude, bearing_deg, radius_m)

        leg = haversine_m(prev_lat, prev_lon, lat, lon)
        stops.append(
            RouteStop(
                task_label=task.label,
                waypoint=Waypoint(latitude=lat, longitude=lon, altitude=task.waypoint.altitude),
                order=order,
                leg_distance_m=leg,
            )
        )
        total_distance += leg
        prev_lat, prev_lon = lat, lon

    return VehicleRoute(vehicle_id=vehicle.vehicle_id, stops=stops, total_distance_m=total_distance)


def _solve_single_tour(centroid_lat: float, centroid_lon: float, tasks: list[Task]) -> list[Task]:
    """Single open-route TSP (visit every task exactly once, starting from
    the swarm centroid, no return leg) - the one shared route every
    selected vehicle in VrpMinSumStrategy flies in formation."""
    if len(tasks) == 1:
        return list(tasks)

    task_nodes = list(range(2, 2 + len(tasks)))
    num_nodes = 2 + len(tasks)

    def node_latlon(node: int) -> tuple[float, float]:
        if node == _START:
            return centroid_lat, centroid_lon
        return tasks[task_nodes.index(node)].waypoint.latitude, tasks[task_nodes.index(node)].waypoint.longitude

    def distance_m(from_node: int, to_node: int) -> float:
        if from_node == _DUMMY_END or to_node == _DUMMY_END:
            return 0.0
        lat1, lon1 = node_latlon(from_node)
        lat2, lon2 = node_latlon(to_node)
        return haversine_m(lat1, lon1, lat2, lon2)

    manager = pywrapcp.RoutingIndexManager(num_nodes, 1, [_START], [_DUMMY_END])
    routing = pywrapcp.RoutingModel(manager)

    def distance_callback(from_index: int, to_index: int) -> int:
        return int(distance_m(manager.IndexToNode(from_index), manager.IndexToNode(to_index)))

    transit_callback_index = routing.RegisterTransitCallback(distance_callback)
    routing.SetArcCostEvaluatorOfAllVehicles(transit_callback_index)

    search_parameters = pywrapcp.DefaultRoutingSearchParameters()
    search_parameters.first_solution_strategy = routing_enums_pb2.FirstSolutionStrategy.PATH_CHEAPEST_ARC
    search_parameters.local_search_metaheuristic = routing_enums_pb2.LocalSearchMetaheuristic.GUIDED_LOCAL_SEARCH
    search_parameters.time_limit.FromSeconds(_SOLVE_TIME_LIMIT_S)

    solution = routing.SolveWithParameters(search_parameters)
    if solution is None:
        # Should not happen for a single-vehicle mandatory-visit TSP with a
        # generous time limit, but never silently drop tasks if it does.
        return list(tasks)

    ordered: list[Task] = []
    index = solution.Value(routing.NextVar(routing.Start(0)))
    while not routing.IsEnd(index):
        node = manager.IndexToNode(index)
        ordered.append(tasks[task_nodes.index(node)])
        index = solution.Value(routing.NextVar(index))
    return ordered
