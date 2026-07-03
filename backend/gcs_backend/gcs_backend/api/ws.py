from __future__ import annotations

import asyncio

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

router = APIRouter()


@router.websocket("/ws/vehicles")
async def ws_vehicles(websocket: WebSocket) -> None:
    await websocket.accept()
    coordinator = websocket.app.state.coordinator
    event_bus = coordinator.event_bus

    await websocket.send_json({
        "type": "registry_snapshot",
        "vehicles": [v.model_dump(mode="json") for v in coordinator.list_vehicles()],
    })

    queue = event_bus.subscribe()
    try:
        while True:
            event = await queue.get()
            await websocket.send_json(event)
    except WebSocketDisconnect:
        pass
    finally:
        event_bus.unsubscribe(queue)
