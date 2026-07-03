import { useVehicles } from "../../state/VehiclesContext";
import "./UasSelector.css";

interface UasSelectorProps {
  onOpenPopup: (vehicleId: string) => void;
}

export function UasSelector({ onOpenPopup }: UasSelectorProps) {
  const { vehicleIds, vehicles, selectedVehicleId, selectVehicle } = useVehicles();

  return (
    <div className="uas-selector panel">
      <h3>UAS</h3>
      {vehicleIds.length === 0 && <p className="uas-selector__empty">No vehicles configured.</p>}
      <ul className="uas-selector__list">
        {vehicleIds.map((id) => {
          const v = vehicles[id];
          return (
            <li
              key={id}
              className={`uas-selector__item ${id === selectedVehicleId ? "uas-selector__item--selected" : ""}`}
              onClick={() => {
                selectVehicle(id);
                onOpenPopup(id);
              }}
            >
              <span className="uas-selector__name">{id}</span>
              <span className={`badge ${v.isBusy ? "badge--busy" : v.hasTelemetry ? "badge--idle" : "badge--error"}`}>
                {v.isBusy ? "Busy" : v.hasTelemetry ? "Idle" : "No telemetry"}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
