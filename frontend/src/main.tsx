import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App";
import { PlanningProvider } from "./state/PlanningContext";
import { ThemeProvider } from "./state/ThemeContext";
import { VehiclesProvider } from "./state/VehiclesContext";
import { VehicleWaypointsProvider } from "./state/VehicleWaypointsContext";
import { WaypointsProvider } from "./state/WaypointsContext";
import "./styles/global.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <VehiclesProvider>
        <WaypointsProvider>
          <VehicleWaypointsProvider>
            <PlanningProvider>
              <App />
            </PlanningProvider>
          </VehicleWaypointsProvider>
        </WaypointsProvider>
      </VehiclesProvider>
    </ThemeProvider>
  </StrictMode>
);
