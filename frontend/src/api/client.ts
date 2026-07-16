import type {
  AssignmentProposal,
  CancelResult,
  DispatchResult,
  MissionPlan,
  ProposalDispatchResult,
  Task,
  VehicleDetail,
  VehicleSummary,
} from "./types";

const BASE_URL = import.meta.env.VITE_GCS_BACKEND_HTTP_URL ?? "";

class ApiError extends Error {
  constructor(public status: number, public body: unknown) {
    super(`API error ${status}`);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  const body = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(res.status, body);
  }
  return body as T;
}

export const api = {
  listVehicles: () => request<VehicleSummary[]>("/api/v1/vehicles"),

  getVehicle: (vehicleId: string) => request<VehicleDetail>(`/api/v1/vehicles/${vehicleId}`),

  dispatchMission: (vehicleId: string, plan: MissionPlan, missionId?: string) =>
    request<DispatchResult>(`/api/v1/vehicles/${vehicleId}/missions`, {
      method: "POST",
      body: JSON.stringify({ plan, mission_id: missionId ?? null }),
    }).catch((e) => {
      if (e instanceof ApiError && e.status === 409) {
        return e.body as DispatchResult;
      }
      throw e;
    }),

  cancelMission: (vehicleId: string) =>
    request<CancelResult>(`/api/v1/vehicles/${vehicleId}/missions/active`, {
      method: "DELETE",
    }).catch((e) => {
      if (e instanceof ApiError && e.status === 404) {
        return e.body as CancelResult;
      }
      throw e;
    }),

  listStrategies: () => request<Record<string, string[]>>("/api/v1/planning/strategies"),

  proposeAssignment: (
    taskType: string,
    vehicleIds: string[],
    tasks: Task[],
    strategy?: string,
    vehicleCount?: number,
    formationDiameterM?: number
  ) =>
    request<AssignmentProposal>("/api/v1/planning/assign", {
      method: "POST",
      body: JSON.stringify({
        task_type: taskType,
        vehicle_ids: vehicleIds,
        tasks,
        strategy: strategy ?? null,
        vehicle_count: vehicleCount ?? null,
        formation_diameter_m: formationDiameterM ?? null,
      }),
    }),

  assignAndDispatch: (taskType: string, vehicleIds: string[], tasks: Task[], strategy?: string) =>
    request<{ proposal: AssignmentProposal; results: DispatchResult[] }>(
      "/api/v1/planning/assign_and_dispatch",
      {
        method: "POST",
        body: JSON.stringify({ task_type: taskType, vehicle_ids: vehicleIds, tasks, strategy: strategy ?? null }),
      }
    ),

  // Dispatches a previously-computed AssignmentProposal verbatim - no
  // re-planning. Echo back exactly what POST /assign returned.
  confirmProposal: (proposal: AssignmentProposal) =>
    request<ProposalDispatchResult>("/api/v1/planning/confirm", {
      method: "POST",
      body: JSON.stringify({ proposal }),
    }),
};

export { ApiError };
