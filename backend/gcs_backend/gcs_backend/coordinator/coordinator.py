from __future__ import annotations

import uuid
from typing import TYPE_CHECKING

from gcs_backend.coordinator.events import EventBus
from gcs_backend.coordinator.mission_builder import MissionBuilderRegistry
from gcs_backend.coordinator.registry import VehicleRegistry
from gcs_backend.models.assignment import (
    AssignmentProposal,
    CancelResult,
    DispatchResult,
    Task,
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
    ) -> AssignmentProposal:
        vehicles: list[VehicleSnapshot] = []
        for vid in vehicle_ids:
            detail = self.registry.get(vid)
            if detail is None or detail.telemetry is None:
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
        return strategy_impl.plan(vehicles, tasks)

    async def dispatch_mission(
        self, vehicle_id: str, plan: MissionPlan, mission_id: str | None = None
    ) -> DispatchResult:
        assert self.dispatcher is not None, "Coordinator.dispatcher not wired"
        mission_id = mission_id or str(uuid.uuid4())
        result = await self.dispatcher.send_mission(vehicle_id, mission_id, plan.to_flight_plan_json())
        if result.accepted:
            self.registry.set_mission(vehicle_id, mission_id)
        return result

    async def dispatch_task(self, vehicle_id: str, task: Task) -> DispatchResult:
        plan = self.mission_builder.build(task)
        return await self.dispatch_mission(vehicle_id, plan)

    async def assign_and_dispatch(
        self,
        task_type: str,
        vehicle_ids: list[str],
        tasks: list[Task],
        strategy: str | None = None,
    ) -> tuple[AssignmentProposal, list[DispatchResult]]:
        proposal = self.propose_assignment(task_type, vehicle_ids, tasks, strategy)
        tasks_by_label = {t.label: t for t in tasks}
        results = [
            await self.dispatch_task(a.vehicle_id, tasks_by_label[a.task_label])
            for a in proposal.assignments
        ]
        return proposal, results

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
        })
