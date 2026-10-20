from gcs_backend.coordinator.mission_builder import MissionBuilderRegistry, build_waypoint_route
from gcs_backend.models.assignment import RouteStop, VehicleRoute
from gcs_backend.models.mission import Waypoint


def _route() -> VehicleRoute:
    return VehicleRoute(
        vehicle_id="1",
        stops=[
            RouteStop(
                task_label="A",
                waypoint=Waypoint(latitude=0.01, longitude=0.01, altitude=10.0),
                order=0,
                leg_distance_m=100.0,
            )
        ],
        total_distance_m=100.0,
    )


def test_default_includes_takeoff_first():
    plan = build_waypoint_route(_route())

    assert plan.operations[0].takeoff is not None
    assert plan.operations[0].takeoff.height == 10.0
    assert plan.operations[1].waypoints is not None
    assert plan.operations[2].land is not None
    assert len(plan.operations) == 3


def test_skip_takeoff_omits_it_but_keeps_waypoints_and_land():
    plan = build_waypoint_route(_route(), skip_takeoff=True)

    assert len(plan.operations) == 2
    assert plan.operations[0].waypoints is not None
    assert plan.operations[1].land is not None


def test_registry_forwards_skip_takeoff():
    registry = MissionBuilderRegistry()
    registry.register_route("waypoint", build_waypoint_route)

    plan = registry.build_route(_route(), "waypoint", skip_takeoff=True)

    assert len(plan.operations) == 2
    assert plan.operations[0].waypoints is not None

    plan_with_takeoff = registry.build_route(_route(), "waypoint")

    assert len(plan_with_takeoff.operations) == 3
    assert plan_with_takeoff.operations[0].takeoff is not None
