from gcs_backend.models.assignment import Task, VehicleSnapshot
from gcs_backend.models.mission import Waypoint
from gcs_backend.planner.vrp_waypoint import VrpWaypointStrategy


def _vehicle(vehicle_id: str, lat: float, lon: float) -> VehicleSnapshot:
    return VehicleSnapshot(vehicle_id=vehicle_id, latitude=lat, longitude=lon)


def _task(label: str, lat: float, lon: float) -> Task:
    return Task(label=label, waypoint=Waypoint(latitude=lat, longitude=lon, altitude=10.0))


def _all_stop_labels(routes) -> list[str]:
    return [stop.task_label for route in routes for stop in route.stops]


def test_empty_vehicles_or_tasks_yields_no_routes():
    strategy = VrpWaypointStrategy()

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

    result = VrpWaypointStrategy().plan(vehicles, tasks)

    labels = _all_stop_labels(result.routes)
    assert sorted(labels) == ["A", "B", "C", "D", "E"]
    assert len(labels) == len(set(labels))  # no task assigned twice
    assert result.unassigned_task_labels == []


def test_route_order_is_contiguous_from_zero():
    vehicles = [_vehicle("1", 0.0, 0.0)]
    tasks = [_task("A", 0.01, 0.01), _task("B", 0.02, 0.02), _task("C", 0.03, 0.03)]

    result = VrpWaypointStrategy().plan(vehicles, tasks)

    assert len(result.routes) == 1
    orders = [stop.order for stop in result.routes[0].stops]
    assert orders == list(range(len(orders)))


def test_more_vehicles_than_tasks_still_covers_every_task():
    vehicles = [_vehicle("1", 0.0, 0.0), _vehicle("2", 50.0, 50.0), _vehicle("3", 90.0, 90.0)]
    tasks = [_task("A", 0.01, 0.01)]

    result = VrpWaypointStrategy().plan(vehicles, tasks)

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

    result = VrpWaypointStrategy().plan(vehicles, tasks, vehicle_count=2)

    assert len(result.routes) <= 2
    labels = _all_stop_labels(result.routes)
    assert sorted(labels) == ["A", "B", "C", "D"]
    assert result.unassigned_task_labels == []


def test_vehicle_count_zero_yields_no_routes():
    vehicles = [_vehicle("1", 0.0, 0.0)]
    tasks = [_task("A", 0.01, 0.01)]

    result = VrpWaypointStrategy().plan(vehicles, tasks, vehicle_count=0)

    assert result.routes == []
    assert result.unassigned_vehicle_ids == ["1"]
    assert result.unassigned_task_labels == ["A"]
