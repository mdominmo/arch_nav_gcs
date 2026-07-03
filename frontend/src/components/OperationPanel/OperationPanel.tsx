import { useVehicles } from "../../state/VehiclesContext";
import "./OperationPanel.css";

export function OperationPanel() {
  const { selectedVehicleId, vehicles } = useVehicles();

  if (!selectedVehicleId) {
    return (
      <div className="operation-panel panel">
        <h3>Operation</h3>
        <p className="operation-panel__empty">No vehicle selected.</p>
      </div>
    );
  }

  const v = vehicles[selectedVehicleId];

  return (
    <div className="operation-panel panel">
      <h3>Operation — {selectedVehicleId}</h3>

      {!v?.activeMissionId && <p className="operation-panel__empty">No mission in progress.</p>}
      {v?.activeMissionId && <p>Active mission: {v.activeMissionId}</p>}

      <ul className="operation-panel__log">
        {v?.events.map((e, i) => (
          <li key={`${e.at}-${i}`}>
            <span className="operation-panel__event">{e.event}</span>
            {e.detail && <span className="operation-panel__detail"> — {e.detail}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
