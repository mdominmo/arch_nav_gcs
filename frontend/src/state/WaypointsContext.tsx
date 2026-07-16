import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

export interface PlacedWaypoint {
  id: string;
  label: string; // A, B, C, ...
  latitude: number;
  longitude: number;
  altitude: number;
  priority: number; // 0 = highest priority, larger numbers = lower priority
}

export type MapTool = "waypoint" | null;

interface WaypointsContextValue {
  waypoints: PlacedWaypoint[];
  selectedWaypointId: string | null;
  activeTool: MapTool;
  setActiveTool: (tool: MapTool) => void;
  addWaypoint: (latitude: number, longitude: number) => void;
  updateWaypoint: (
    id: string,
    patch: Partial<Pick<PlacedWaypoint, "latitude" | "longitude" | "altitude" | "priority">>
  ) => void;
  selectWaypoint: (id: string | null) => void;
  clearWaypoints: () => void;
  loadFromMissionJson: (jsonText: string) => void;
}

const WaypointsContext = createContext<WaypointsContextValue | null>(null);

function labelForIndex(index: number): string {
  // A..Z, then AA..AZ, BA.. etc. - plenty of headroom before this matters.
  let n = index;
  let label = "";
  do {
    label = String.fromCharCode(65 + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return label;
}

const DEFAULT_ALTITUDE = 10.0;
const DEFAULT_PRIORITY = 0;

export function WaypointsProvider({ children }: { children: ReactNode }) {
  const [waypoints, setWaypoints] = useState<PlacedWaypoint[]>([]);
  const [selectedWaypointId, setSelectedWaypointId] = useState<string | null>(null);
  const [activeTool, setActiveTool] = useState<MapTool>("waypoint");

  const addWaypoint = useCallback((latitude: number, longitude: number) => {
    setWaypoints((prev) => {
      const next: PlacedWaypoint = {
        id: crypto.randomUUID(),
        label: labelForIndex(prev.length),
        latitude,
        longitude,
        altitude: DEFAULT_ALTITUDE,
        priority: DEFAULT_PRIORITY,
      };
      return [...prev, next];
    });
  }, []);

  const updateWaypoint = useCallback<WaypointsContextValue["updateWaypoint"]>((id, patch) => {
    setWaypoints((prev) => prev.map((wp) => (wp.id === id ? { ...wp, ...patch } : wp)));
  }, []);

  const clearWaypoints = useCallback(() => {
    setWaypoints([]);
    setSelectedWaypointId(null);
  }, []);

  // Loads waypoints out of a JSON document using the same schema as
  // arch_nav_json_flight_plan mission files (see docs/topics.md §6):
  // { "operations": [ { "waypoints": [...] | { "items": [...] } }, ... ] }.
  // Non-waypoint operations (takeoff/land/etc.) are ignored - this only
  // seeds the map's planned waypoints, it does not reconstruct a full plan.
  const loadFromMissionJson = useCallback((jsonText: string) => {
    const parsed: unknown = JSON.parse(jsonText);
    const rawItems: unknown[] = [];

    const collectFrom = (payload: unknown) => {
      if (Array.isArray(payload)) {
        rawItems.push(...payload);
      } else if (payload && typeof payload === "object" && Array.isArray((payload as { items?: unknown }).items)) {
        rawItems.push(...(payload as { items: unknown[] }).items);
      }
    };

    if (parsed && typeof parsed === "object" && Array.isArray((parsed as { operations?: unknown }).operations)) {
      for (const op of (parsed as { operations: Record<string, unknown>[] }).operations) {
        if (op && typeof op === "object" && "waypoints" in op) {
          collectFrom(op.waypoints);
        }
      }
    } else {
      collectFrom(parsed);
    }

    const loaded: PlacedWaypoint[] = rawItems
      .filter(
        (item): item is { latitude: number; longitude: number; altitude?: number } =>
          !!item &&
          typeof item === "object" &&
          typeof (item as Record<string, unknown>).latitude === "number" &&
          typeof (item as Record<string, unknown>).longitude === "number"
      )
      .map((item, index) => ({
        id: crypto.randomUUID(),
        label: labelForIndex(index),
        latitude: item.latitude,
        longitude: item.longitude,
        altitude: item.altitude ?? DEFAULT_ALTITUDE,
        priority: DEFAULT_PRIORITY,
      }));

    setWaypoints(loaded);
    setSelectedWaypointId(null);
  }, []);

  const value = useMemo<WaypointsContextValue>(
    () => ({
      waypoints,
      selectedWaypointId,
      activeTool,
      setActiveTool,
      addWaypoint,
      updateWaypoint,
      selectWaypoint: setSelectedWaypointId,
      clearWaypoints,
      loadFromMissionJson,
    }),
    [waypoints, selectedWaypointId, activeTool, addWaypoint, updateWaypoint, clearWaypoints, loadFromMissionJson]
  );

  return <WaypointsContext.Provider value={value}>{children}</WaypointsContext.Provider>;
}

export function useWaypoints(): WaypointsContextValue {
  const ctx = useContext(WaypointsContext);
  if (!ctx) throw new Error("useWaypoints must be used within WaypointsProvider");
  return ctx;
}
