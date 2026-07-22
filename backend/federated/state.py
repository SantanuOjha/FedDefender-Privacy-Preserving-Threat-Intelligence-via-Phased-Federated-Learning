"""Shared run-state: the bridge between the Flower server thread and FastAPI.

The Flower strategy runs in a background thread and appends per-round events
here; FastAPI's ``/status`` and ``/ws/federated`` read them from the event loop.
A single ``threading.Lock`` guards every field, so the WebSocket can safely poll
``events_since`` without any cross-thread asyncio juggling.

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
        self.reset()

    def reset(self, total_rounds: int = 0) -> None:
        with self._lock:
            self.status: str = "idle"           # idle|running|finished|error
            self.current_round: int = 0
            self.total_rounds: int = total_rounds
            self.events: List[Dict[str, Any]] = []
            self.error: Optional[str] = None

    def start(self, total_rounds: int) -> None:
        self.reset(total_rounds)
        with self._lock:
            self.status = "running"

    def push_round(self, event: Dict[str, Any]) -> None:
        """Record one round's metrics event (called from the strategy thread)."""
        with self._lock:
            self.current_round = int(event.get("round", self.current_round))
            self.events.append(event)

    def finish(self, status: str = "finished", error: Optional[str] = None) -> None:
        with self._lock:
            self.status = status
            self.error = error

    def is_running(self) -> bool:
        with self._lock:
            return self.status == "running"

    def snapshot(self) -> Dict[str, Any]:
        """Current status for GET /api/federated/status."""
        with self._lock:
            return {
                "status": self.status,
                "current_round": self.current_round,
                "total_rounds": self.total_rounds,
                "error": self.error,
                "latest": self.events[-1] if self.events else None,
            }

    def events_since(self, index: int) -> List[Dict[str, Any]]:
        """Round events with position >= index (for incremental WebSocket sends)."""
        with self._lock:
            return self.events[index:]

    def event_count(self) -> int:
        with self._lock:
            return len(self.events)


RUN = RunState()
