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
import type { AssignmentProposal, ProposalDispatchResult, Task } from "../api/types";
import type { PlacedWaypoint } from "./WaypointsContext";
import { useVehicles, type VehicleState } from "./VehiclesContext";

const TASK_TYPE = "waypoint";

type PlanningStatus = "idle" | "planning" | "confirming";

const TERMINAL_MISSION_EVENTS = new Set(["completed", "canceled", "aborted", "rejected"]);

export interface PlanInstance {
  proposalId: string;
  proposal: AssignmentProposal;
  confirmed: boolean;
  dispatchResult: ProposalDispatchResult | null;
}

interface PlanningContextValue {
  strategies: string[];
  selectedStrategy: string | null;
  setSelectedStrategy: (name: string) => void;
  plans: PlanInstance[];
  status: PlanningStatus;
  error: string | null;
  requestPlan: (
    waypoints: PlacedWaypoint[],
    vehicleIds: string[],
    vehicleCount?: number,
    formationDiameterM?: number
  ) => Promise<boolean>;
  confirmPlan: (proposalId: string) => Promise<ProposalDispatchResult | null>;
  discardPlan: (proposalId: string) => void;
  removePlan: (proposalId: string) => void;
  clearPlannedPlans: () => void;
  clearAllPlans: () => void;
}

const PlanningContext = createContext<PlanningContextValue | null>(null);

function isRouteMissionTerminal(
  vehicles: Record<string, VehicleState>,
  vehicleId: string,
  missionId: string
): boolean {
  const events = vehicles[vehicleId]?.events ?? [];
  return events.some((e) => e.missionId === missionId && TERMINAL_MISSION_EVENTS.has(e.event));
}

export function PlanningProvider({ children }: { children: ReactNode }) {
  const { vehicles } = useVehicles();

  const [strategies, setStrategies] = useState<string[]>([]);
  const [selectedStrategy, setSelectedStrategyState] = useState<string | null>(null);
  const [plans, setPlans] = useState<PlanInstance[]>([]);
  const [status, setStatus] = useState<PlanningStatus>("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .listStrategies()
      .then((byTaskType) => {
        if (cancelled) return;
        const names = byTaskType[TASK_TYPE] ?? [];
        setStrategies(names);
        setSelectedStrategyState((prev) => prev ?? names[0] ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setPlans((prev) =>
      prev.filter((plan) => {
        if (!plan.confirmed || !plan.dispatchResult) return true;
        const allDone = plan.dispatchResult.results.every(
          (r) => !r.accepted || isRouteMissionTerminal(vehicles, r.vehicle_id, r.mission_id)
        );
        return !allDone;
      })
    );
  }, [vehicles]);

  const requestPlan = useCallback(
    async (
      planWaypoints: PlacedWaypoint[],
      vehicleIds: string[],
      vehicleCount?: number,
      formationDiameterM?: number
    ) => {
      if (planWaypoints.length === 0 || !selectedStrategy) return false;
      setStatus("planning");
      setError(null);
      try {
        const tasks: Task[] = planWaypoints.map((wp) => ({
          label: wp.label,
          waypoint: { latitude: wp.latitude, longitude: wp.longitude, altitude: wp.altitude },
          task_type: TASK_TYPE,
          priority: wp.priority,
        }));
        const result = await api.proposeAssignment(
          TASK_TYPE,
          vehicleIds,
          tasks,
          selectedStrategy,
          vehicleCount,
          formationDiameterM
        );
        setPlans((prev) => [
          ...prev,
          { proposalId: result.proposal_id, proposal: result, confirmed: false, dispatchResult: null },
        ]);
        return true;
      } catch (e) {
        setError(e instanceof Error ? e.message : "Planning request failed.");
        return false;
      } finally {
        setStatus("idle");
      }
    },
    [selectedStrategy]
  );

  const confirmPlan = useCallback(
    async (proposalId: string) => {
      const plan = plans.find((p) => p.proposalId === proposalId && !p.confirmed);
      if (!plan) return null;
      setStatus("confirming");
      setError(null);
      try {
        const result = await api.confirmProposal(plan.proposal);
        setPlans((prev) =>
          prev.map((p) => (p.proposalId === proposalId ? { ...p, confirmed: true, dispatchResult: result } : p))
        );
        return result;
      } catch (e) {
        setError(e instanceof Error ? e.message : "Confirming the plan failed.");
        return null;
      } finally {
        setStatus("idle");
      }
    },
    [plans]
  );

  const discardPlan = useCallback((proposalId: string) => {
    setPlans((prev) => prev.filter((p) => p.proposalId !== proposalId || p.confirmed));
    setError(null);
  }, []);

  const removePlan = useCallback((proposalId: string) => {
    setPlans((prev) => prev.filter((p) => p.proposalId !== proposalId));
  }, []);

  const clearPlannedPlans = useCallback(() => {
    setPlans((prev) => prev.filter((p) => p.confirmed));
    setError(null);
  }, []);

  const clearAllPlans = useCallback(() => {
    setPlans([]);
    setError(null);
  }, []);

  const value = useMemo<PlanningContextValue>(
    () => ({
      strategies,
      selectedStrategy,
      setSelectedStrategy: setSelectedStrategyState,
      plans,
      status,
      error,
      requestPlan,
      confirmPlan,
      discardPlan,
      removePlan,
      clearPlannedPlans,
      clearAllPlans,
    }),
    [
      strategies,
      selectedStrategy,
      plans,
      status,
      error,
      requestPlan,
      confirmPlan,
      discardPlan,
      removePlan,
      clearPlannedPlans,
      clearAllPlans,
    ]
  );

  return <PlanningContext.Provider value={value}>{children}</PlanningContext.Provider>;
}

export function usePlanning(): PlanningContextValue {
  const ctx = useContext(PlanningContext);
  if (!ctx) throw new Error("usePlanning must be used within PlanningProvider");
  return ctx;
}
