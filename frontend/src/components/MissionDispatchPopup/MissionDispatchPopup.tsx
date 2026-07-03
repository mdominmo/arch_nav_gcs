import { useState } from "react";
import { useVehicles } from "../../state/VehiclesContext";
import { useWaypoints, type PlacedWaypoint } from "../../state/WaypointsContext";
import { EXECUTOR_STATE_LABEL } from "../../api/types";
import type { MissionPlan } from "../../api/types";
import "./MissionDispatchPopup.css";

interface MissionDispatchPopupProps {
  vehicleId: string;
  onClose: () => void;
}

const DEFAULT_TAKEOFF_HEIGHT = 10.0;

function buildMissionPlan(confirmedWaypoints: PlacedWaypoint[]): MissionPlan {
  return {
    operations: [
      { takeoff: { height: DEFAULT_TAKEOFF_HEIGHT } },
      {
        waypoints: {
          frame: "GLOBAL_WGS84",
          items: confirmedWaypoints.map((wp) => ({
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

export function MissionDispatchPopup({ vehicleId, onClose }: MissionDispatchPopupProps) {
  const { vehicles, dispatchMission, cancelMission } = useVehicles();
  const { waypoints } = useWaypoints();
  const [pendingTaskId, setPendingTaskId] = useState<string>("");
  const [confirmedIds, setConfirmedIds] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const v = vehicles[vehicleId];
  const confirmedWaypoints = waypoints.filter((wp) => confirmedIds.includes(wp.id));
  const availableWaypoints = waypoints.filter((wp) => !confirmedIds.includes(wp.id));

  const handleConfirmTask = () => {
    if (!pendingTaskId) return;
    setConfirmedIds((prev) => [...prev, pendingTaskId]);
    setPendingTaskId("");
  };

  const handleRemoveConfirmed = (id: string) => {
    setConfirmedIds((prev) => prev.filter((x) => x !== id));
  };

  const handleSend = async () => {
    setSending(true);
    setError(null);
    try {
      const plan = buildMissionPlan(confirmedWaypoints);
      const result = await dispatchMission(vehicleId, plan);
      if (!result.accepted) {
        setError(result.reason ?? "Vehicle rejected the mission.");
      } else {
        onClose();
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="mission-popup">
      <div className="mission-popup__header">
        <h3>Configure mission — {vehicleId}</h3>
        <button type="button" className="mission-popup__close" onClick={onClose} aria-label="Close">
          ✕
        </button>
      </div>

      {v?.isBusy ? (
        <div className="mission-popup__busy">
          <p>
            This vehicle is executing mission <code>{v.activeMissionId}</code>. It must be canceled before a new
            mission can be sent.
          </p>
          <button
            type="button"
            onClick={async () => {
              await cancelMission(vehicleId);
            }}
          >
            Cancel current mission
          </button>
        </div>
      ) : (
        <div className="mission-popup__body">
          <div className="mission-popup__column mission-popup__column--left">
            <div className="mission-popup__task-select">
              <label>Select task</label>
              <select value={pendingTaskId} onChange={(e) => setPendingTaskId(e.target.value)}>
                <option value="">— choose a waypoint —</option>
                {availableWaypoints.map((wp) => (
                  <option key={wp.id} value={wp.id}>
                    Waypoint {wp.label} ({wp.latitude.toFixed(4)}, {wp.longitude.toFixed(4)})
                  </option>
                ))}
              </select>
              <button type="button" onClick={handleConfirmTask} disabled={!pendingTaskId}>
                Confirm
              </button>
            </div>

            <div className="mission-popup__confirmed">
              <label>Confirmed tasks</label>
              {confirmedWaypoints.length === 0 && (
                <p className="mission-popup__empty">No tasks confirmed yet.</p>
              )}
              <ul>
                {confirmedWaypoints.map((wp) => (
                  <li key={wp.id}>
                    Waypoint {wp.label}
                    <button type="button" onClick={() => handleRemoveConfirmed(wp.id)} aria-label={`Remove ${wp.label}`}>
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="mission-popup__column mission-popup__column--right">
            <label>Live info</label>
            {v?.telemetry ? (
              <dl>
                <dt>Position</dt>
                <dd>
                  {v.telemetry.latitude.toFixed(6)}, {v.telemetry.longitude.toFixed(6)}
                </dd>
                <dt>Altitude</dt>
                <dd>{v.telemetry.altitude.toFixed(1)} m</dd>
                <dt>State</dt>
                <dd>{EXECUTOR_STATE_LABEL[v.telemetry.executor_state] ?? v.telemetry.executor_state}</dd>
              </dl>
            ) : (
              <p className="mission-popup__empty">No telemetry yet.</p>
            )}
          </div>
        </div>
      )}

      {error && <p className="mission-popup__error">{error}</p>}

      {!v?.isBusy && (
        <div className="mission-popup__footer">
          <button
            type="button"
            className="mission-popup__send"
            disabled={confirmedWaypoints.length === 0 || sending}
            onClick={handleSend}
          >
            {sending ? "Sending…" : "Send mission"}
          </button>
        </div>
      )}
    </div>
  );
}
