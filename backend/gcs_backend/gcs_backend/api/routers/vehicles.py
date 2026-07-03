from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request, status

from gcs_backend.models.assignment import CancelResult, DispatchResult
from gcs_backend.models.mission import MissionPlan
from gcs_backend.models.telemetry import VehicleDetail, VehicleSummary
from pydantic import BaseModel

router = APIRouter(prefix="/api/v1/vehicles", tags=["vehicles"])


class DispatchMissionRequest(BaseModel):
    mission_id: str | None = None
    plan: MissionPlan


@router.get("", response_model=list[VehicleSummary])
def list_vehicles(request: Request) -> list[VehicleSummary]:
    return request.app.state.coordinator.list_vehicles()


@router.get("/{vehicle_id}", response_model=VehicleDetail)
def get_vehicle(vehicle_id: str, request: Request) -> VehicleDetail:
    detail = request.app.state.coordinator.get_vehicle(vehicle_id)
    if detail is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="unknown vehicle_id")
    return detail


@router.post("/{vehicle_id}/missions", response_model=DispatchResult, status_code=status.HTTP_202_ACCEPTED)
async def dispatch_mission(
    vehicle_id: str, body: DispatchMissionRequest, request: Request
) -> DispatchResult:
    coordinator = request.app.state.coordinator
    result = await coordinator.dispatch_mission(vehicle_id, body.plan, mission_id=body.mission_id)
    if not result.accepted:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=result.model_dump())
    return result


@router.delete("/{vehicle_id}/missions/active", response_model=CancelResult)
async def cancel_active_mission(vehicle_id: str, request: Request) -> CancelResult:
    coordinator = request.app.state.coordinator
    result = await coordinator.cancel_mission(vehicle_id)
    if not result.accepted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=result.model_dump())
    return result
