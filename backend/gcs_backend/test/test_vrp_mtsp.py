from gcs_backend.models.assignment import Task, VehicleSnapshot
from gcs_backend.models.mission import Waypoint
from gcs_backend.planner.geo import haversine_m
from gcs_backend.planner.vrp_mtsp import VrpMTSPStrategy


def _vehicle(vehicle_id: str, lat: float, lon: float) -> VehicleSnapshot:
    return VehicleSnapshot(vehicle_id=vehicle_id, latitude=lat, longitude=lon)


def _task(label: str, lat: float, lon: float) -> Task:
    return Task(label=label, waypoint=Waypoint(latitude=lat, longitude=lon, altitude=10.0))


def _all_stop_labels(routes) -> list[str]:
    return [stop.task_label for route in routes for stop in route.stops]


def test_empty_vehicles_or_tasks_yields_no_routes():
    strategy = VrpMTSPStrategy()

    result = strategy.plan([], [_task("A", 0.0, 0.0)])
    assert result.routes == []
    assert result.unassigned_task_labels == ["A"]

    result = strategy.plan([_vehicle("1", 0.0, 0.0)], [])
    assert result.routes == []
    assert result.unassigned_vehicle_ids == ["1"]


def test_every_task_is_covered_exactly_once():
    vehicles = [_vehicle("1", 0.0, 0.0), _vehicle("2", 10.0, 10.0)]
    tasks = [
        _task("A", 0.01, 0.01),
        _task("B", 0.02, 0.02),
        _task("C", 10.01, 10.01),
        _task("D", 10.02, 10.02),
        _task("E", 5.0, 5.0),
    ]

    result = VrpMTSPStrategy().plan(vehicles, tasks)

    labels = _all_stop_labels(result.routes)
    assert sorted(labels) == ["A", "B", "C", "D", "E"]
    assert len(labels) == len(set(labels))  # no task assigned twice
    assert result.unassigned_task_labels == []


def test_route_order_is_contiguous_from_zero():
    vehicles = [_vehicle("1", 0.0, 0.0)]
    tasks = [_task("A", 0.01, 0.01), _task("B", 0.02, 0.02), _task("C", 0.03, 0.03)]

    result = VrpMTSPStrategy().plan(vehicles, tasks)

    assert len(result.routes) == 1
    orders = [stop.order for stop in result.routes[0].stops]
    assert orders == list(range(len(orders)))


def test_more_vehicles_than_tasks_still_covers_every_task():
    vehicles = [_vehicle("1", 0.0, 0.0), _vehicle("2", 50.0, 50.0), _vehicle("3", 90.0, 90.0)]
    tasks = [_task("A", 0.01, 0.01)]

    result = VrpMTSPStrategy().plan(vehicles, tasks)

    assert _all_stop_labels(result.routes) == ["A"]
    assert result.unassigned_task_labels == []
    # exactly one vehicle got the single task, the other two are unassigned
    assert len(result.routes) == 1
    assert len(result.unassigned_vehicle_ids) == 2


def test_vehicle_count_caps_active_vehicles_while_still_covering_every_task():
    # 3 vehicles, capped to 2 active - every task must still be covered
    # (routes are mandatory in VRP), just spread across at most 2 vehicles
    # instead of 3. Which 2 is entirely the solver's call.
    vehicles = [_vehicle("1", 0.0, 0.0), _vehicle("2", 10.0, 10.0), _vehicle("3", 50.0, 50.0)]
    tasks = [
        _task("A", 0.01, 0.01),
        _task("B", 10.01, 10.01),
        _task("C", 50.01, 50.01),
        _task("D", 5.0, 5.0),
    ]

    result = VrpMTSPStrategy().plan(vehicles, tasks, vehicle_count=2)

    assert len(result.routes) <= 2
    labels = _all_stop_labels(result.routes)
    assert sorted(labels) == ["A", "B", "C", "D"]
    assert result.unassigned_task_labels == []


def test_vehicle_count_zero_yields_no_routes():
    vehicles = [_vehicle("1", 0.0, 0.0)]
    tasks = [_task("A", 0.01, 0.01)]

    result = VrpMTSPStrategy().plan(vehicles, tasks, vehicle_count=0)

    assert result.routes == []
    assert result.unassigned_vehicle_ids == ["1"]
    assert result.unassigned_task_labels == ["A"]


def test_load_balancing_spreads_tasks_across_the_whole_fleet():
    # Two well-separated clusters of tasks near vehicle 1 and vehicle 2
    # respectively. A pure min-sum objective (the old VrpWaypointStrategy
    # behavior) would happily route everything through whichever vehicle
    # gives the shortest total tour - here that could leave vehicle 2 idle
    # since vehicle 1 could technically reach both clusters. The
    # GlobalSpanCostCoefficient term must push the solver to split the
    # clusters across both vehicles instead of concentrating everything on
    # one and leaving the other unused.
    vehicles = [_vehicle("1", 0.0, 0.0), _vehicle("2", 1.0, 1.0)]
    tasks = [
        _task("A", 0.001, 0.0),
        _task("B", 0.002, 0.0),
        _task("C", 1.001, 1.0),
        _task("D", 1.002, 1.0),
    ]

    result = VrpMTSPStrategy().plan(vehicles, tasks)

    used_vehicle_ids = {r.vehicle_id for r in result.routes}
    assert used_vehicle_ids == {"1", "2"}
    labels = _all_stop_labels(result.routes)
    assert sorted(labels) == ["A", "B", "C", "D"]


def test_route_lengths_are_balanced_not_just_summed():
    # Same setup, but check the actual route-length spread is small - the
    # whole point of the span coefficient (see module docstring) is that
    # routes end up comparable in length, not just "more than one vehicle
    # happens to be used".
    vehicles = [_vehicle("1", 0.0, 0.0), _vehicle("2", 1.0, 1.0)]
    tasks = [
        _task("A", 0.001, 0.0),
        _task("B", 0.002, 0.0),
        _task("C", 1.001, 1.0),
        _task("D", 1.002, 1.0),
    ]

    result = VrpMTSPStrategy().plan(vehicles, tasks)

    lengths = [r.total_distance_m for r in result.routes]
    assert len(lengths) == 2
    assert max(lengths) - min(lengths) < haversine_m(0.0, 0.0, 0.01, 0.0)  # well under ~1.1km
