from __future__ import annotations

from fastapi import APIRouter, Request
from pydantic import BaseModel

from gcs_backend.models.assignment import AssignmentProposal, DispatchResult, Task

router = APIRouter(prefix="/api/v1/planning", tags=["planning"])


class AssignRequest(BaseModel):
    task_type: str
    vehicle_ids: list[str]
    tasks: list[Task]
    strategy: str | None = None


@router.get("/strategies")
def list_strategies(request: Request) -> dict[str, list[str]]:
    return request.app.state.coordinator.list_strategies()


@router.post("/assign", response_model=AssignmentProposal)
def assign(body: AssignRequest, request: Request) -> AssignmentProposal:
    """Dry-run only: proposes an assignment without dispatching anything."""
    return request.app.state.coordinator.propose_assignment(
        body.task_type, body.vehicle_ids, body.tasks, body.strategy
    )


@router.post("/assign_and_dispatch")
async def assign_and_dispatch(body: AssignRequest, request: Request) -> dict:
    """Assigns then dispatches each resulting mission. Partial failure is
    possible and reported per-vehicle - one busy UAV must not block others.
    """
    coordinator = request.app.state.coordinator
    proposal, results = await coordinator.assign_and_dispatch(
        body.task_type, body.vehicle_ids, body.tasks, body.strategy
    )
    return {
        "proposal": proposal.model_dump(),
        "results": [r.model_dump() for r in results],
    }
