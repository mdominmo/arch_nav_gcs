// Mirrors gcs_backend's Pydantic models and arch_nav_gcs_interfaces enums
// exactly - see docs/topics.md, the single source of truth for this wire
// contract. Keep in sync with backend/gcs_backend/gcs_backend/models/*.py.

export type ReferenceFrame = "GLOBAL_WGS84" | "LOCAL_NED" | "LOCAL_ENU" | "BODY_FCS";

export interface Waypoint {
  latitude: number;
  longitude: number;
  altitude: number;
}

export interface TakeoffPayload {
  height: number;
  frame?: ReferenceFrame;
}

export interface ChangeYawPayload {
  yaw_rad: number;
  frame?: ReferenceFrame;
}

export interface WaypointsPayloadObject {
  frame?: ReferenceFrame;
  items: Waypoint[];
}

export type WaypointsPayload = Waypoint[] | WaypointsPayloadObject;

export interface SetRoiPayload {
  latitude: number;
  longitude: number;
  altitude: number;
  frame?: ReferenceFrame;
}

// eslint-disable-next-line @typescript-eslint/no-empty-interface
export interface LandPayload {}

export interface MissionOperation {
  takeoff?: TakeoffPayload;
  change_yaw?: ChangeYawPayload;
  waypoints?: WaypointsPayload;
  land?: LandPayload;
  set_roi?: SetRoiPayload;
}

export interface MissionPlan {
  operations: MissionOperation[];
}

// arch_nav::constants::OperationStatus - see docs/topics.md §3.
export const OPERATION_STATUS = {
  HANDOVER: -2,
  DISARMED: -1,
  IDLE: 0,
  RUNNING: 1,
  FAILED: 2,
  SUPERVISED: 3,
} as const;

// FlightPlanExecutor::Step wire values - see docs/topics.md §3.
export const EXECUTOR_STATE = {
  IDLE_NO_MISSION: 0,
  WAITING_ARM: 1,
  ARMING: 2,
  WAITING_IDLE_TO_START_OP: 3,
  EXECUTING_OPERATION: 4,
  CANCELING: 5,
  DONE: 6,
} as const;

export const EXECUTOR_STATE_LABEL: Record<number, string> = {
  0: "Idle",
  1: "Waiting to arm",
  2: "Arming",
  3: "Waiting to start operation",
  4: "Executing operation",
  5: "Canceling",
  6: "Done",
};

export interface TelemetryDTO {
  vehicle_id: string;
  stamp: string;
  latitude: number;
  longitude: number;
  altitude: number;
  heading_rad: number;
  vx: number;
  vy: number;
  vz: number;
  arm_state: number;
  control_state: number;
  operation_status: number;
  executor_state: number;
  active_mission_id: string;
}

export interface VehicleSummary {
  vehicle_id: string;
  is_busy: boolean;
  has_telemetry: boolean;
  active_mission_id: string | null;
}

export interface VehicleDetail extends VehicleSummary {
  telemetry: TelemetryDTO | null;
}

export interface Task {
  label: string;
  waypoint: Waypoint;
  task_type?: string;
}

export interface Assignment {
  vehicle_id: string;
  task_label: string;
  cost: number;
}

export interface AssignmentProposal {
  assignments: Assignment[];
  unassigned_vehicle_ids: string[];
  unassigned_task_labels: string[];
}

export interface DispatchResult {
  accepted: boolean;
  vehicle_id: string;
  mission_id: string;
  reason?: string | null;
}

export interface CancelResult {
  accepted: boolean;
  vehicle_id: string;
  reason?: string | null;
}

export type WsMessage =
  | { type: "registry_snapshot"; vehicles: VehicleSummary[] }
  | { type: "vehicle_telemetry"; vehicle_id: string; data: TelemetryDTO }
  | {
      type: "mission_event";
      vehicle_id: string;
      mission_id: string;
      event: "accepted" | "rejected" | "progress" | "completed" | "canceled" | "aborted";
      detail: string;
    };
