"""Shared run-state: the bridge between the Flower server thread and FastAPI.

The Flower strategy runs in a background thread and appends per-round events
here; FastAPI's ``/status`` and ``/ws/federated`` read them from the event loop.
A single ``threading.Lock`` guards every field, so the WebSocket can safely poll
``snapshot`` without any cross-thread asyncio juggling.

``RUN`` is a module-level singleton — one federated run at a time, which is all
the control gateway needs.
"""
from __future__ import annotations

import threading
from typing import Any, Dict, List, Optional


class RunState:
    """Thread-safe snapshot of the current (single) federated run."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.status: str = "idle"           # idle|running|finished|error
        self.total_rounds: int = 0
        self.epsilon: Optional[float] = None  # privacy budget; None = privacy off
        self.events: List[Dict[str, Any]] = []
        self.error: Optional[str] = None

    def start(self, total_rounds: int, epsilon: Optional[float] = None) -> bool:
        """Claim the single run slot. False if a run already holds it."""
        with self._lock:
            if self.status == "running":
                return False
            self.status = "running"
            self.total_rounds = total_rounds
            self.epsilon = epsilon
            self.events = []
            self.error = None
            return True

    def push_round(self, event: Dict[str, Any]) -> None:
        """Record one round's metrics event (called from the strategy thread)."""
        with self._lock:
            self.events.append(event)

    def finish(self, status: str = "finished", error: Optional[str] = None) -> None:
        with self._lock:
            self.status = status
            self.error = error

    def snapshot(self) -> Dict[str, Any]:
        """Everything the dashboard needs to draw the run."""
        with self._lock:
            return {
                "status": self.status,
                "current_round": self.events[-1]["round"] if self.events else 0,
                "total_rounds": self.total_rounds,
                "error": self.error,
                "epsilon": self.epsilon,
                "rounds": list(self.events),
            }


RUN = RunState()
