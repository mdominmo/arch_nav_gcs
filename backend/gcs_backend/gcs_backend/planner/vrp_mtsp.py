"""mTSP (min-max, load-balanced) strategy for the 'waypoint' task type:
partitions and orders all waypoints across the available UAVs into
multi-stop routes using Google OR-Tools, the same as the strategy this one
replaces, but with an added load-balancing term so the whole eligible
fleet gets used instead of the min-sum objective collapsing everything
onto whichever single vehicle has the shortest total tour.

Objective: minimize sum_v L_v + lambda * (max_v L_v - min_v L_v) - the
classic min-sum VRP objective (sum_v L_v) plus a term proportional to the
spread between the longest and shortest route, implemented via OR-Tools'
"global span cost coefficient" (RoutingDimension.SetGlobalSpanCostCoefficient
on a Distance dimension). lambda is set to the number of eligible vehicles
so the two terms stay comparable in magnitude regardless of fleet size.
See docs/topics.md §11 for the full derivation and the references this is
grounded in (France, Gendreau, Laporte & Muller 1995 for the min-max mTSP
objective; Bertazzi, Golden & Wang 2015 for why plain min-sum leaves
vehicles idle; Avellar et al. 2015 for the same objective applied to
multi-UAV routing specifically).

Routes are "open" (no return-to-start leg, since these are one-way patrol
routes, not round trips): every vehicle's route starts at its own live
position and ends at a single shared dummy node with zero-cost arcs to/from
every other node, which is the standard OR-Tools pattern for open vehicle
routing (see RoutingIndexManager's multi-depot start/end support).
"""
from __future__ import annotations

from ortools.constraint_solver import pywrapcp, routing_enums_pb2

from gcs_backend.models.assignment import PlanResult, RouteStop, Task, VehicleRoute, VehicleSnapshot
from gcs_backend.planner.base import PlanningStrategy
from gcs_backend.planner.geo import haversine_m

_SOLVE_TIME_LIMIT_S = 5
_DUMMY_END = 0
# Generous per-vehicle cumulative-distance cap for the Distance dimension -
# purely to give OR-Tools a finite upper bound to work with, never meant to
# be a binding constraint (no real mission approaches 100,000 km).
_MAX_ROUTE_DISTANCE_M = 10**8


def _is_different_cst_var(solver: pywrapcp.Solver, lhs, rhs):
    """Compatibility shim across OR-Tools versions.

    Some releases expose ``MakeIsDifferentCstVar(expr, value)`` while newer
    ones expose ``IsDifferentCstVar(expr, value)`` for the same constraint.
    """
    make_method = getattr(solver, "MakeIsDifferentCstVar", None)
    if callable(make_method):
        return make_method(lhs, rhs)
    return solver.IsDifferentCstVar(lhs, rhs)


