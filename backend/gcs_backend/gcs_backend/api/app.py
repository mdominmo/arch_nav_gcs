from __future__ import annotations

import asyncio

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from gcs_backend.api.routers import planning, vehicles
from gcs_backend.api.ws import router as ws_router
from gcs_backend.coordinator.coordinator import Coordinator


def create_app(coordinator: Coordinator, cors_origins: list[str] | None = None) -> FastAPI:
    app = FastAPI(title="arch_nav_gcs backend")
    app.state.coordinator = coordinator

    if cors_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=cors_origins,
            allow_methods=["*"],
            allow_headers=["*"],
        )

    @app.on_event("startup")
    async def _bind_event_loop() -> None:
        coordinator.event_bus.bind_loop(asyncio.get_running_loop())

    app.include_router(vehicles.router)
    app.include_router(planning.router)
    app.include_router(ws_router)

    return app
