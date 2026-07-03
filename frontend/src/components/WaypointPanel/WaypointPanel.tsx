import { useRef } from "react";
import { useWaypoints } from "../../state/WaypointsContext";
import "./WaypointPanel.css";

export function WaypointPanel() {
  const {
    waypoints,
    activeTool,
    setActiveTool,
    selectedWaypointId,
    selectWaypoint,
    updateWaypoint,
    clearWaypoints,
    loadFromMissionJson,
  } = useWaypoints();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleLoadClick = () => fileInputRef.current?.click();

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    file.text().then((text) => {
      try {
        loadFromMissionJson(text);
      } catch {
        window.alert("Could not parse that file as a flight-plan JSON document.");
      }
    });
  };

  return (
    <div className="waypoint-panel panel">
      <h3>Map operations</h3>

      <div className="waypoint-panel__toolbar">
        <select
          value={activeTool ?? ""}
          onChange={(e) => setActiveTool(e.target.value === "waypoint" ? "waypoint" : null)}
        >
          <option value="waypoint">Waypoint</option>
        </select>
        <button type="button" onClick={clearWaypoints}>
          Clear
        </button>
        <button type="button" onClick={handleLoadClick}>
          Load
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="application/json"
          style={{ display: "none" }}
          onChange={handleFileChange}
        />
      </div>

      <div className="waypoint-panel__list">
        {waypoints.length === 0 && <p className="waypoint-panel__empty">Click the map to place a waypoint.</p>}

        {waypoints.map((wp) => (
          <div
            key={wp.id}
            className={`waypoint-panel__item ${wp.id === selectedWaypointId ? "waypoint-panel__item--selected" : ""}`}
            onClick={() => selectWaypoint(wp.id)}
          >
            <span className="waypoint-panel__label">{wp.label}</span>
            <div className="waypoint-panel__fields">
              <label>
                Lat
                <input
                  type="number"
                  step="0.00001"
                  value={wp.latitude}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => updateWaypoint(wp.id, { latitude: Number(e.target.value) })}
                />
              </label>
              <label>
                Lon
                <input
                  type="number"
                  step="0.00001"
                  value={wp.longitude}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => updateWaypoint(wp.id, { longitude: Number(e.target.value) })}
                />
              </label>
              <label>
                Alt (m)
                <input
                  type="number"
                  step="0.5"
                  value={wp.altitude}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => updateWaypoint(wp.id, { altitude: Number(e.target.value) })}
                />
              </label>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