class VrpMTSPStrategy(PlanningStrategy):
    name = "VRP mTSP"
    task_type = "waypoint"

    def plan(
        self,
        vehicles: list[VehicleSnapshot],
        tasks: list[Task],
        vehicle_count: int | None = None,
        formation_diameter_m: float | None = None,
    ) -> PlanResult:
        # formation_diameter_m: unused - task partitioning already keeps
        # every vehicle on a distinct waypoint at any given time, so there's
        # no convergence to space out (see PlanningStrategy.plan docstring,
        # contrast with VrpMinSumStrategy).
        if not vehicles or not tasks or (vehicle_count is not None and vehicle_count <= 0):
            return PlanResult(
                routes=[],
                unassigned_vehicle_ids=[v.vehicle_id for v in vehicles],
                unassigned_task_labels=[t.label for t in tasks],
            )

        num_vehicles = len(vehicles)
        vehicle_start_nodes = list(range(1, 1 + num_vehicles))
        task_nodes = list(range(1 + num_vehicles, 1 + num_vehicles + len(tasks)))
        num_nodes = 1 + num_vehicles + len(tasks)

        def node_latlon(node: int) -> tuple[float, float]:
            if node in vehicle_start_nodes:
                v = vehicles[vehicle_start_nodes.index(node)]
                return v.latitude, v.longitude
            t = tasks[task_nodes.index(node)]
            return t.waypoint.latitude, t.waypoint.longitude

        def distance_m(from_node: int, to_node: int) -> float:
            if from_node == _DUMMY_END or to_node == _DUMMY_END:
                return 0.0
            lat1, lon1 = node_latlon(from_node)
            lat2, lon2 = node_latlon(to_node)
            return haversine_m(lat1, lon1, lat2, lon2)

        manager = pywrapcp.RoutingIndexManager(
            num_nodes, num_vehicles, vehicle_start_nodes, [_DUMMY_END] * num_vehicles
        )
        routing = pywrapcp.RoutingModel(manager)

        def distance_callback(from_index: int, to_index: int) -> int:
            from_node = manager.IndexToNode(from_index)
            to_node = manager.IndexToNode(to_index)
            return int(distance_m(from_node, to_node))

        transit_callback_index = routing.RegisterTransitCallback(distance_callback)
        routing.SetArcCostEvaluatorOfAllVehicles(transit_callback_index)

        # Load-balancing term: penalize the spread between the longest and
        # shortest route by lambda = num_vehicles (see module docstring).
        # start_cumul_to_zero=True since every vehicle's route starts fresh
        # at its own live position, not a shared depot.
        distance_dimension_name = "Distance"
        routing.AddDimension(
            transit_callback_index,
            0,  # no slack
            _MAX_ROUTE_DISTANCE_M,
            True,  # start cumul to zero
            distance_dimension_name,
        )
        routing.GetDimensionOrDie(distance_dimension_name).SetGlobalSpanCostCoefficient(num_vehicles)

        # Task nodes are left mandatory (no AddDisjunction) - VRP must cover
        # every waypoint, it never leaves leftovers the way Hungarian can.

        if vehicle_count is not None and vehicle_count < num_vehicles:
            # Hard cap on how many vehicles may be active, decided by the
            # solver itself as part of the same optimization (not a
            # pre-selected subset): a vehicle is "used" iff its route's
            # first hop doesn't go straight to its own end node. This is an
            # exact constraint, not a soft nudge via fixed vehicle costs.
            solver = routing.solver()
            used_vars = [
                _is_different_cst_var(solver, routing.NextVar(routing.Start(v)), routing.End(v))
                for v in range(num_vehicles)
            ]
            solver.Add(solver.Sum(used_vars) <= vehicle_count)

        search_parameters = pywrapcp.DefaultRoutingSearchParameters()
        search_parameters.first_solution_strategy = (
            routing_enums_pb2.FirstSolutionStrategy.PATH_CHEAPEST_ARC
        )
        search_parameters.local_search_metaheuristic = (
            routing_enums_pb2.LocalSearchMetaheuristic.GUIDED_LOCAL_SEARCH
        )
        search_parameters.time_limit.FromSeconds(_SOLVE_TIME_LIMIT_S)

        solution = routing.SolveWithParameters(search_parameters)

        routes: list[VehicleRoute] = []
        assigned_task_labels: set[str] = set()

        if solution is not None:
            for vehicle_idx in range(num_vehicles):
                vehicle = vehicles[vehicle_idx]
                prev_lat, prev_lon = vehicle.latitude, vehicle.longitude
                stops: list[RouteStop] = []
                total_distance = 0.0

                index = solution.Value(routing.NextVar(routing.Start(vehicle_idx)))
                while not routing.IsEnd(index):
                    node = manager.IndexToNode(index)
                    task = tasks[task_nodes.index(node)]
                    leg = haversine_m(prev_lat, prev_lon, task.waypoint.latitude, task.waypoint.longitude)
                    stops.append(RouteStop(
                        task_label=task.label,
                        waypoint=task.waypoint,
                        order=len(stops),
                        leg_distance_m=leg,
                    ))
                    assigned_task_labels.add(task.label)
                    total_distance += leg
                    prev_lat, prev_lon = task.waypoint.latitude, task.waypoint.longitude
                    index = solution.Value(routing.NextVar(index))

                if stops:
                    routes.append(VehicleRoute(
                        vehicle_id=vehicle.vehicle_id,
                        stops=stops,
                        total_distance_m=total_distance,
                    ))

        assigned_vehicle_ids = {r.vehicle_id for r in routes}
        return PlanResult(
            routes=routes,
            unassigned_vehicle_ids=[
                v.vehicle_id for v in vehicles if v.vehicle_id not in assigned_vehicle_ids
            ],
            unassigned_task_labels=[
                t.label for t in tasks if t.label not in assigned_task_labels
            ],
        )
