from __future__ import annotations

import os
from dataclasses import dataclass, field


@dataclass
class Config:
    known_vehicle_ids: list[str] = field(default_factory=list)
    host: str = "0.0.0.0"
    port: int = 8000
    # CORS is only needed when the frontend calls this API cross-origin (e.g.
    # scripts/run_frontend.sh's Vite dev server talking directly to
    # localhost:8000). The nginx-proxied production setup (docker-compose.yml)
    # serves both same-origin and needs none - see docker/nginx.conf.
    cors_origins: list[str] = field(default_factory=list)


def load_config() -> Config:
    raw_ids = os.environ.get("GCS_KNOWN_VEHICLES", "")
    known_vehicle_ids = [v.strip() for v in raw_ids.split(",") if v.strip()]
    raw_origins = os.environ.get("GCS_CORS_ORIGINS", "http://localhost:5173")
    cors_origins = [v.strip() for v in raw_origins.split(",") if v.strip()]
    return Config(
        known_vehicle_ids=known_vehicle_ids,
        host=os.environ.get("GCS_BACKEND_HOST", "0.0.0.0"),
        port=int(os.environ.get("GCS_BACKEND_PORT", "8000")),
        cors_origins=cors_origins,
    )
