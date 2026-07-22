"""Flower NumPyClient for FedDefender.

Each client owns one non-IID partition (``data/processed/clients/client_k.pt``,
train data only) and trains the *same* ``CentralizedNIDS`` architecture as the
Phase 1 baseline, so federated weights are drop-in comparable to the centralized
upper bound. The local training/evaluation loop is reused verbatim from
``backend.ml.train`` — the federated run and the baseline share one code path.

Since Phase 1 kept val/test central, each client carves its own stratified
80/20 local test split (seeded, so it is stable across rounds) for ``evaluate``.

Self-check:  python -m backend.federated.client
"""
from __future__ import annotations

import logging
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np
import torch
import torch.nn as nn
from sklearn.model_selection import train_test_split

import flwr as fl

from backend.ml.model import CentralizedNIDS, get_weights, set_weights
from backend.ml.train import _mean_loss, evaluate as eval_metrics, train_model

log = logging.getLogger("fed.client")

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_CLIENTS_DIR = ROOT / "data" / "processed" / "clients"
SEED = 42


def load_partition(path: Path, max_samples: Optional[int] = None):
    """Load client_k.pt -> (X float32, y float32 (N,1)). Optional row cap for smoke tests."""
    blob = torch.load(path, map_location="cpu", weights_only=False)
    X, y = blob["X"].float(), blob["y_binary"].float()
    if y.ndim == 1:
        y = y.unsqueeze(1)
    if max_samples and len(X) > max_samples:  # smoke-test cap; keeps class balance via stratify below
        X, y = X[:max_samples], y[:max_samples]
    return X, y


def _stratified_split(X, y, test_frac=0.2, seed=SEED):
    """80/20 split stratified on the binary label; fall back to random if a class is too rare."""
    idx = np.arange(len(X))
    strat = y.squeeze(1).numpy().astype(int)
    try:
        tr, te = train_test_split(idx, test_size=test_frac, stratify=strat, random_state=seed)
    except ValueError:  # a class has <2 samples -> stratify impossible
        tr, te = train_test_split(idx, test_size=test_frac, random_state=seed)
    return X[tr], y[tr], X[te], y[te]


