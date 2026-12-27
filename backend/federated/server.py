"""Flower server + custom FedAvg strategy for FedDefender.

After each round's averaging, ``FedDefenderStrategy`` scores the *combined* model on
the central test split (rows given to no client), saves it, appends the round to the
history file, and pushes a live event to ``RUN`` for the WebSocket gateway.
"""
from __future__ import annotations

import json
import logging
import math
import os
import time
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import flwr as fl
import torch
import torch.nn as nn
from flwr.common import Metrics, parameters_to_ndarrays
from flwr.server.strategy import FedAvg

from backend.federated.state import RUN
from backend.ml.model import CentralizedNIDS, set_weights
from backend.ml.train import _mean_loss, evaluate as eval_metrics

log = logging.getLogger("fed.server")

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_HISTORY = ROOT / "logs" / "federated_history.json"
DEFAULT_MODEL = ROOT / "models" / "global_model.pth"
DEFAULT_TEST = ROOT / "data" / "processed" / "test.pt"
DEFAULT_ADDRESS = "127.0.0.1:8080"
BATCH = 8192


def worst_epsilon(metrics: List[Tuple[int, Metrics]]) -> Metrics:
    """The run's privacy cost is that of its least-protected client."""
    spent = [float(m["epsilon"]) for _, m in metrics if "epsilon" in m]
    return {"epsilon": max(spent)} if spent else {}


class FedDefenderStrategy(FedAvg):
    """FedAvg + central scoring, model saving, history export, and live event push."""

    def __init__(self, *args, test_data: Tuple[torch.Tensor, torch.Tensor],
                 history_path: Path = DEFAULT_HISTORY, model_path: Path = DEFAULT_MODEL,
                 **kwargs) -> None:
        super().__init__(*args, **kwargs)
        self.X, self.y = test_data
        self.model = CentralizedNIDS(self.X.shape[1])
        self.history_path = Path(history_path)
        self.model_path = Path(model_path)
        self.history: List[Dict] = []
        self.active_clients = 0
        self.epsilon_spent: Optional[float] = None
        for p in (self.history_path, self.model_path):
            p.parent.mkdir(parents=True, exist_ok=True)

    def aggregate_fit(self, server_round, results, failures):
        """FedAvg; remember who took part and what privacy they have spent."""
        params, agg = super().aggregate_fit(server_round, results, failures)
        self.active_clients = len(results)
        self.epsilon_spent = agg.get("epsilon")
        if failures:
            log.warning("round %d: %d client(s) failed", server_round, len(failures))
        return params, agg

    def evaluate(self, server_round, parameters):
        """Flower calls this with the averaged weights, right after aggregate_fit."""
        if server_round == 0:  # untrained initial weights
            return None
        set_weights(self.model, parameters_to_ndarrays(parameters))
        loss = _mean_loss(self.model, self.X, self.y, nn.BCEWithLogitsLoss(), "cpu", BATCH)
        m = eval_metrics(self.model, self.X, self.y, batch_size=BATCH)
        event = {
            "round": server_round,
            "loss": _round4(loss),
            "accuracy": _round4(m["accuracy"]),
            "precision": _round4(m["precision"]),
            "recall": _round4(m["recall"]),
            "f1_score": _round4(m["f1"]),
            "epsilon_spent": _round4(self.epsilon_spent),
            "active_clients": self.active_clients,
            "timestamp": time.time(),
        }
        log.info("round %d | loss=%s acc=%s f1=%s eps=%s | clients=%d", server_round,
                 event["loss"], event["accuracy"], event["f1_score"],
                 event["epsilon_spent"], event["active_clients"])
        self.history.append(event)
        self._save()
        RUN.push_round(event)
        return loss, {}

    def _save(self) -> None:
        try:
            self.history_path.write_text(json.dumps(self.history, indent=2))
            tmp = self.model_path.with_suffix(".tmp")  # never expose a half-written model
            torch.save(self.model.state_dict(), tmp)
            os.replace(tmp, self.model_path)
        except OSError as e:  # never let a disk hiccup kill the training run
            log.warning("could not save round output: %s", e)


def _round4(v: Optional[float]) -> Optional[float]:
    """Round for display; None for missing or non-finite values (NaN is not valid JSON)."""
    return round(float(v), 4) if v is not None and math.isfinite(v) else None


def build_strategy(num_clients: int, **kwargs) -> FedDefenderStrategy:
    """FedAvg wanting all ``num_clients`` present. Scoring is central, so clients never evaluate."""
    return FedDefenderStrategy(
        fraction_fit=1.0,
        fraction_evaluate=0.0,
        min_fit_clients=num_clients,
        min_available_clients=num_clients,
        fit_metrics_aggregation_fn=worst_epsilon,
        **kwargs,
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


def run_server(num_rounds: int, num_clients: int, *, host: str = DEFAULT_ADDRESS,
               **strategy_kwargs) -> None:
    """Start the blocking Flower aggregator (call inside a thread for non-blocking use)."""
    _disable_signal_handlers()
    strategy = build_strategy(num_clients, **strategy_kwargs)
    log.info("server up on %s | rounds=%d clients=%d", host, num_rounds, num_clients)
    fl.server.start_server(
        server_address=host,
        config=fl.server.ServerConfig(num_rounds=num_rounds),
        strategy=strategy,
    )
    log.info("server finished %d rounds", num_rounds)
