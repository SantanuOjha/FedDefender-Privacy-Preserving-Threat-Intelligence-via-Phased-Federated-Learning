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
import socket
import sys
import threading
import time
from pathlib import Path
from typing import List, Optional

import flwr as fl

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from backend.federated.client import DEFAULT_CLIENTS_DIR, make_client  # noqa: E402
from backend.federated.server import DEFAULT_ADDRESS, DEFAULT_HISTORY, run_server  # noqa: E402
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


def run_federated(
    num_rounds: int = 10,
    num_clients: int = 3,
    enable_dp: bool = False,
    epsilon: float = 1.0,
    *,
    local_epochs: int = 1,
    host: str = DEFAULT_ADDRESS,
    clients_dir: Path = DEFAULT_CLIENTS_DIR,
    history_path: Path = DEFAULT_HISTORY,
    max_samples: Optional[int] = None,
) -> None:
    """Run one full federated session and block until it completes.

    Manages ``RUN`` status (running -> finished/error) so the FastAPI gateway can
    report progress. Raises on missing partitions or a failed server/clients.
    """
    missing = [i for i in range(1, num_clients + 1)
               if not (Path(clients_dir) / f"client_{i}.pt").exists()]
    if missing:
        raise FileNotFoundError(
            f"missing partitions client_{missing}.pt in {clients_dir} — run phase1_pipeline.py first")

    RUN.start(num_rounds)
    hostname, port = host.rsplit(":", 1)
    log.info("Phase 2 start | rounds=%d clients=%d dp=%s eps=%s epochs=%d",
             num_rounds, num_clients, enable_dp, epsilon, local_epochs)

    server = _Worker(
        lambda: run_server(num_rounds, num_clients, host=host,
                           local_epochs=local_epochs, history_path=history_path),
        name="flower-server",
    )
    server.start()

    if not _wait_port(hostname, int(port)):
        RUN.finish("error", "server failed to bind")
        raise RuntimeError(f"Flower server did not come up on {host}")

    def make_worker(cid: int) -> _Worker:
        def _run():
            client = make_client(
                str(cid), clients_dir,
                local_epochs=local_epochs, enable_dp=enable_dp, epsilon=epsilon,
                max_samples=max_samples,
            )
            fl.client.start_client(server_address=host, client=client.to_client())
        return _Worker(_run, name=f"flower-client-{cid}")

    clients: List[_Worker] = [make_worker(i) for i in range(1, num_clients + 1)]
    for c in clients:
        c.start()
    for c in clients:
        c.join()
    server.join(timeout=60)

    errs = [w.exc for w in (*clients, server) if w.exc]
    if errs:
        RUN.finish("error", "; ".join(str(e) for e in errs))
        raise RuntimeError(f"federated run failed: {errs[0]}") from errs[0]

    RUN.finish("finished")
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
    return p.parse_args()


def main() -> None:
    try:  # Windows consoles default to cp1252; make prints UTF-8 safe.
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    a = _parse_args()
    run_federated(
        num_rounds=a.rounds, num_clients=a.clients, enable_dp=a.enable_dp,
        epsilon=a.epsilon, local_epochs=a.local_epochs, host=a.host,
        max_samples=a.limit,
    )


if __name__ == "__main__":
    main()
