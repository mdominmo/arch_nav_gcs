import { useEffect, useState } from "react";

import { useVehicles } from "../../state/VehiclesContext";
import { useWaypoints } from "../../state/WaypointsContext";
import { useVehicleWaypoints } from "../../state/VehicleWaypointsContext";
import {
  buildLandOnlyPlan,
  buildTakeoffOnlyPlan,
  buildTakeoffWaypointsLandPlan,
  buildWaypointsLandPlan,
} from "../../state/missionPlan";
import { UasTelemetryGrid } from "../UasTelemetryGrid/UasTelemetryGrid";
import "./VehicleCommandPanel.css";

export function VehicleCommandPanel() {
  const { selectedVehicleId, vehicles, selectVehicle, dispatchMission, cancelMission } = useVehicles();
  const { waypoints: globalWaypoints } = useWaypoints();
  const {
    waypointsByVehicle,
    armedVehicleId,
    armVehicle,
    disarmVehicle,
    addWaypointFromGlobal,
    removeWaypoint,
    clearWaypoints,
    markDispatched,
  } = useVehicleWaypoints();

  const [pendingGlobalId, setPendingGlobalId] = useState("");
  const [sending, setSending] = useState(false);
  const [commandPending, setCommandPending] = useState<"takeoff" | "land" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [takeoffConfirmOpen, setTakeoffConfirmOpen] = useState(false);
  const [takeoffHeight, setTakeoffHeight] = useState("10");
  const [landConfirmOpen, setLandConfirmOpen] = useState(false);

  useEffect(() => disarmVehicle, [disarmVehicle]);

  const vehicleId = selectedVehicleId;
  if (!vehicleId) return null;

  const v = vehicles[vehicleId];
  const myWaypoints = waypointsByVehicle[vehicleId] ?? [];
  const isArmed = armedVehicleId === vehicleId;
  // arm_state: -1 UNKNOWN, 0 DISARMED, 1 ARMED (see docs/topics.md §3) -
  // used to skip a redundant takeoff when the vehicle is already airborne
  // (e.g. from the standalone Takeoff command below).
  const isAirborne = v?.telemetry?.arm_state === 1;

  const openTakeoffConfirm = () => {
    setTakeoffHeight("10");
    setTakeoffConfirmOpen(true);
  };

  const parsedTakeoffHeight = Number(takeoffHeight);
  const takeoffHeightValid = Number.isFinite(parsedTakeoffHeight) && parsedTakeoffHeight > 0;

  const handleTakeoff = async () => {
    if (!takeoffHeightValid) return;
    setTakeoffConfirmOpen(false);
    setCommandPending("takeoff");
    setError(null);
    try {
      const result = await dispatchMission(vehicleId, buildTakeoffOnlyPlan(parsedTakeoffHeight));
      if (!result.accepted) setError(result.reason ?? "Vehicle rejected takeoff.");
    } finally {
      setCommandPending(null);
    }
  };

  const openLandConfirm = () => {
    setLandConfirmOpen(true);
  };

  const handleLand = async () => {
    setLandConfirmOpen(false);
    setCommandPending("land");
    setError(null);
    try {
      const result = await dispatchMission(vehicleId, buildLandOnlyPlan());
      if (!result.accepted) setError(result.reason ?? "Vehicle rejected land.");
    } finally {
      setCommandPending(null);
    }
  };

  const handleKill = () => {
    if (!window.confirm(`KILL ${vehicleId}?`)) return;
    window.alert("Not implemented");
  };

  const handleAddFromGlobal = () => {
    const src = globalWaypoints.find((wp) => wp.id === pendingGlobalId);
    if (!src) return;
    addWaypointFromGlobal(vehicleId, src);
    setPendingGlobalId("");
  };

  const handleSendMission = async () => {
    setSending(true);
    setError(null);
    try {
      const plan = isAirborne ? buildWaypointsLandPlan(myWaypoints) : buildTakeoffWaypointsLandPlan(myWaypoints);
      const result = await dispatchMission(vehicleId, plan);
      if (!result.accepted) {
        setError(result.reason ?? "Vehicle rejected the mission.");
      } else {
        markDispatched(vehicleId, result.mission_id);
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="vehicle-command-panel">
      <div className="vehicle-command-panel__header">
        <h3>UAV - ID {vehicleId}</h3>
        <button
          type="button"
          className="vehicle-command-panel__close"
          onClick={() => selectVehicle(null)}
          aria-label="Close"
        >
          ✕
        </button>
      </div>

      <UasTelemetryGrid telemetry={v?.telemetry ?? null} />

      {v?.isBusy && (
        <div className="vehicle-command-panel__busy">
          <p>
            Executing mission <code>{v.activeMissionId}</code>. Cancel it before sending a new one.
          </p>
          <button type="button" onClick={() => cancelMission(vehicleId)}>
            Cancel mission
          </button>
        </div>
      )}

      <div className="vehicle-command-panel__commands">
        <button
          type="button"
          disabled={v?.isBusy || isAirborne || commandPending !== null}
          onClick={openTakeoffConfirm}
        >
          {commandPending === "takeoff" ? "Sending…" : "Takeoff"}
        </button>
        <button
          type="button"
          disabled={v?.isBusy || !isAirborne || commandPending !== null}
          onClick={openLandConfirm}
        >
          {commandPending === "land" ? "Sending…" : "Land"}
        </button>
        <button type="button" className="vehicle-command-panel__kill" onClick={handleKill}>
          Kill
        </button>
      </div>

      {takeoffConfirmOpen && (
        <div className="vehicle-command-panel__takeoff-confirm">
          <p>
            Send TAKEOFF to UAV <code>{vehicleId}</code>?
          </p>
          <label className="vehicle-command-panel__takeoff-height">
            Height (m)
            <input
              type="number"
              min="0.1"
              step="0.1"
              value={takeoffHeight}
              onChange={(e) => setTakeoffHeight(e.target.value)}
              autoFocus
            />
          </label>
          {!takeoffHeightValid && <p className="vehicle-command-panel__error">Enter a height greater than 0.</p>}
          <div className="vehicle-command-panel__takeoff-confirm-actions">
            <button type="button" onClick={() => setTakeoffConfirmOpen(false)}>
              Cancel
            </button>
            <button type="button" disabled={!takeoffHeightValid} onClick={handleTakeoff}>
              Confirm
            </button>
          </div>
        </div>
      )}

      {landConfirmOpen && (
        <div className="vehicle-command-panel__takeoff-confirm">
          <p>
            Send LAND to UAV <code>{vehicleId}</code>?
          </p>
          <div className="vehicle-command-panel__takeoff-confirm-actions">
            <button type="button" onClick={() => setLandConfirmOpen(false)}>
              Cancel
            </button>
            <button type="button" onClick={handleLand}>
              Confirm
            </button>
          </div>
        </div>
      )}

      <label className="vehicle-command-panel__arm-toggle">
        <input
          type="checkbox"
          checked={isArmed}
          onChange={(e) => (e.target.checked ? armVehicle(vehicleId) : disarmVehicle())}
        />
        Mark waypoints on the map
      </label>

      <label className="vehicle-command-panel__strategy">
        Planification strategy
        <select value="sequential" disabled>
          <option value="sequential">Sequential</option>
        </select>
      </label>

      <ol className="vehicle-command-panel__waypoint-list">
        {myWaypoints.length === 0 && <p className="vehicle-command-panel__empty">No waypoints yet.</p>}
        {myWaypoints.map((wp, i) => (
          <li key={wp.id}>
            <span>
              #{i + 1}
              {wp.originLabel ? ` (from ${wp.originLabel})` : ""} — {wp.latitude.toFixed(4)}, {wp.longitude.toFixed(4)}
            </span>
            <button
              type="button"
              onClick={() => removeWaypoint(vehicleId, wp.id)}
              aria-label={`Remove waypoint ${i + 1}`}
            >
              ✕
            </button>
          </li>
        ))}
      </ol>

      <div className="vehicle-command-panel__add-global">
        <select value={pendingGlobalId} onChange={(e) => setPendingGlobalId(e.target.value)}>
          <option value="">— choose a global waypoint —</option>
          {globalWaypoints.map((wp) => (
            <option key={wp.id} value={wp.id}>
              Waypoint {wp.label} ({wp.latitude.toFixed(4)}, {wp.longitude.toFixed(4)})
            </option>
          ))}
        </select>
        <button type="button" disabled={!pendingGlobalId} onClick={handleAddFromGlobal}>
          Add
        </button>
      </div>

      {error && <p className="vehicle-command-panel__error">{error}</p>}

      <div className="vehicle-command-panel__footer">
        <button
          type="button"
          className="vehicle-command-panel__send"
          disabled={myWaypoints.length === 0 || sending || v?.isBusy}
          onClick={handleSendMission}
        >
          {sending ? "Sending…" : "Send mission"}
        </button>
        <button type="button" disabled={myWaypoints.length === 0} onClick={() => clearWaypoints(vehicleId)}>
          Clear
        </button>
      </div>
    </div>
  );
}
