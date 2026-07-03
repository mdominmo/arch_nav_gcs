from __future__ import annotations

import os
from dataclasses import dataclass, field


@dataclass
class Config:
    known_vehicle_ids: list[str] = field(default_factory=list)
    host: str = "0.0.0.0"
    port: int = 8000


def load_config() -> Config:
    raw_ids = os.environ.get("GCS_KNOWN_VEHICLES", "")
    known_vehicle_ids = [v.strip() for v in raw_ids.split(",") if v.strip()]
    return Config(
        known_vehicle_ids=known_vehicle_ids,
        host=os.environ.get("GCS_BACKEND_HOST", "0.0.0.0"),
        port=int(os.environ.get("GCS_BACKEND_PORT", "8000")),
    )
