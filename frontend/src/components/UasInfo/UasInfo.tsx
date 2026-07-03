import { useVehicles } from "../../state/VehiclesContext";
import { EXECUTOR_STATE_LABEL } from "../../api/types";
import "./UasInfo.css";

export function UasInfo() {
  const { selectedVehicleId, vehicles, cancelMission } = useVehicles();

  if (!selectedVehicleId) {
    return (
      <div className="uas-info panel">
        <h3>UAS info</h3>
        <p className="uas-info__empty">Select a vehicle on the map or in the UAS list.</p>
      </div>
    );
  }

  const v = vehicles[selectedVehicleId];

  return (
    <div className="uas-info panel">
      <h3>UAS info — {selectedVehicleId}</h3>

      {!v?.hasTelemetry && <p className="uas-info__empty">No telemetry received yet.</p>}

      {v?.telemetry && (
        <dl className="uas-info__grid">
          <dt>Position</dt>
          <dd>
            {v.telemetry.latitude.toFixed(6)}, {v.telemetry.longitude.toFixed(6)}
          </dd>
          <dt>Altitude</dt>
          <dd>{v.telemetry.altitude.toFixed(1)} m</dd>
          <dt>Heading</dt>
          <dd>{((v.telemetry.heading_rad * 180) / Math.PI).toFixed(0)}°</dd>
          <dt>Executor state</dt>
          <dd>{EXECUTOR_STATE_LABEL[v.telemetry.executor_state] ?? v.telemetry.executor_state}</dd>
        </dl>
      )}

      {v?.isBusy && (
        <div className="uas-info__busy">
          <p>
            Executing mission <code>{v.activeMissionId}</code>. Cancel it before sending a new one.
          </p>
          <button type="button" onClick={() => cancelMission(selectedVehicleId)}>
            Cancel mission
          </button>
        </div>
      )}
    </div>
  );
}
