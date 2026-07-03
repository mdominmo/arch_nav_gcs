"""Bridges rclpy futures (completed on the rclpy executor's background
thread) into the main thread's asyncio event loop, so DispatcherNode methods
can be plain `async def` coroutines awaited from FastAPI request handlers.

Design: rclpy spins on a dedicated background thread (see main.py); FastAPI/
uvicorn owns the main thread's asyncio loop. A rclpy.task.Future's
`add_done_callback` fires on whichever thread completed it (the executor
thread) - we must never touch the asyncio loop's internals from that thread
except via call_soon_threadsafe.
"""
from __future__ import annotations

import asyncio
from typing import Any

import rclpy.task


def rclpy_future_to_asyncio(
    rclpy_future: rclpy.task.Future, loop: asyncio.AbstractEventLoop
) -> asyncio.Future:
    aio_future: asyncio.Future = loop.create_future()

    def _on_done(_: rclpy.task.Future) -> None:
        def _resolve() -> None:
            if aio_future.done():
                return
            exc = rclpy_future.exception()
            if exc is not None:
                aio_future.set_exception(exc)
            else:
                aio_future.set_result(rclpy_future.result())

        loop.call_soon_threadsafe(_resolve)

    rclpy_future.add_done_callback(_on_done)
    return aio_future


async def await_rclpy(rclpy_future: rclpy.task.Future) -> Any:
    return await rclpy_future_to_asyncio(rclpy_future, asyncio.get_running_loop())
