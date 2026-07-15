import { useState } from "react";
import { useVehicles } from "../../state/VehiclesContext";
import { usePlanning, type PlanInstance } from "../../state/PlanningContext";
import "./CurrentOperationsPanel.css";

type OperationEntry =
  | { key: string; kind: "individual"; vehicleId: string }
  | { key: string; kind: "swarm"; plan: PlanInstance };

export function CurrentOperationsPanel() {
  const { vehicleIds, vehicles } = useVehicles();
  const { plans } = usePlanning();
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const confirmedPlans = plans.filter((p) => p.confirmed && p.dispatchResult);

  const swarmMissionIds = new Set(
    confirmedPlans.flatMap((p) =>
      (p.dispatchResult?.results ?? []).filter((r) => r.accepted).map((r) => r.mission_id)
    )
  );

  const entries: OperationEntry[] = [
    ...vehicleIds
      .filter((id) => {
        const v = vehicles[id];
        return v?.isBusy && v.activeMissionId && !swarmMissionIds.has(v.activeMissionId);
      })
      .map((id): OperationEntry => ({ key: `individual:${id}`, kind: "individual", vehicleId: id })),
    ...confirmedPlans.map((p): OperationEntry => ({ key: `swarm:${p.proposalId}`, kind: "swarm", plan: p })),
  ];

  const selected = entries.find((e) => e.key === selectedKey) ?? null;

  return (
    <div className="current-operations-panel panel">
      <h3>Current Operations</h3>

      {entries.length === 0 && <p className="current-operations-panel__empty">No operations in progress.</p>}

      <ul className="current-operations-panel__list">
        {entries.map((e) => (
          <li
            key={e.key}
            className={`current-operations-panel__item ${
              e.key === selectedKey ? "current-operations-panel__item--selected" : ""
            }`}
            onClick={() => setSelectedKey(e.key)}
          >
            <span className="current-operations-panel__name">
              {e.kind === "individual" ? `UAV ${e.vehicleId}` : `Swarm #${e.plan.proposal.proposal_id.slice(0, 8)}`}
            </span>
            <span
              className={`badge ${e.kind === "individual" ? "badge--idle" : "badge--busy"}`}
            >
              {e.kind === "individual" ? "Individual" : "Swarm operation"}
            </span>
          </li>
        ))}
      </ul>

      {selected && (
        <div className="current-operations-panel__overlay" onClick={() => setSelectedKey(null)}>
          <div className="current-operations-panel__popup" onClick={(e) => e.stopPropagation()}>
            <div className="current-operations-panel__popup-header">
              <span
                className={`badge ${selected.kind === "individual" ? "badge--idle" : "badge--busy"}`}
              >
                {selected.kind === "individual" ? "Individual" : "Swarm operation"}
              </span>
              <button
                type="button"
                className="current-operations-panel__popup-close"
                onClick={() => setSelectedKey(null)}
                aria-label="Close"
              >
                ✕
              </button>
            </div>
            {selected.kind === "individual" && <IndividualDetail vehicleId={selected.vehicleId} />}
            {selected.kind === "swarm" && <SwarmDetail plan={selected.plan} />}
          </div>
        </div>
      )}
    </div>
  );
}

function IndividualDetail({ vehicleId }: { vehicleId: string }) {
  const { vehicles } = useVehicles();
  const v = vehicles[vehicleId];

  return (
    <div className="current-operations-panel__detail">
      <p className="current-operations-panel__detail-title">UAV {vehicleId}</p>
      {v?.activeMissionId ? (
        <p>
          Active mission: <code>{v.activeMissionId}</code>
        </p>
      ) : (
        <p className="current-operations-panel__empty">No mission in progress.</p>
      )}
      <ul className="current-operations-panel__log">
        {v?.events.map((ev, i) => (
          <li key={`${ev.at}-${i}`}>
            <span className="current-operations-panel__event">{ev.event}</span>
            {ev.detail && <span className="current-operations-panel__event-detail"> — {ev.detail}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

function SwarmDetail({ plan }: { plan: PlanInstance }) {
  const { vehicles } = useVehicles();
  const { proposal, dispatchResult } = plan;

  return (
    <div className="current-operations-panel__detail">
      <p className="current-operations-panel__detail-title">
        Swarm #{proposal.proposal_id.slice(0, 8)} · {proposal.strategy}
      </p>
      <ul className="current-operations-panel__vehicle-list">
        {proposal.routes.map((route) => {
          const result = dispatchResult?.results.find((r) => r.vehicle_id === route.vehicle_id);
          const currentWaypointIndex = vehicles[route.vehicle_id]?.currentWaypointIndex;
          return (
            <li key={route.vehicle_id}>
              <span className="current-operations-panel__name">UAV {route.vehicle_id}</span>
              {!result && <span className="current-operations-panel__empty">pending</span>}
              {result && !result.accepted && (
                <span className="current-operations-panel__dispatch-fail">rejected ({result.reason ?? "unknown"})</span>
              )}
              {result?.accepted && (
                <span className="current-operations-panel__dispatch-ok">
                  waypoint {(currentWaypointIndex ?? 0) + 1}/{route.stops.length}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
