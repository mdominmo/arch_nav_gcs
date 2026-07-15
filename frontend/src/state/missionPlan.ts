import type { MissionPlan, Waypoint } from "../api/types";

const DEFAULT_TAKEOFF_HEIGHT = 10.0;

/** takeoff -> ordered waypoints -> land. Shared by VehicleCommandPanel and
 * the global-planning confirm flow so the mission template is defined in
 * exactly one place. */
export function buildTakeoffWaypointsLandPlan(
  waypoints: Waypoint[],
  takeoffHeight: number = DEFAULT_TAKEOFF_HEIGHT
): MissionPlan {
  return {
    operations: [
      { takeoff: { height: takeoffHeight } },
      {
        waypoints: {
          frame: "GLOBAL_WGS84",
          items: waypoints.map((wp) => ({
            latitude: wp.latitude,
            longitude: wp.longitude,
            altitude: wp.altitude,
          })),
        },
      },
      { land: {} },
    ],
  };
}

export function buildTakeoffOnlyPlan(height: number = DEFAULT_TAKEOFF_HEIGHT): MissionPlan {
  return { operations: [{ takeoff: { height } }] };
}

export function buildLandOnlyPlan(): MissionPlan {
  return { operations: [{ land: {} }] };
}

/** ordered waypoints -> land, no takeoff - for a vehicle that's already
 * airborne (e.g. took off via the standalone Takeoff command). */
export function buildWaypointsLandPlan(waypoints: Waypoint[]): MissionPlan {
  return {
    operations: [
      {
        waypoints: {
          frame: "GLOBAL_WGS84",
          items: waypoints.map((wp) => ({
            latitude: wp.latitude,
            longitude: wp.longitude,
            altitude: wp.altitude,
          })),
        },
      },
      { land: {} },
    ],
  };
}
