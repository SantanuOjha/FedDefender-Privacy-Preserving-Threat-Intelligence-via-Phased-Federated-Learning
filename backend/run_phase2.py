#!/usr/bin/env python3
"""FedDefender Phase 2 integration runner.

Spawns 1 Flower aggregator server + N clients (bound to client_1.pt ... client_N.pt)
in one process, using threads over localhost gRPC, and blocks until the federated
run finishes. Reused by ``backend.main`` (FastAPI ``/api/federated/start`` calls
``run_federated`` in a background thread).

    python -m backend.run_phase2 --rounds 5
    python -m backend.run_phase2 --rounds 10 --enable-dp --epsilon 1.0
    python -m backend.run_phase2 --rounds 3 --limit 40000     # fast smoke test
"""
from __future__ import annotations

import argparse
import logging
import os
import socket
import sys
import threading
import time
from pathlib import Path
from typing import List, Optional

import flwr as fl
import torch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from backend.federated.client import DEFAULT_CLIENTS_DIR, load_partition, make_client  # noqa: E402
from backend.federated.server import (  # noqa: E402
    DEFAULT_ADDRESS, DEFAULT_HISTORY, DEFAULT_MODEL, DEFAULT_TEST, run_server)
from backend.federated.state import RUN  # noqa: E402

logging.basicConfig(level=logging.INFO,
                    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
                    datefmt="%H:%M:%S")
log = logging.getLogger("phase2")


class _Worker(threading.Thread):
    """Thread that remembers the exception its target raised (threads swallow them)."""

    def __init__(self, target, name):
        super().__init__(target=target, name=name, daemon=True)
        self.exc: Optional[BaseException] = None

    def run(self):
        try:
            self._target()
        except BaseException as e:  # noqa: BLE001 - surfaced to the orchestrator
            self.exc = e
            log.exception("%s crashed", self.name)


def _wait_port(host: str, port: int, timeout: float = 30.0) -> bool:
    """Block until the server accepts TCP connections (avoids a client connect race)."""
    deadline = time.time() + timeout
    while time.time() < deadline:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.settimeout(1.0)
            if s.connect_ex((host, port)) == 0:
                return True
        time.sleep(0.3)
    return False


def available_clients(clients_dir: Path = DEFAULT_CLIENTS_DIR) -> int:
    """How many consecutive client partitions (client_1.pt, client_2.pt, ...) exist."""
    n = 0
    while (Path(clients_dir) / f"client_{n + 1}.pt").exists():
        n += 1
    return n


def run_federated(num_rounds: int = 10, num_clients: int = 3, enable_dp: bool = False,
                  epsilon: float = 1.0, **kwargs) -> None:
    """Run one full federated session and block until it completes.

    The caller claims ``RUN`` first (``RUN.start``); whatever happens here, ``RUN``
    ends as finished or error, so the dashboard never waits on a dead run.
    """
    try:
        _run(num_rounds, num_clients, enable_dp, epsilon, **kwargs)
    except Exception as e:
        RUN.finish("error", str(e))
        raise
    RUN.finish("finished")


def _run(num_rounds: int, num_clients: int, enable_dp: bool, epsilon: float, *,
         local_epochs: int = 1, host: str = DEFAULT_ADDRESS,
         clients_dir: Path = DEFAULT_CLIENTS_DIR, test_path: Path = DEFAULT_TEST,
         history_path: Path = DEFAULT_HISTORY, model_path: Path = DEFAULT_MODEL,
         max_samples: Optional[int] = None) -> None:
    ready = available_clients(clients_dir)
    if num_clients > ready or not Path(test_path).exists():
        raise FileNotFoundError(f"{num_clients} client partitions and a test split are needed, "
                                f"found {ready} partitions - run phase1_pipeline.py first")
    log.info("Phase 2 start | rounds=%d clients=%d dp=%s eps=%s epochs=%d",
             num_rounds, num_clients, enable_dp, epsilon, local_epochs)

    # Clients train side by side, so share the physical cores between them.
    torch.set_num_threads(max(1, (os.cpu_count() or 2) // 2 // num_clients))

    # Load everything before the server exists: once up, it waits for all clients, so
    # a client that failed to build would hang the run.
    test_data = load_partition(test_path)
    clients = [make_client(str(i), clients_dir, num_rounds=num_rounds, local_epochs=local_epochs,
                           enable_dp=enable_dp, epsilon=epsilon, max_samples=max_samples)
               for i in range(1, num_clients + 1)]

    server = _Worker(
        lambda: run_server(num_rounds, num_clients, host=host, test_data=test_data,
                           history_path=history_path, model_path=model_path),
        name="flower-server",
    )
    server.start()
    hostname, port = host.rsplit(":", 1)
    if not _wait_port(hostname, int(port)):
        raise RuntimeError(f"Flower server did not come up on {host}") from server.exc

    workers: List[_Worker] = [
        _Worker(lambda c=c: fl.client.start_client(server_address=host, client=c.to_client(),
                                                   max_wait_time=30),
                name=f"flower-client-{i}")
        for i, c in enumerate(clients, start=1)]
    for w in workers:
        w.start()
    for w in workers:
        w.join()
    server.join(timeout=60)

    # Server first: when it dies, the clients' connection errors are only a symptom.
    errs = [w.exc for w in (server, *workers) if w.exc]
    if errs:
        raise RuntimeError(f"federated run failed: {errs[0]}") from errs[0]
    log.info("Phase 2 complete | history -> %s", history_path)


def _parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="FedDefender Phase 2 federated runner")
    p.add_argument("--rounds", type=int, default=5)
    p.add_argument("--clients", type=int, default=3)
    p.add_argument("--local-epochs", type=int, default=1)
    p.add_argument("--enable-dp", action="store_true")
    p.add_argument("--epsilon", type=float, default=1.0)
    p.add_argument("--limit", type=int, default=None, help="cap rows/client (smoke test)")
    p.add_argument("--host", default=DEFAULT_ADDRESS)
    p.add_argument("--history", type=Path, default=DEFAULT_HISTORY)
    p.add_argument("--model", type=Path, default=DEFAULT_MODEL)
    return p.parse_args()


def main() -> None:
    try:  # Windows consoles default to cp1252; make prints UTF-8 safe.
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    a = _parse_args()
    RUN.start(a.rounds, a.epsilon if a.enable_dp else None)
    run_federated(
        num_rounds=a.rounds, num_clients=a.clients, enable_dp=a.enable_dp,
        epsilon=a.epsilon, local_epochs=a.local_epochs, host=a.host,
        max_samples=a.limit, history_path=a.history, model_path=a.model,
    )


if __name__ == "__main__":
    main()
