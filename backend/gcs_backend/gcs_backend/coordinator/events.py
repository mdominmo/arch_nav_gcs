"""Broadcasts JSON-able events to connected WebSocket clients. publish() must
be safe to call from the rclpy background thread (telemetry/mission-event
callbacks arrive there); it hops onto the asyncio loop via
call_soon_threadsafe rather than calling into asyncio primitives directly
from a foreign thread.
"""
from __future__ import annotations

import asyncio
from typing import Any


class EventBus:
    def __init__(self) -> None:
        self._loop: asyncio.AbstractEventLoop | None = None
        self._subscribers: set[asyncio.Queue] = set()

    def bind_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    def subscribe(self) -> asyncio.Queue:
        queue: asyncio.Queue = asyncio.Queue()
        self._subscribers.add(queue)
        return queue

    def unsubscribe(self, queue: asyncio.Queue) -> None:
        self._subscribers.discard(queue)

    def publish(self, event: dict[str, Any]) -> None:
        """Thread-safe: may be called from the rclpy background thread or
        directly from the asyncio loop's own thread."""
        if self._loop is None:
            return
        self._loop.call_soon_threadsafe(self._publish_on_loop, event)

    def _publish_on_loop(self, event: dict[str, Any]) -> None:
        for queue in list(self._subscribers):
            queue.put_nowait(event)
