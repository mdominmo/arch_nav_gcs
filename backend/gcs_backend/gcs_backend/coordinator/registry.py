"""In-memory vehicle registry. Guarded by a plain threading.Lock since it is
called from both the rclpy background thread (telemetry callbacks) and the
main asyncio thread (REST reads) - small dict, tiny critical sections, a lock
is simpler and sufficient at this scale.

is_busy() is a telemetry-derived CACHE HINT ONLY, for fast UI feedback. It is
never authoritative: the onboard node's action-goal accept/reject outcome is
the real source of truth for whether a vehicle is busy (see
Coordinator.dispatch_mission and docs/topics.md).
"""
from __future__ import annotations

import threading
from dataclasses import dataclass, field
from datetime import datetime, timezone

from gcs_backend.models.telemetry import TelemetryDTO, VehicleDetail, VehicleSummary

# executor_state values that mean "a mission is in flight" - see docs/topics.md.
_BUSY_EXECUTOR_STATES = {1, 2, 3, 4, 5}  # WAITING_ARM..CANCELING


@dataclass
class VehicleRecord:
    vehicle_id: str
    telemetry: TelemetryDTO | None = None
    last_seen: datetime | None = None
    current_mission_id: str | None = None


class VehicleRegistry:
    def __init__(self, known_vehicle_ids: list[str]) -> None:
        self._lock = threading.Lock()
        self._vehicles: dict[str, VehicleRecord] = {
            vid: VehicleRecord(vehicle_id=vid) for vid in known_vehicle_ids
        }

    def known_vehicle_ids(self) -> list[str]:
        with self._lock:
            return list(self._vehicles.keys())

    def snapshot(self) -> list[VehicleSummary]:
        with self._lock:
            return [self._summary(r) for r in self._vehicles.values()]

    def get(self, vehicle_id: str) -> VehicleDetail | None:
        with self._lock:
            record = self._vehicles.get(vehicle_id)
            if record is None:
                return None
            return VehicleDetail(
                **self._summary(record).model_dump(),
                telemetry=record.telemetry,
            )

    def is_busy(self, vehicle_id: str) -> bool:
        with self._lock:
            record = self._vehicles.get(vehicle_id)
            if record is None:
                return False
            return self._is_busy_locked(record)

    def update_telemetry(self, vehicle_id: str, telemetry: TelemetryDTO) -> None:
        with self._lock:
            record = self._vehicles.setdefault(vehicle_id, VehicleRecord(vehicle_id=vehicle_id))
            record.telemetry = telemetry
            record.last_seen = datetime.now(timezone.utc)
            record.current_mission_id = telemetry.active_mission_id or None

    def set_mission(self, vehicle_id: str, mission_id: str | None) -> None:
        with self._lock:
            record = self._vehicles.setdefault(vehicle_id, VehicleRecord(vehicle_id=vehicle_id))
            record.current_mission_id = mission_id

    def _is_busy_locked(self, record: VehicleRecord) -> bool:
        if record.current_mission_id:
            return True
        if record.telemetry is not None:
            return record.telemetry.executor_state in _BUSY_EXECUTOR_STATES
        return False

    def _summary(self, record: VehicleRecord) -> VehicleSummary:
        return VehicleSummary(
            vehicle_id=record.vehicle_id,
            is_busy=self._is_busy_locked(record),
            has_telemetry=record.telemetry is not None,
            active_mission_id=record.current_mission_id,
        )
