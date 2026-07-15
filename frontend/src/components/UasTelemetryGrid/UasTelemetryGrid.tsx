import { EXECUTOR_STATE_LABEL, type TelemetryDTO } from "../../api/types";
import "./UasTelemetryGrid.css";

interface UasTelemetryGridProps {
  telemetry: TelemetryDTO | null;
}

export function UasTelemetryGrid({ telemetry }: UasTelemetryGridProps) {
  if (!telemetry) {
    return <p className="uas-telemetry-grid__empty">No telemetry received yet.</p>;
  }

  return (
    <dl className="uas-telemetry-grid">
      <dt>Position</dt>
      <dd>
        {telemetry.latitude.toFixed(6)}, {telemetry.longitude.toFixed(6)}
      </dd>
      <dt>Altitude</dt>
      <dd>{telemetry.altitude.toFixed(1)} m</dd>
      <dt>Heading</dt>
      <dd>{((telemetry.heading_rad * 180) / Math.PI).toFixed(0)}°</dd>
      <dt>Executor state</dt>
      <dd>{EXECUTOR_STATE_LABEL[telemetry.executor_state] ?? telemetry.executor_state}</dd>
    </dl>
  );
}
