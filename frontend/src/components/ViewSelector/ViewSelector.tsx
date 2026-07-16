import { useState } from "react";
import { useTheme } from "../../state/ThemeContext";
import { useVehicles } from "../../state/VehiclesContext";
import "./ViewSelector.css";

export function ViewSelector() {
  const { theme, toggleTheme } = useTheme();
  const { wsStatus } = useVehicles();
  const [settingsOpen, setSettingsOpen] = useState(false);

  return (
    <header className="view-selector">
      <div className="view-selector__title">Arch Swarm Ground Control Station</div>

      <div className={`view-selector__ws-status view-selector__ws-status--${wsStatus}`}>
        {wsStatus === "open"
          ? "Backend connected"
          : wsStatus === "connecting"
            ? "Connecting to backend…"
            : "Backend disconnected"}
      </div>

      <div className="view-selector__actions">
        <button
          type="button"
          className="view-selector__button"
          onClick={toggleTheme}
          aria-label="Toggle dark/light mode"
        >
          {theme === "dark" ? "🌙 Dark" : "☀️ Light"}
        </button>

        <button
          type="button"
          className="view-selector__button"
          onClick={() => setSettingsOpen((v) => !v)}
          aria-label="Settings"
        >
          ⚙️ Settings
        </button>

        {settingsOpen && (
          <div className="view-selector__settings-popover">
            <p>Settings are not implemented yet in this PoC.</p>
          </div>
        )}
      </div>
    </header>
  );
}
