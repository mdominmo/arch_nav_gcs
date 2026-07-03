import { useState } from "react";
import { ViewSelector } from "./components/ViewSelector/ViewSelector";
import { MapView } from "./components/MapView/MapView";
import { WaypointPanel } from "./components/WaypointPanel/WaypointPanel";
import { UasSelector } from "./components/UasSelector/UasSelector";
import { UasInfo } from "./components/UasInfo/UasInfo";
import { OperationPanel } from "./components/OperationPanel/OperationPanel";
import { MissionDispatchPopup } from "./components/MissionDispatchPopup/MissionDispatchPopup";
import "./App.css";

export function App() {
  const [popupVehicleId, setPopupVehicleId] = useState<string | null>(null);

  return (
    <div className="app">
      <ViewSelector />

      <main className="app__main">
        <section className="app__map-column">
          <div className="app__map-area">
            <MapView />
          </div>
          <div className="app__waypoint-area">
            <WaypointPanel />
          </div>
        </section>

        <aside className="app__sidebar">
          <UasSelector onOpenPopup={setPopupVehicleId} />
          <UasInfo />
          <OperationPanel />
        </aside>
      </main>

      {popupVehicleId && (
        <MissionDispatchPopup vehicleId={popupVehicleId} onClose={() => setPopupVehicleId(null)} />
      )}
    </div>
  );
}
