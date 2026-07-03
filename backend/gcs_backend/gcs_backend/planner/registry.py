"""Registry of pluggable PlanningStrategy implementations, keyed by task
type, so new task types/algorithms can be added without touching existing
strategies (see docs/topics.md, "Future extension points")."""
from __future__ import annotations

from gcs_backend.planner.base import PlanningStrategy


class UnknownStrategyError(KeyError):
    pass


class PlannerRegistry:
    def __init__(self) -> None:
        self._strategies: dict[str, dict[str, PlanningStrategy]] = {}

    def register(self, strategy: PlanningStrategy) -> None:
        self._strategies.setdefault(strategy.task_type, {})[strategy.name] = strategy

    def get(self, task_type: str, strategy_name: str | None = None) -> PlanningStrategy:
        by_name = self._strategies.get(task_type)
        if not by_name:
            raise UnknownStrategyError(f"No strategies registered for task_type={task_type!r}")
        if strategy_name is None:
            # Deterministic default: the first registered strategy for this task type.
            return next(iter(by_name.values()))
        try:
            return by_name[strategy_name]
        except KeyError as e:
            raise UnknownStrategyError(
                f"No strategy {strategy_name!r} registered for task_type={task_type!r}"
            ) from e

    def list_strategies(self) -> dict[str, list[str]]:
        return {task_type: list(by_name.keys()) for task_type, by_name in self._strategies.items()}