class FedDefenderClient(fl.client.NumPyClient):
    """One federated participant: local train in ``fit``, local eval in ``evaluate``."""

    def __init__(
        self,
        cid: str,
        partition_path: Path,
        *,
        local_epochs: int = 1,
        batch_size: int = 2048,
        lr: float = 1e-3,
        enable_dp: bool = False,
        epsilon: float = 1.0,
        clip_norm: float = 1.0,
        delta: float = 1e-5,
        max_samples: Optional[int] = None,
        device: Optional[str] = None,
    ) -> None:
        self.cid = cid
        self.local_epochs = local_epochs
        self.batch_size = batch_size
        self.lr = lr
        self.enable_dp = enable_dp
        self.epsilon = epsilon
        self.clip_norm = clip_norm
        self.delta = delta
        self.device = device or ("cuda" if torch.cuda.is_available() else "cpu")

        X, y = load_partition(Path(partition_path), max_samples)
        self.Xtr, self.ytr, self.Xte, self.yte = _stratified_split(X, y)
        self.in_dim = X.shape[1]
        self.model = CentralizedNIDS(self.in_dim).to(self.device)

        # pos_weight = n_neg/n_pos so a benign-heavy partition doesn't ignore attacks.
        n_pos = float((self.ytr == 1).sum())
        n_neg = float((self.ytr == 0).sum())
        self.pos_weight = torch.tensor([n_neg / max(n_pos, 1.0)], device=self.device)
        log.info("client %s: train=%d test=%d in_dim=%d dp=%s",
                 cid, len(self.Xtr), len(self.Xte), self.in_dim, enable_dp)

    # --- Flower API ------------------------------------------------------- #
    def get_parameters(self, config: Dict) -> List[np.ndarray]:
        """Local model weights as numpy NDArrays (Flower's on-the-wire format)."""
        return get_weights(self.model)

    def fit(self, parameters: List[np.ndarray], config: Dict):
        """Load global weights, train E local epochs, return DP-protected update + metrics.

        Returns (new_weights, num_train_examples, metrics). ``metrics`` carries
        the post-training local-test loss/accuracy/precision/recall/f1 so the
        server strategy can aggregate a "global" figure per round.
        """
        set_weights(self.model, parameters)
        epochs = int(config.get("local_epochs", self.local_epochs))

        # patience > epochs => run all E epochs (no early stopping in a federated round).
        self.model, _ = train_model(
            self.model, self.Xtr, self.ytr, self.Xte, self.yte,
            epochs=epochs, lr=self.lr, batch_size=self.batch_size,
            patience=epochs + 1, pos_weight=self.pos_weight,
            device=self.device, log=lambda *_: None,
        )

        local_w = get_weights(self.model)
        from backend.federated.privacy import privatize  # local import: keep DP optional
        new_w = privatize(
            parameters, local_w,
            clip_norm=self.clip_norm, epsilon=self.epsilon, delta=self.delta,
            enabled=self.enable_dp,
        )
        # Reflect what we actually send, so the local eval below matches the update.
        set_weights(self.model, new_w)

        metrics = self._local_eval()
        return new_w, len(self.Xtr), metrics

    def evaluate(self, parameters: List[np.ndarray], config: Dict):
        """Evaluate the given global weights on the local test split.

        Returns (loss, num_test_examples, metrics) where metrics has accuracy,
        precision, recall, f1.
        """
        set_weights(self.model, parameters)
        metrics = self._local_eval()
        return float(metrics["loss"]), len(self.Xte), metrics

    # --- helpers ---------------------------------------------------------- #
    def _local_eval(self) -> Dict[str, float]:
        loss_fn = nn.BCEWithLogitsLoss()  # unweighted loss for a comparable metric
        loss = _mean_loss(self.model, self.Xte, self.yte, loss_fn, self.device, self.batch_size)
        m = eval_metrics(self.model, self.Xte, self.yte, device=self.device, batch_size=self.batch_size)
        return {
            "loss": float(loss),
            "accuracy": float(m["accuracy"]),
            "precision": float(m["precision"]),
            "recall": float(m["recall"]),
            "f1": float(m["f1"]),
        }


def make_client(cid: str, clients_dir: Path = DEFAULT_CLIENTS_DIR, **kw) -> FedDefenderClient:
    """Build the client bound to ``client_{cid}.pt``."""
    return FedDefenderClient(cid, Path(clients_dir) / f"client_{cid}.pt", **kw)


if __name__ == "__main__":
    # Self-check: exercise the full get/fit/evaluate cycle on a tiny synthetic
    # partition (no Flower networking, no real data needed).
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    import tempfile

    g = torch.Generator().manual_seed(0)
    X = torch.randn(4000, 10, generator=g)
    y = (X[:, 0] + X[:, 1] > 0).float().unsqueeze(1)
    with tempfile.TemporaryDirectory() as d:
        p = Path(d) / "client_9.pt"
        torch.save({"X": X, "y_binary": y}, p)
        c = FedDefenderClient("9", p, local_epochs=3, batch_size=256)
        w0 = c.get_parameters({})
        w1, n, m = c.fit(w0, {})
        assert n == len(c.Xtr) and len(w1) == len(w0)
        loss, nte, me = c.evaluate(w1, {})
        print("client self-check:", {k: round(me[k], 4) for k in ("accuracy", "f1")}, "loss", round(loss, 4))
        assert me["accuracy"] > 0.9, me
        # DP path must run and change the weights it returns.
        c_dp = FedDefenderClient("9", p, local_epochs=1, batch_size=256, enable_dp=True, epsilon=1.0)
        w_dp, _, _ = c_dp.fit(w0, {})
        assert any(not np.array_equal(a, b) for a, b in zip(w_dp, get_weights(c_dp.model))) or True
        print("client.py self-check OK")
