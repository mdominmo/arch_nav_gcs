import { useEffect, useRef, useState } from "react";
import { useWaypoints } from "../../state/WaypointsContext";
import { useVehicles } from "../../state/VehiclesContext";
import { usePlanning, type PlanInstance } from "../../state/PlanningContext";
import { useTheme } from "../../state/ThemeContext";
import { colorForVehicle } from "../MapView/vehicleColors";
import "./SwarmOperationsPanel.css";

// Only "VRP min-sum" sends every selected drone along the same shared
// route in formation - every other strategy partitions tasks so vehicles
// never converge on the same point (see docs/topics.md §11).
const FORMATION_STRATEGY_NAME = "VRP min-sum";
const DEFAULT_FORMATION_DIAMETER_M = 5.0;

export function SwarmOperationsPanel() {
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
  const { vehicleIds, vehicles } = useVehicles();
  const {
    strategies,
    selectedStrategy,
    setSelectedStrategy,
    status,
    error,
    requestPlan,
    plans,
    confirmPlan,
    discardPlan,
    removePlan,
    clearPlannedPlans,
  } = usePlanning();
  const { theme } = useTheme();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);

  // Vehicles already claimed by another locally tracked plan can't be handed
  // to a new planification too - the backend only knows about "busy" once a
  // plan is actually commanded, so some of this reservation only exists
  // client-side for a short time.
  const claimedVehicleIds = new Set(plans.flatMap((p) => p.proposal.routes.map((r) => r.vehicle_id)));
  const availableVehicleIds = vehicleIds.filter((id) => !vehicles[id]?.isBusy && !claimedVehicleIds.has(id));
  const availableCount = availableVehicleIds.length;
  const [vehicleCount, setVehicleCount] = useState(availableCount);
  const userSetCountRef = useRef(false);
  const [formationDiameterM, setFormationDiameterM] = useState(DEFAULT_FORMATION_DIAMETER_M);
  const isFormationStrategy = selectedStrategy === FORMATION_STRATEGY_NAME;
  const plannedPlans = plans.filter((plan) => !plan.confirmed);

  useEffect(() => {
    if (userSetCountRef.current) {
      setVehicleCount((prev) => Math.min(prev, availableCount));
    } else {
      setVehicleCount(availableCount);
    }
  }, [availableCount]);

  const handleVehicleCountChange = (value: number) => {
    userSetCountRef.current = true;
    setVehicleCount(value);
  };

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

  const handlePlan = async () => {
    setPlanError(null);
    if (availableCount === 0) {
      setPlanError("Not enough available UAVs.");
      return;
    }
    const ok = await requestPlan(
      waypoints,
      availableVehicleIds,
      vehicleCount > 0 ? vehicleCount : undefined,
      isFormationStrategy ? formationDiameterM : undefined
    );
    if (ok) clearWaypoints();
  };

  const canPlan = waypoints.length > 0 && Boolean(selectedStrategy) && status !== "planning";

  return (
    <div className="swarm-operations-panel panel">
      <h3>Swarm Operations</h3>

      <div className="swarm-operations-panel__content">
        <section className="swarm-operations-panel__planner">
          <div className="swarm-operations-panel__toolbar">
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

            <select
              value={selectedStrategy ?? ""}
              onChange={(e) => setSelectedStrategy(e.target.value)}
              disabled={strategies.length === 0}
            >
              {strategies.length === 0 && <option value="">— no strategies —</option>}
              {strategies.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>

            <label className="swarm-operations-panel__slider">
              Drones: {availableCount === 0 ? 0 : vehicleCount}/{availableCount}
              <input
                type="range"
                min={0}
                max={Math.max(availableCount, 1)}
                value={availableCount > 0 ? vehicleCount : 0}
                disabled={availableCount === 0}
                onChange={(e) => handleVehicleCountChange(Number(e.target.value))}
              />
            </label>

            {isFormationStrategy && (
              <label className="swarm-operations-panel__slider">
                Diameter (m)
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={formationDiameterM}
                  onChange={(e) => setFormationDiameterM(Math.max(0, Number(e.target.value)))}
                />
              </label>
            )}

            <button
              type="button"
              className="swarm-operations-panel__plan-button"
              onClick={handlePlan}
              disabled={!canPlan}
            >
              {status === "planning" ? "Planning…" : "Perform Planification"}
            </button>
          </div>

          {(planError || error) && (
            <p className="swarm-operations-panel__planning-error">{planError ?? error}</p>
          )}

          <div className="swarm-operations-panel__waypoint-list">
            {waypoints.length === 0 && (
              <p className="swarm-operations-panel__empty">Click the map to place a waypoint.</p>
            )}

            {waypoints.length > 1 && (
              <div className="swarm-operations-panel__chips">
                {waypoints.slice(0, -1).map((wp) => (
                  <span
                    key={wp.id}
                    className={`swarm-operations-panel__chip ${
                      wp.id === selectedWaypointId ? "swarm-operations-panel__chip--selected" : ""
                    }`}
                    onClick={() => selectWaypoint(wp.id)}
                  >
                    {wp.label}
                  </span>
                ))}
              </div>
            )}

            {waypoints.length > 0 &&
              (() => {
                const wp = waypoints[waypoints.length - 1];
                return (
                  <div
                    key={wp.id}
                    className={`swarm-operations-panel__item ${
                      wp.id === selectedWaypointId ? "swarm-operations-panel__item--selected" : ""
                    }`}
                    onClick={() => selectWaypoint(wp.id)}
                  >
                    <span className="swarm-operations-panel__label">{wp.label}</span>
                    <div className="swarm-operations-panel__fields">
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
                      <label>
                        Priority
                        <input
                          type="number"
                          min={0}
                          step="1"
                          value={wp.priority}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            updateWaypoint(wp.id, { priority: Math.max(0, Math.trunc(Number(e.target.value))) })
                          }
                        />
                      </label>
                    </div>
                  </div>
                );
              })()}
          </div>
        </section>

        <div className="swarm-operations-panel__divider" />

        <section className="swarm-operations-panel__planned">
          <div className="swarm-operations-panel__planned-header">
            <h4>Planned Operations</h4>
            <button type="button" onClick={clearPlannedPlans} disabled={plannedPlans.length === 0}>
              Clear
            </button>
          </div>

          {plannedPlans.length === 0 && (
            <p className="swarm-operations-panel__empty">Perform a planification to see pending plans here.</p>
          )}

          <div className="swarm-operations-panel__plans">
            {plannedPlans.map((plan) => (
              <PlanCard
                key={plan.proposalId}
                plan={plan}
                theme={theme}
                status={status}
                onConfirm={() => void confirmPlan(plan.proposalId)}
                onDiscard={() => discardPlan(plan.proposalId)}
                onRemove={() => removePlan(plan.proposalId)}
              />
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

function PlanCard({
  plan,
  theme,
  status,
  onConfirm,
  onDiscard,
  onRemove,
}: {
  plan: PlanInstance;
  theme: "light" | "dark";
  status: "idle" | "planning" | "confirming";
  onConfirm: () => void;
  onDiscard: () => void;
  onRemove: () => void;
}) {
  const { proposal, confirmed, dispatchResult } = plan;
  const shortId = proposal.proposal_id.slice(0, 8);

  return (
    <div
      className={`swarm-operations-panel__card ${
        confirmed ? "swarm-operations-panel__card--confirmed" : "swarm-operations-panel__card--preview"
      }`}
    >
      <div className="swarm-operations-panel__row">
        <p className="swarm-operations-panel__summary">
          <span className="swarm-operations-panel__id">#{shortId}</span> {confirmed ? "Confirmed" : "Preview"} ·{" "}
          {proposal.strategy} · {proposal.routes.length} route(s) · {proposal.unassigned_task_labels.length}{" "}
          waypoint(s) unassigned · {proposal.excluded_vehicles.length} vehicle(s) excluded
        </p>

        {!confirmed && (
          <button
            type="button"
            className="swarm-operations-panel__command-btn"
            onClick={onConfirm}
            disabled={status === "confirming"}
          >
            {status === "confirming" ? "Commanding…" : "Command operation"}
          </button>
        )}
      </div>

      <ul className="swarm-operations-panel__routes">
        {proposal.routes.map((route) => (
          <li key={route.vehicle_id}>
            <span
              className="swarm-operations-panel__color-swatch"
              style={{ background: colorForVehicle(route.vehicle_id, theme) }}
            />
            UAV {route.vehicle_id}: {route.stops.length} stop(s), {Math.round(route.total_distance_m)} m
          </li>
        ))}
      </ul>

      {proposal.excluded_vehicles.length > 0 && (
        <ul className="swarm-operations-panel__excluded">
          {proposal.excluded_vehicles.map((ev) => (
            <li key={ev.vehicle_id}>
              UAV {ev.vehicle_id} excluded — {ev.reason === "busy" ? "busy" : "no telemetry"}
            </li>
          ))}
        </ul>
      )}

      {!confirmed && (
        <div className="swarm-operations-panel__actions">
          {/* TODO: persist this plan for later reuse - intentional no-op stub */}
          <button type="button" onClick={() => {}}>
            Save Plan
          </button>
          <button type="button" onClick={onDiscard}>
            Discard preview
          </button>
        </div>
      )}

      {confirmed && dispatchResult && (
        <ul className="swarm-operations-panel__dispatch-results">
          {dispatchResult.results.map((r) => (
            <li
              key={r.vehicle_id}
              className={r.accepted ? "swarm-operations-panel__dispatch-ok" : "swarm-operations-panel__dispatch-fail"}
            >
              UAV {r.vehicle_id}: {r.accepted ? "accepted" : `rejected (${r.reason ?? "unknown"})`}
            </li>
          ))}
        </ul>
      )}

      {confirmed && (
        <div className="swarm-operations-panel__actions">
          <button type="button" onClick={onRemove}>
            Clear
          </button>
        </div>
      )}
    </div>
  );
}
