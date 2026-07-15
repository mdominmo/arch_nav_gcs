import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { api } from "../api/client";
import { connectVehiclesSocket, type WsStatus } from "../api/websocket";
import type { MissionPlan, TelemetryDTO, VehicleSummary, WsMessage } from "../api/types";

export interface MissionEventLogEntry {
  missionId: string;
  event: string;
  detail: string;
  at: number;
}

export interface VehicleState {
  vehicleId: string;
  isBusy: boolean;
  hasTelemetry: boolean;
  activeMissionId: string | null;
  telemetry: TelemetryDTO | null;
  events: MissionEventLogEntry[];
  // 0-based index of the last waypoint reached by the vehicle's current
  // WAYPOINT_FOLLOWING operation - null when no such operation is active.
  // Derived straight from ExecuteFlightPlan.action's live Feedback (no
  // client-side distance/proximity calculation), used by MapView to prune
  // the already-traveled part of a confirmed plan's route line.
  currentWaypointIndex: number | null;
}

interface VehiclesContextValue {
  vehicles: Record<string, VehicleState>;
  vehicleIds: string[];
  wsStatus: WsStatus;
  selectedVehicleId: string | null;
  selectVehicle: (id: string | null) => void;
  dispatchMission: (
    vehicleId: string,
    plan: MissionPlan
  ) => Promise<{ accepted: boolean; reason?: string | null; mission_id: string }>;
  cancelMission: (vehicleId: string) => Promise<{ accepted: boolean; reason?: string | null }>;
}

const VehiclesContext = createContext<VehiclesContextValue | null>(null);

const MAX_EVENTS_PER_VEHICLE = 20;

function summaryToState(prev: VehicleState | undefined, summary: VehicleSummary): VehicleState {
  return {
    vehicleId: summary.vehicle_id,
    isBusy: summary.is_busy,
    hasTelemetry: summary.has_telemetry,
    activeMissionId: summary.active_mission_id,
    telemetry: prev?.telemetry ?? null,
    events: prev?.events ?? [],
    currentWaypointIndex: prev?.currentWaypointIndex ?? null,
  };
}

export function VehiclesProvider({ children }: { children: ReactNode }) {
  const [vehicles, setVehicles] = useState<Record<string, VehicleState>>({});
  const [wsStatus, setWsStatus] = useState<WsStatus>("connecting");
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .listVehicles()
      .then((summaries) => {
        if (cancelled) return;
        setVehicles((prev) => {
          const next = { ...prev };
          for (const s of summaries) {
            next[s.vehicle_id] = summaryToState(prev[s.vehicle_id], s);
          }
          return next;
        });
      })
      .catch(() => {
        // WebSocket's registry_snapshot will fill this in if the initial
        // REST call fails transiently (e.g. backend not up yet).
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onMessage = (msg: WsMessage) => {
      if (msg.type === "registry_snapshot") {
        setVehicles((prev) => {
          const next = { ...prev };
          for (const s of msg.vehicles) {
            next[s.vehicle_id] = summaryToState(prev[s.vehicle_id], s);
          }
          return next;
        });
        return;
      }

      if (msg.type === "vehicle_telemetry") {
        setVehicles((prev) => {
          const existing = prev[msg.vehicle_id];
          const busyStates = new Set([1, 2, 3, 4, 5]); // see docs/topics.md executor_state table
          const state: VehicleState = {
            vehicleId: msg.vehicle_id,
            isBusy: Boolean(msg.data.active_mission_id) || busyStates.has(msg.data.executor_state),
            hasTelemetry: true,
            activeMissionId: msg.data.active_mission_id || null,
            telemetry: msg.data,
            events: existing?.events ?? [],
            currentWaypointIndex: existing?.currentWaypointIndex ?? null,
          };
          return { ...prev, [msg.vehicle_id]: state };
        });
        return;
      }

      if (msg.type === "mission_event") {
        setVehicles((prev) => {
          const existing = prev[msg.vehicle_id] ?? summaryToState(undefined, {
            vehicle_id: msg.vehicle_id,
            is_busy: false,
            has_telemetry: false,
            active_mission_id: null,
          });
          const entry: MissionEventLogEntry = {
            missionId: msg.mission_id,
            event: msg.event,
            detail: msg.detail,
            at: Date.now(),
          };
          const events = [entry, ...existing.events].slice(0, MAX_EVENTS_PER_VEHICLE);
          const terminal = ["completed", "canceled", "aborted", "rejected"].includes(msg.event);

          let currentWaypointIndex = existing.currentWaypointIndex;
          if (msg.event === "accepted" || terminal) {
            currentWaypointIndex = null;
          } else if (
            msg.event === "progress" &&
            msg.operation_type === "WAYPOINT_FOLLOWING" &&
            typeof msg.progress_current === "number"
          ) {
            currentWaypointIndex = Math.floor(msg.progress_current);
          }

          return {
            ...prev,
            [msg.vehicle_id]: {
              ...existing,
              events,
              activeMissionId: terminal ? null : existing.activeMissionId,
              isBusy: terminal ? false : existing.isBusy,
              currentWaypointIndex,
            },
          };
        });
      }
    };

    return connectVehiclesSocket(onMessage, setWsStatus);
  }, []);

  const dispatchMission = useCallback(async (vehicleId: string, plan: MissionPlan) => {
    const result = await api.dispatchMission(vehicleId, plan);
    return { accepted: result.accepted, reason: result.reason, mission_id: result.mission_id };
  }, []);

  const cancelMission = useCallback(async (vehicleId: string) => {
    const result = await api.cancelMission(vehicleId);
    return { accepted: result.accepted, reason: result.reason };
  }, []);

  const vehicleIds = useMemo(() => Object.keys(vehicles).sort(), [vehicles]);

  const value = useMemo<VehiclesContextValue>(
    () => ({
      vehicles,
      vehicleIds,
      wsStatus,
      selectedVehicleId,
      selectVehicle: setSelectedVehicleId,
      dispatchMission,
      cancelMission,
    }),
    [vehicles, vehicleIds, wsStatus, selectedVehicleId, dispatchMission, cancelMission]
  );

  return <VehiclesContext.Provider value={value}>{children}</VehiclesContext.Provider>;
}

export function useVehicles(): VehiclesContextValue {
  const ctx = useContext(VehiclesContext);
  if (!ctx) throw new Error("useVehicles must be used within VehiclesProvider");
  return ctx;
}
