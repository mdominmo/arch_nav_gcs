# Periodic vehicle state, published by the onboard flight_plan_executor node
# regardless of connection/mission state.

std_msgs/Header header
string vehicle_id

float64 latitude
float64 longitude
float64 altitude
float64 heading_rad
float64 vx
float64 vy
float64 vz

# Values are identical to arch_nav::constants enums (not renumbered) - see docs/topics.md.
int8 arm_state                # ArmState: -1 UNKNOWN, 0 DISARMED, 1 ARMED
int8 control_state            # ControlState: -1 UNKNOWN, 0 KERNEL_CONTROLLED, 1 EXTERNAL
int8 operation_status         # OperationStatus: -2 HANDOVER, -1 DISARMED, 0 IDLE, 1 RUNNING, 2 FAILED, 3 SUPERVISED

# Onboard FlightPlanExecutor's own step - see docs/topics.md.
uint8 executor_state          # 0 IDLE_NO_MISSION,1 WAITING_ARM,2 ARMING,3 WAITING_IDLE_TO_START_OP,
                               # 4 EXECUTING_OPERATION,5 CANCELING,6 DONE
string active_mission_id      # empty string if no mission in flight
