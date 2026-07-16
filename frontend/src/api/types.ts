// Mirrors gcs_backend's Pydantic models and arch_nav_ros2_interfaces enums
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
  // 0 is highest priority, larger numbers are lower priority - only
  // consulted by the "hungarian" strategy when tasks outnumber eligible
  // vehicles (see docs/topics.md §11).
  priority?: number;
}

// A vehicle is assigned an ordered VehicleRoute (one or more RouteStops)
// rather than a single task, so a 1-stop Hungarian assignment and an N-stop
// VRP route share the exact same shape - see docs/topics.md.
export interface RouteStop {
  task_label: string;
  waypoint: Waypoint;
  order: number; // 0-based position within the vehicle's route
  leg_distance_m: number;
}

export interface VehicleRoute {
  vehicle_id: string;
  stops: RouteStop[];
  total_distance_m: number;
}

export interface ExcludedVehicle {
  vehicle_id: string;
  reason: "busy" | "no_telemetry";
}

// Coordinator-authored envelope returned by POST /assign; echo it back
// verbatim to POST /confirm so the dispatched plan can never differ from
// the one previewed.
export interface AssignmentProposal {
  proposal_id: string;
  task_type: string;
  strategy: string;
  generated_at: string;
  routes: VehicleRoute[];
  unassigned_vehicle_ids: string[];
  unassigned_task_labels: string[];
  excluded_vehicles: ExcludedVehicle[];
}

export interface DispatchResult {
  accepted: boolean;
  vehicle_id: string;
  mission_id: string;
  reason?: string | null;
}

export interface ProposalDispatchResult {
  proposal_id: string;
  results: DispatchResult[];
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
      // Only populated for "progress" events - mirrors
      // ExecuteFlightPlan.action's Feedback verbatim. For
      // operation_type === "WAYPOINT_FOLLOWING", progress_current is the
      // 0-based index of the waypoint just reached.
      operation_type?: string | null;
      operation_index?: number | null;
      progress_current?: number | null;
      progress_target?: number | null;
    };
