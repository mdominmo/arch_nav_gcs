from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import TYPE_CHECKING

from gcs_backend.coordinator.events import EventBus
from gcs_backend.coordinator.mission_builder import MissionBuilderRegistry
from gcs_backend.coordinator.registry import VehicleRegistry
from gcs_backend.models.assignment import (
    AssignmentProposal,
    CancelResult,
    DispatchResult,
    ExcludedVehicle,
    ProposalDispatchResult,
    Task,
    VehicleRoute,
    VehicleSnapshot,
)
from gcs_backend.models.mission import MissionPlan
from gcs_backend.models.telemetry import TelemetryDTO, VehicleDetail, VehicleSummary
from gcs_backend.planner.registry import PlannerRegistry

if TYPE_CHECKING:
    from gcs_backend.dispatcher.dispatcher_node import DispatcherNode, MissionEvent


class Coordinator:
    """Orchestrates the frontend-facing API against the planner/dispatcher.

    dispatch_mission always returns the actual accept/reject outcome from the
    dispatcher (the onboard node's real action-goal response) - it never
    short-circuits on the registry's is_busy() cache, which is a UI hint
    only. See gcs_backend/coordinator/registry.py and docs/topics.md.
    """

    def __init__(
        self,
        registry: VehicleRegistry,
        planner_registry: PlannerRegistry,
        mission_builder: MissionBuilderRegistry,
        event_bus: EventBus,
        dispatcher: "DispatcherNode | None" = None,
    ) -> None:
        self.registry = registry
        self.planner_registry = planner_registry
        self.mission_builder = mission_builder
        self.event_bus = event_bus
        self.dispatcher: "DispatcherNode | None" = dispatcher

    def list_vehicles(self) -> list[VehicleSummary]:
        return self.registry.snapshot()

    def get_vehicle(self, vehicle_id: str) -> VehicleDetail | None:
        return self.registry.get(vehicle_id)

    def list_strategies(self) -> dict[str, list[str]]:
        return self.planner_registry.list_strategies()

    def propose_assignment(
        self,
        task_type: str,
        vehicle_ids: list[str],
        tasks: list[Task],
        strategy: str | None = None,
        vehicle_count: int | None = None,
        formation_diameter_m: float | None = None,
    ) -> AssignmentProposal:
        # Busy vehicles are excluded here, before any VehicleSnapshot is
        # built - they are never offered to the planning strategy at all.
        # See docs/topics.md §5: is_busy() is otherwise a UI-hint-only cache,
        # but here it is the authoritative eligibility gate for planning
        # (the real accept/reject at dispatch time is still what protects
        # against a vehicle going busy *after* this check - see
        # dispatch_proposal).
        excluded: list[ExcludedVehicle] = []
        vehicles: list[VehicleSnapshot] = []
        for vid in vehicle_ids:
            if self.registry.is_busy(vid):
                excluded.append(ExcludedVehicle(vehicle_id=vid, reason="busy"))
                continue
            detail = self.registry.get(vid)
            if detail is None or detail.telemetry is None:
                excluded.append(ExcludedVehicle(vehicle_id=vid, reason="no_telemetry"))
                continue
            vehicles.append(
                VehicleSnapshot(
                    vehicle_id=vid,
                    latitude=detail.telemetry.latitude,
                    longitude=detail.telemetry.longitude,
                    altitude=detail.telemetry.altitude,
                )
            )
        strategy_impl = self.planner_registry.get(task_type, strategy)
        result = strategy_impl.plan(
            vehicles, tasks, vehicle_count=vehicle_count, formation_diameter_m=formation_diameter_m
        )

        return AssignmentProposal(
            proposal_id=str(uuid.uuid4()),
            task_type=task_type,
            strategy=strategy_impl.name,
            generated_at=datetime.now(timezone.utc),
            routes=result.routes,
            unassigned_vehicle_ids=result.unassigned_vehicle_ids,
            unassigned_task_labels=result.unassigned_task_labels,
            excluded_vehicles=excluded,
        )

    async def dispatch_mission(
        self, vehicle_id: str, plan: MissionPlan, mission_id: str | None = None
    ) -> DispatchResult:
        assert self.dispatcher is not None, "Coordinator.dispatcher not wired"
        mission_id = mission_id or str(uuid.uuid4())
        result = await self.dispatcher.send_mission(vehicle_id, mission_id, plan.to_flight_plan_json())
        if result.accepted:
            self.registry.set_mission(vehicle_id, mission_id)
        return result

    async def dispatch_route(self, route: VehicleRoute, task_type: str) -> DispatchResult:
        # A vehicle already armed (e.g. from a prior individual takeoff
        # command) doesn't need another takeoff prepended to this route -
        # the kernel's state machine has no notion of "already airborne"
        # for its own Idle state, so it would otherwise happily execute a
        # second, unwanted climb to takeoff_height.
        detail = self.registry.get(route.vehicle_id)
        already_airborne = bool(detail and detail.telemetry and detail.telemetry.arm_state == 1)
        plan = self.mission_builder.build_route(route, task_type, skip_takeoff=already_airborne)
        return await self.dispatch_mission(route.vehicle_id, plan)

    async def assign_and_dispatch(
        self,
        task_type: str,
        vehicle_ids: list[str],
        tasks: list[Task],
        strategy: str | None = None,
        vehicle_count: int | None = None,
        formation_diameter_m: float | None = None,
    ) -> tuple[AssignmentProposal, list[DispatchResult]]:
        proposal = self.propose_assignment(
            task_type,
            vehicle_ids,
            tasks,
            strategy,
            vehicle_count=vehicle_count,
            formation_diameter_m=formation_diameter_m,
        )
        results = [await self.dispatch_route(r, proposal.task_type) for r in proposal.routes]
        return proposal, results

    async def dispatch_proposal(self, proposal: AssignmentProposal) -> ProposalDispatchResult:
        """Dispatches a previously-computed AssignmentProposal verbatim - no
        re-planning, no re-derivation from the original tasks/vehicle_ids.
        Each RouteStop already carries its resolved Waypoint, so this is the
        one thing that guarantees the dispatched plan can never differ from
        the one the operator previewed via propose_assignment/POST /assign.

        Staleness (e.g. a vehicle went busy after the proposal was generated)
        is still caught per-vehicle by dispatch_mission's real accept/reject
        round-trip - never silently ignored, never all-or-nothing.
        """
        results = [await self.dispatch_route(r, proposal.task_type) for r in proposal.routes]
        return ProposalDispatchResult(proposal_id=proposal.proposal_id, results=results)

    async def cancel_mission(self, vehicle_id: str) -> CancelResult:
        assert self.dispatcher is not None, "Coordinator.dispatcher not wired"
        result = await self.dispatcher.cancel_mission(vehicle_id)
        return result

    def on_telemetry(self, vehicle_id: str, telemetry: TelemetryDTO) -> None:
        self.registry.update_telemetry(vehicle_id, telemetry)
        self.event_bus.publish({
            "type": "vehicle_telemetry",
            "vehicle_id": vehicle_id,
            "data": telemetry.model_dump(mode="json"),
        })

    def on_mission_event(self, vehicle_id: str, event: "MissionEvent") -> None:
        if event.event in ("completed", "canceled", "aborted", "rejected"):
            self.registry.set_mission(vehicle_id, None)
        self.event_bus.publish({
            "type": "mission_event",
            "vehicle_id": vehicle_id,
            "mission_id": event.mission_id,
            "event": event.event,
            "detail": event.detail,
            "operation_type": event.operation_type,
            "operation_index": event.operation_index,
            "progress_current": event.progress_current,
            "progress_target": event.progress_target,
        })
