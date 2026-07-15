from gcs_backend.models.assignment import Task, VehicleSnapshot
from gcs_backend.models.mission import Waypoint
from gcs_backend.planner.hungarian_waypoint import HungarianWaypointStrategy


def _vehicle(vehicle_id: str, lat: float, lon: float) -> VehicleSnapshot:
    return VehicleSnapshot(vehicle_id=vehicle_id, latitude=lat, longitude=lon)


def _task(label: str, lat: float, lon: float) -> Task:
    return Task(label=label, waypoint=Waypoint(latitude=lat, longitude=lon, altitude=10.0))


def test_empty_vehicles_or_tasks_yields_no_routes():
    strategy = HungarianWaypointStrategy()

    result = strategy.plan([], [_task("A", 0.0, 0.0)])
    assert result.routes == []
    assert result.unassigned_task_labels == ["A"]

    result = strategy.plan([_vehicle("1", 0.0, 0.0)], [])
    assert result.routes == []
    assert result.unassigned_vehicle_ids == ["1"]


def test_equal_counts_produces_one_stop_per_vehicle():
    vehicles = [_vehicle("1", 0.0, 0.0), _vehicle("2", 10.0, 10.0)]
    tasks = [_task("A", 0.01, 0.01), _task("B", 10.01, 10.01)]

    result = HungarianWaypointStrategy().plan(vehicles, tasks)

    assert len(result.routes) == 2
    for route in result.routes:
        assert len(route.stops) == 1
        assert route.stops[0].order == 0
    assert result.unassigned_vehicle_ids == []
    assert result.unassigned_task_labels == []
    # each vehicle should get its nearest waypoint
    by_vehicle = {r.vehicle_id: r.stops[0].task_label for r in result.routes}
    assert by_vehicle["1"] == "A"
    assert by_vehicle["2"] == "B"


def test_one_vehicle_multiple_waypoints_picks_the_closest_one():
    vehicles = [_vehicle("1", 0.0, 0.0)]
    tasks = [_task("A", 0.01, 0.01), _task("B", 5.0, 5.0), _task("C", 10.0, 10.0)]

    result = HungarianWaypointStrategy().plan(vehicles, tasks)

    assert len(result.routes) == 1
    assert len(result.routes[0].stops) == 1
    assert result.routes[0].stops[0].task_label == "A"
    assert set(result.unassigned_task_labels) == {"B", "C"}
    assert result.unassigned_vehicle_ids == []


def test_more_vehicles_than_tasks_leaves_some_vehicles_unassigned():
    vehicles = [_vehicle("1", 0.0, 0.0), _vehicle("2", 50.0, 50.0)]
    tasks = [_task("A", 0.01, 0.01)]

    result = HungarianWaypointStrategy().plan(vehicles, tasks)

    assert len(result.routes) == 1
    assert result.routes[0].vehicle_id == "1"
    assert result.unassigned_vehicle_ids == ["2"]
    assert result.unassigned_task_labels == []


def test_vehicle_count_keeps_only_the_cheapest_pairs():
    # 3 vehicles, 3 tasks, equal counts - a full matching would use all 3
    # vehicles. Capping to vehicle_count=2 must keep the two cheapest pairs
    # from that same global matching (not a naive id/centroid heuristic) and
    # push the rest to the unassigned lists. Offsets are along latitude only
    # (same longitude) so pair cost is an unambiguous, monotonic function of
    # the lat delta - no cos(lat) longitude-scaling surprises.
    vehicles = [_vehicle("1", 0.0, 0.0), _vehicle("2", 10.0, 0.0), _vehicle("3", 50.0, 0.0)]
    tasks = [_task("A", 0.001, 0.0), _task("B", 10.002, 0.0), _task("C", 50.1, 0.0)]

    result = HungarianWaypointStrategy().plan(vehicles, tasks, vehicle_count=2)

    assert len(result.routes) == 2
    used_vehicle_ids = {r.vehicle_id for r in result.routes}
    assert used_vehicle_ids == {"1", "2"}
    assert set(result.unassigned_vehicle_ids) == {"3"}
    assert set(result.unassigned_task_labels) == {"C"}


def test_vehicle_count_at_or_above_full_matching_is_a_no_op():
    vehicles = [_vehicle("1", 0.0, 0.0), _vehicle("2", 10.0, 10.0)]
    tasks = [_task("A", 0.01, 0.01), _task("B", 10.01, 10.01)]

    result = HungarianWaypointStrategy().plan(vehicles, tasks, vehicle_count=5)

    assert len(result.routes) == 2
