import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App";
import { ThemeProvider } from "./state/ThemeContext";
import { VehiclesProvider } from "./state/VehiclesContext";
import { WaypointsProvider } from "./state/WaypointsContext";
import "./styles/global.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <VehiclesProvider>
        <WaypointsProvider>
          <App />
        </WaypointsProvider>
      </VehiclesProvider>
    </ThemeProvider>
  </StrictMode>
);
