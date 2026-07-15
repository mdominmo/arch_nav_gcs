import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import type { PlacedWaypoint } from "./WaypointsContext";
import { useVehicles, type VehicleState } from "./VehiclesContext";

export interface VehicleWaypoint {
  id: string;
  latitude: number;
  longitude: number;
  altitude: number;
  originLabel?: string;
}

export interface DispatchedRoute {
  waypoints: VehicleWaypoint[];
  missionId: string;
}

interface VehicleWaypointsContextValue {
  waypointsByVehicle: Record<string, VehicleWaypoint[]>;
  dispatchedRouteByVehicle: Record<string, DispatchedRoute | null>;
  armedVehicleId: string | null;
  armVehicle: (vehicleId: string) => void;
  disarmVehicle: () => void;
  addWaypoint: (vehicleId: string, latitude: number, longitude: number) => void;
  addWaypointFromGlobal: (vehicleId: string, source: PlacedWaypoint) => void;
  removeWaypoint: (vehicleId: string, waypointId: string) => void;
  clearWaypoints: (vehicleId: string) => void;
  markDispatched: (vehicleId: string, missionId: string) => void;
  clearDispatchedRoute: (vehicleId: string) => void;
}

const VehicleWaypointsContext = createContext<VehicleWaypointsContextValue | null>(null);

const DEFAULT_ALTITUDE = 10.0;
const TERMINAL_MISSION_EVENTS = new Set(["completed", "canceled", "aborted", "rejected"]);

function isMissionTerminal(vehicles: Record<string, VehicleState>, vehicleId: string, missionId: string): boolean {
  const events = vehicles[vehicleId]?.events ?? [];
  return events.some((e) => e.missionId === missionId && TERMINAL_MISSION_EVENTS.has(e.event));
}

export function VehicleWaypointsProvider({ children }: { children: ReactNode }) {
  const { vehicles } = useVehicles();
  const [waypointsByVehicle, setWaypointsByVehicle] = useState<Record<string, VehicleWaypoint[]>>({});
  const [dispatchedRouteByVehicle, setDispatchedRouteByVehicle] = useState<Record<string, DispatchedRoute | null>>(
    {}
  );
  const [armedVehicleId, setArmedVehicleId] = useState<string | null>(null);

  const armVehicle = useCallback((vehicleId: string) => {
    setArmedVehicleId(vehicleId);
  }, []);

  const disarmVehicle = useCallback(() => {
    setArmedVehicleId(null);
  }, []);

  const addWaypoint = useCallback((vehicleId: string, latitude: number, longitude: number) => {
    setWaypointsByVehicle((prev) => {
      const next: VehicleWaypoint = {
        id: crypto.randomUUID(),
        latitude,
        longitude,
        altitude: DEFAULT_ALTITUDE,
      };
      return { ...prev, [vehicleId]: [...(prev[vehicleId] ?? []), next] };
    });
  }, []);

  const addWaypointFromGlobal = useCallback((vehicleId: string, source: PlacedWaypoint) => {
    setWaypointsByVehicle((prev) => {
      const next: VehicleWaypoint = {
        id: crypto.randomUUID(),
        latitude: source.latitude,
        longitude: source.longitude,
        altitude: source.altitude,
        originLabel: source.label,
      };
      return { ...prev, [vehicleId]: [...(prev[vehicleId] ?? []), next] };
    });
  }, []);

  const removeWaypoint = useCallback((vehicleId: string, waypointId: string) => {
    setWaypointsByVehicle((prev) => ({
      ...prev,
      [vehicleId]: (prev[vehicleId] ?? []).filter((wp) => wp.id !== waypointId),
    }));
  }, []);

  const clearWaypoints = useCallback((vehicleId: string) => {
    setWaypointsByVehicle((prev) => ({ ...prev, [vehicleId]: [] }));
  }, []);

  const markDispatched = useCallback((vehicleId: string, missionId: string) => {
    setWaypointsByVehicle((prev) => {
      const dispatched = prev[vehicleId] ?? [];
      setDispatchedRouteByVehicle((prevRoutes) => ({
        ...prevRoutes,
        [vehicleId]: { waypoints: dispatched, missionId },
      }));
      return { ...prev, [vehicleId]: [] };
    });
  }, []);

  const clearDispatchedRoute = useCallback((vehicleId: string) => {
    setDispatchedRouteByVehicle((prev) => ({ ...prev, [vehicleId]: null }));
  }, []);

  useEffect(() => {
    setDispatchedRouteByVehicle((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const [vehicleId, route] of Object.entries(prev)) {
        if (route && isMissionTerminal(vehicles, vehicleId, route.missionId)) {
          next[vehicleId] = null;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [vehicles]);

  const value = useMemo<VehicleWaypointsContextValue>(
    () => ({
      waypointsByVehicle,
      dispatchedRouteByVehicle,
      armedVehicleId,
      armVehicle,
      disarmVehicle,
      addWaypoint,
      addWaypointFromGlobal,
      removeWaypoint,
      clearWaypoints,
      markDispatched,
      clearDispatchedRoute,
    }),
    [
      waypointsByVehicle,
      dispatchedRouteByVehicle,
      armedVehicleId,
      armVehicle,
      disarmVehicle,
      addWaypoint,
      addWaypointFromGlobal,
      removeWaypoint,
      clearWaypoints,
      markDispatched,
      clearDispatchedRoute,
    ]
  );

  return <VehicleWaypointsContext.Provider value={value}>{children}</VehicleWaypointsContext.Provider>;
}

export function useVehicleWaypoints(): VehicleWaypointsContextValue {
  const ctx = useContext(VehicleWaypointsContext);
  if (!ctx) throw new Error("useVehicleWaypoints must be used within VehicleWaypointsProvider");
  return ctx;
}
