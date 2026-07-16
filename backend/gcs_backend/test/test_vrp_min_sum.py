from gcs_backend.models.assignment import Task, VehicleSnapshot
from gcs_backend.models.mission import Waypoint
from gcs_backend.planner.geo import haversine_m
from gcs_backend.planner.vrp_min_sum import VrpMinSumStrategy


def _vehicle(vehicle_id: str, lat: float, lon: float) -> VehicleSnapshot:
    return VehicleSnapshot(vehicle_id=vehicle_id, latitude=lat, longitude=lon)


def _task(label: str, lat: float, lon: float) -> Task:
    return Task(label=label, waypoint=Waypoint(latitude=lat, longitude=lon, altitude=10.0))


def _all_stop_labels(routes) -> list[str]:
    return [stop.task_label for route in routes for stop in route.stops]


def test_empty_vehicles_or_tasks_yields_no_routes():
    strategy = VrpMinSumStrategy()

    result = strategy.plan([], [_task("A", 0.0, 0.0)])
    assert result.routes == []
    assert result.unassigned_task_labels == ["A"]

    result = strategy.plan([_vehicle("1", 0.0, 0.0)], [])
    assert result.routes == []
    assert result.unassigned_vehicle_ids == ["1"]


def test_every_selected_vehicle_gets_the_same_route():
    vehicles = [_vehicle("1", 0.0, 0.0), _vehicle("2", 0.0, 0.001)]
    tasks = [_task("A", 0.01, 0.01), _task("B", 0.02, 0.02), _task("C", 0.03, 0.03)]

    result = VrpMinSumStrategy().plan(vehicles, tasks, formation_diameter_m=5.0)

    assert len(result.routes) == 2
    assert result.unassigned_vehicle_ids == []
    assert result.unassigned_task_labels == []
    for route in result.routes:
        assert [stop.task_label for stop in route.stops] == ["A", "B", "C"]
        assert [stop.order for stop in route.stops] == [0, 1, 2]


def test_vehicle_count_caps_the_formation_size():
    vehicles = [_vehicle("1", 0.0, 0.0), _vehicle("2", 0.0, 0.001), _vehicle("3", 0.0, 50.0)]
    tasks = [_task("A", 0.01, 0.01)]

    result = VrpMinSumStrategy().plan(vehicles, tasks, vehicle_count=2, formation_diameter_m=5.0)

    assert len(result.routes) == 2
    # vehicle 3 is far from the centroid of all three vehicles - it must be
    # the one left out, not an arbitrary pick.
    assert result.unassigned_vehicle_ids == ["3"]


def test_solo_formation_has_no_offset():
    vehicles = [_vehicle("1", 0.0, 0.0)]
    tasks = [_task("A", 0.01, 0.01)]

    result = VrpMinSumStrategy().plan(vehicles, tasks, formation_diameter_m=20.0)

    assert len(result.routes) == 1
    stop = result.routes[0].stops[0]
    assert stop.waypoint.latitude == tasks[0].waypoint.latitude
    assert stop.waypoint.longitude == tasks[0].waypoint.longitude


def test_zero_diameter_has_no_offset():
    vehicles = [_vehicle("1", 0.0, 0.0), _vehicle("2", 0.0, 0.001)]
    tasks = [_task("A", 0.01, 0.01)]

    result = VrpMinSumStrategy().plan(vehicles, tasks, formation_diameter_m=0.0)

    for route in result.routes:
        stop = route.stops[0]
        assert stop.waypoint.latitude == tasks[0].waypoint.latitude
        assert stop.waypoint.longitude == tasks[0].waypoint.longitude


def test_formation_vehicles_are_separated_by_the_configured_diameter():
    # 2 vehicles in formation are placed at opposite ends of the circle
    # (180 degrees apart), so they must be exactly `diameter` meters apart
    # at every waypoint.
    vehicles = [_vehicle("1", 0.0, 0.0), _vehicle("2", 0.0, 0.001)]
    tasks = [_task("A", 0.01, 0.01)]
    diameter = 20.0

    result = VrpMinSumStrategy().plan(vehicles, tasks, formation_diameter_m=diameter)

    stops_by_vehicle = {r.vehicle_id: r.stops[0].waypoint for r in result.routes}
    p1, p2 = stops_by_vehicle["1"], stops_by_vehicle["2"]
    separation = haversine_m(p1.latitude, p1.longitude, p2.latitude, p2.longitude)
    assert abs(separation - diameter) < 1e-3


def test_default_diameter_is_used_when_not_specified():
    vehicles = [_vehicle("1", 0.0, 0.0), _vehicle("2", 0.0, 0.001)]
    tasks = [_task("A", 0.01, 0.01)]

    result = VrpMinSumStrategy().plan(vehicles, tasks)

    stops_by_vehicle = {r.vehicle_id: r.stops[0].waypoint for r in result.routes}
    p1, p2 = stops_by_vehicle["1"], stops_by_vehicle["2"]
    separation = haversine_m(p1.latitude, p1.longitude, p2.latitude, p2.longitude)
    assert separation > 0.0


def test_vehicle_count_zero_yields_no_routes():
    vehicles = [_vehicle("1", 0.0, 0.0)]
    tasks = [_task("A", 0.01, 0.01)]

    result = VrpMinSumStrategy().plan(vehicles, tasks, vehicle_count=0)

    assert result.routes == []
    assert result.unassigned_vehicle_ids == ["1"]
    assert result.unassigned_task_labels == ["A"]
