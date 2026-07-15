import { ViewSelector } from "./components/ViewSelector/ViewSelector";
import { MapView } from "./components/MapView/MapView";
import { SwarmOperationsPanel } from "./components/SwarmOperationsPanel/SwarmOperationsPanel";
import { UasSelector } from "./components/UasSelector/UasSelector";
import { CurrentOperationsPanel } from "./components/CurrentOperationsPanel/CurrentOperationsPanel";
import { VehicleCommandPanel } from "./components/VehicleCommandPanel/VehicleCommandPanel";
import { useVehicles } from "./state/VehiclesContext";
import { Panel, PanelGroup, PanelResizeHandle } from "react-resizable-panels";
import "./App.css";

export function App() {
  const { selectedVehicleId } = useVehicles();

  return (
    <div className="app">
      <ViewSelector />

      <main className="app__main">
        <PanelGroup direction="horizontal" autoSaveId="arch_nav_gcs.layout.main.v2">
          <Panel defaultSize={75} minSize={40}>
            <PanelGroup direction="vertical" autoSaveId="arch_nav_gcs.layout.map-column.v2">
              <Panel defaultSize={60} minSize={20} className="app__panel-content app__panel-content--map">
                <div className="app__map-wrapper">
                  <MapView />
                  <VehicleCommandPanel key={selectedVehicleId ?? "none"} />
                </div>
              </Panel>
              <PanelResizeHandle className="app__resize-handle app__resize-handle--row" />
              <Panel defaultSize={40} minSize={15} className="app__panel-content">
                <SwarmOperationsPanel />
              </Panel>
            </PanelGroup>
          </Panel>

          <PanelResizeHandle className="app__resize-handle app__resize-handle--column" />

          <Panel defaultSize={20} minSize={15}>
            <PanelGroup direction="vertical" autoSaveId="arch_nav_gcs.layout.sidebar.v2">
              <Panel defaultSize={30} minSize={10} className="app__panel-content">
                <UasSelector />
              </Panel>
              <PanelResizeHandle className="app__resize-handle app__resize-handle--row" />
              <Panel defaultSize={70} minSize={15} className="app__panel-content">
                <CurrentOperationsPanel />
              </Panel>
            </PanelGroup>
          </Panel>
        </PanelGroup>
      </main>
    </div>
  );
}
