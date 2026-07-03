"""Flight-plan DTOs mirroring the exact JSON schema used by
arch_nav_json_flight_plan and arch_nav_flight_plan_executor (see
docs/topics.md for the shared contract). MissionPlan.to_flight_plan_json()
produces the exact string sent as an ExecuteFlightPlan action goal.
"""
from __future__ import annotations

from enum import Enum
from typing import Union

from pydantic import BaseModel, model_validator


class ReferenceFrame(str, Enum):
    GLOBAL_WGS84 = "GLOBAL_WGS84"
    LOCAL_NED = "LOCAL_NED"
    LOCAL_ENU = "LOCAL_ENU"
    BODY_FCS = "BODY_FCS"


class Waypoint(BaseModel):
    latitude: float
    longitude: float
    altitude: float


class TakeoffPayload(BaseModel):
    height: float
    frame: ReferenceFrame = ReferenceFrame.LOCAL_NED


class ChangeYawPayload(BaseModel):
    yaw_rad: float
    frame: ReferenceFrame = ReferenceFrame.BODY_FCS


class WaypointsPayloadObject(BaseModel):
    frame: ReferenceFrame = ReferenceFrame.GLOBAL_WGS84
    items: list[Waypoint]


WaypointsPayload = Union[list[Waypoint], WaypointsPayloadObject]


class SetRoiPayload(BaseModel):
    latitude: float
    longitude: float
    altitude: float
    frame: ReferenceFrame = ReferenceFrame.GLOBAL_WGS84


class LandPayload(BaseModel):
    pass


class MissionOperation(BaseModel):
    takeoff: TakeoffPayload | None = None
    change_yaw: ChangeYawPayload | None = None
    waypoints: WaypointsPayload | None = None
    land: LandPayload | None = None
    set_roi: SetRoiPayload | None = None

    @model_validator(mode="after")
    def exactly_one_key(self) -> "MissionOperation":
        set_fields = [
            name for name in ("takeoff", "change_yaw", "waypoints", "land", "set_roi")
            if getattr(self, name) is not None
        ]
        if len(set_fields) != 1:
            raise ValueError(
                f"MissionOperation must set exactly one operation, got: {set_fields}"
            )
        return self


class MissionPlan(BaseModel):
    operations: list[MissionOperation]

    def to_flight_plan_json(self) -> str:
        return self.model_dump_json(exclude_none=True)
