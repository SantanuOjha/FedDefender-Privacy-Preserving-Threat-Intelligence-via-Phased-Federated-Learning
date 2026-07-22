"""Flower server + custom FedAvg strategy for FedDefender.

``FedDefenderStrategy`` extends FedAvg to, each round:
  * aggregate the clients' post-training local-test metrics (weighted by
    num_examples) into a single "global" figure,
  * log Round Loss / Global Accuracy / Global F1,
  * append the round to ``logs/federated_history.json``,
  * push a live event to ``RUN`` for the WebSocket gateway.

``run_server`` boots a gRPC aggregator on ``host`` for ``num_rounds`` rounds.
"""
from __future__ import annotations

import json
import logging
import time
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import flwr as fl
from flwr.common import Metrics
from flwr.server.strategy import FedAvg

from backend.federated.state import RUN

log = logging.getLogger("fed.server")

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_HISTORY = ROOT / "logs" / "federated_history.json"
DEFAULT_ADDRESS = "127.0.0.1:8080"


def weighted_average(metrics: List[Tuple[int, Metrics]]) -> Metrics:
    """Weight each client's metrics by its num_examples (matches FedAvg's param weighting)."""
    if not metrics:
        return {}
    total = sum(n for n, _ in metrics) or 1
    keys = metrics[0][1].keys()
    return {k: sum(n * float(m[k]) for n, m in metrics) / total for k in keys}


class FedDefenderStrategy(FedAvg):
    """FedAvg + per-round metric logging, history export, and live event push."""

    def __init__(self, *args, history_path: Path = DEFAULT_HISTORY, **kwargs) -> None:
        super().__init__(*args, **kwargs)
        self.history_path = Path(history_path)
        self.history: List[Dict] = []
        self.history_path.parent.mkdir(parents=True, exist_ok=True)

    def aggregate_fit(self, server_round, results, failures):
        """Aggregate weights (FedAvg) + build/log/export this round's global metrics."""
        params, agg = super().aggregate_fit(server_round, results, failures)

        event = {
            "round": server_round,
            "loss": _round4(agg.get("loss")),
            "accuracy": _round4(agg.get("accuracy")),
            "precision": _round4(agg.get("precision")),
            "recall": _round4(agg.get("recall")),
            "f1_score": _round4(agg.get("f1")),
            "active_clients": len(results),
            "timestamp": time.time(),
        }
        log.info(
            "round %d | loss=%s acc=%s f1=%s | clients=%d%s",
            server_round, event["loss"], event["accuracy"], event["f1_score"],
            event["active_clients"], "  [%d failed]" % len(failures) if failures else "",
        )
        self.history.append(event)
        self._export()
        RUN.push_round(event)
        return params, agg

    def aggregate_evaluate(self, server_round, results, failures):
        """Distributed-evaluation cross-check (independent of the fit-side numbers)."""
        loss, agg = super().aggregate_evaluate(server_round, results, failures)
        if loss is not None:
            log.info("round %d | distributed-eval loss=%.4f acc=%s",
                     server_round, loss, _round4(agg.get("accuracy")))
        return loss, agg

    def _export(self) -> None:
        try:
            self.history_path.write_text(json.dumps(self.history, indent=2))
        except OSError as e:  # never let a disk hiccup kill the training run
            log.warning("could not write %s: %s", self.history_path, e)


def _round4(v: Optional[float]) -> Optional[float]:
    return round(float(v), 4) if v is not None else None


def build_strategy(num_clients: int, *, local_epochs: int = 1,
                   history_path: Path = DEFAULT_HISTORY) -> FedDefenderStrategy:
    """FedAvg wanting all ``num_clients`` present, using our weighted metric aggregation."""
    def fit_config(server_round: int) -> Dict:
        return {"local_epochs": local_epochs, "server_round": server_round}

    return FedDefenderStrategy(
        fraction_fit=1.0,
        fraction_evaluate=1.0,
        min_fit_clients=num_clients,
        min_evaluate_clients=num_clients,
        min_available_clients=num_clients,
        on_fit_config_fn=fit_config,
        on_evaluate_config_fn=fit_config,
        fit_metrics_aggregation_fn=weighted_average,
        evaluate_metrics_aggregation_fn=weighted_average,
        history_path=history_path,
    )


def _disable_signal_handlers() -> None:
    """Neutralize Flower's graceful-shutdown signal registration.

    ``start_server`` calls ``signal.signal`` for SIGINT/SIGTERM, which raises
    'signal only works in main thread' when the server runs in a worker thread.
    We own the server thread and join it ourselves, so we don't need it.
    ponytail: monkeypatches the deprecated compat API; upgrade path is to run the
    server as its own subprocess (own main thread) if this API is ever removed.
    """
    import importlib

    try:
        mod = importlib.import_module(fl.server.start_server.__module__)
        if hasattr(mod, "register_signal_handlers"):
            mod.register_signal_handlers = lambda *a, **k: None
    except Exception as e:  # never block a run over this
        log.warning("could not disable signal handlers: %s", e)


def run_server(num_rounds: int = 10, num_clients: int = 3, *,
               host: str = DEFAULT_ADDRESS, local_epochs: int = 1,
               history_path: Path = DEFAULT_HISTORY) -> None:
    """Start the blocking Flower aggregator (call inside a thread for non-blocking use)."""
    _disable_signal_handlers()
    strategy = build_strategy(num_clients, local_epochs=local_epochs, history_path=history_path)
    log.info("server up on %s | rounds=%d clients=%d", host, num_rounds, num_clients)
    fl.server.start_server(
        server_address=host,
        config=fl.server.ServerConfig(num_rounds=num_rounds),
        strategy=strategy,
    )
    log.info("server finished %d rounds", num_rounds)


if __name__ == "__main__":
    # Self-check: weighted_average must weight by num_examples, not by client count.
    m = [(90, {"accuracy": 1.0}), (10, {"accuracy": 0.0})]
    assert abs(weighted_average(m)["accuracy"] - 0.9) < 1e-9, weighted_average(m)
    assert weighted_average([]) == {}
    print("server.py self-check OK  (weighted acc =", weighted_average(m)["accuracy"], ")")
