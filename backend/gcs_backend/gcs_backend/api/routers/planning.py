from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request, status
from pydantic import BaseModel

from gcs_backend.coordinator.mission_builder import UnknownTaskTypeError
from gcs_backend.models.assignment import AssignmentProposal, ProposalDispatchResult, Task
from gcs_backend.planner.registry import UnknownStrategyError

router = APIRouter(prefix="/api/v1/planning", tags=["planning"])


class AssignRequest(BaseModel):
    task_type: str
    vehicle_ids: list[str]
    tasks: list[Task]
    strategy: str | None = None
    # Caps how many of the eligible vehicles the strategy may use. The
    # strategy itself picks which ones - never a frontend pre-filter.
    vehicle_count: int | None = None
    # Only consumed by "VRP min-sum" (VrpMinSumStrategy): the diameter, in
    # meters, of the formation circle each vehicle is offset onto at every
    # waypoint - see docs/topics.md §11. Ignored by every other strategy.
    formation_diameter_m: float | None = None


class ConfirmRequest(BaseModel):
    proposal: AssignmentProposal  # echoed back verbatim from a prior /assign response


@router.get("/strategies")
def list_strategies(request: Request) -> dict[str, list[str]]:
    return request.app.state.coordinator.list_strategies()


@router.post("/assign", response_model=AssignmentProposal)
def assign(body: AssignRequest, request: Request) -> AssignmentProposal:
    """Dry-run only: proposes an assignment without dispatching anything."""
    try:
        return request.app.state.coordinator.propose_assignment(
            body.task_type,
            body.vehicle_ids,
            body.tasks,
            body.strategy,
            vehicle_count=body.vehicle_count,
            formation_diameter_m=body.formation_diameter_m,
        )
    except UnknownStrategyError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e)) from e


@router.post("/assign_and_dispatch")
async def assign_and_dispatch(body: AssignRequest, request: Request) -> dict:
    """Assigns then dispatches each resulting mission. Partial failure is
    possible and reported per-vehicle - one busy UAV must not block others.
    """
    coordinator = request.app.state.coordinator
    try:
        proposal, results = await coordinator.assign_and_dispatch(
            body.task_type,
            body.vehicle_ids,
            body.tasks,
            body.strategy,
            vehicle_count=body.vehicle_count,
            formation_diameter_m=body.formation_diameter_m,
        )
    except (UnknownStrategyError, UnknownTaskTypeError) as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e)) from e
    return {
        "proposal": proposal.model_dump(),
        "results": [r.model_dump() for r in results],
    }


@router.post("/confirm", response_model=ProposalDispatchResult)
async def confirm(body: ConfirmRequest, request: Request) -> ProposalDispatchResult:
    """Dispatches a previously-computed AssignmentProposal verbatim - no
    re-planning. The dispatched plan is exactly what the client previewed;
    per-vehicle accept/reject is still authoritative (see
    Coordinator.dispatch_proposal).
    """
    try:
        return await request.app.state.coordinator.dispatch_proposal(body.proposal)
    except UnknownTaskTypeError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e)) from e
