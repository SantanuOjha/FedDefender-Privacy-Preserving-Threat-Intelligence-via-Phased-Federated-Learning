"""Flower NumPyClient for FedDefender.

Each client owns one non-IID partition (``data/processed/clients/client_k.pt``) and
trains the *same* ``CentralizedNIDS`` architecture as the Phase 1 baseline. Scoring
happens on the server, against the combined model (see ``server.py``).
"""
from __future__ import annotations

import logging
from pathlib import Path
from typing import Dict, List, Optional

import numpy as np
import torch
from sklearn.model_selection import train_test_split

import flwr as fl

from backend.ml.model import CentralizedNIDS, get_weights, set_weights
from backend.ml.train import train_model

log = logging.getLogger("fed.client")

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_CLIENTS_DIR = ROOT / "data" / "processed" / "clients"
SEED = 42


def load_partition(path: Path, max_samples: Optional[int] = None):
    """Load a saved split -> (X float32, y float32 (N,1)). Optional row cap for smoke tests."""
    blob = torch.load(path, map_location="cpu", weights_only=True)
    X, y = blob["X"].float(), blob["y_binary"].float()
    if y.ndim == 1:
        y = y.unsqueeze(1)
    return (X[:max_samples], y[:max_samples]) if max_samples else (X, y)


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
    """One federated participant: trains locally in ``fit`` and returns weights only."""

    def __init__(self, cid: str, partition_path: Path, *, num_rounds: int = 1,
                 local_epochs: int = 1, batch_size: int = 2048, lr: float = 1e-3,
                 enable_dp: bool = False, epsilon: float = 1.0,
                 max_samples: Optional[int] = None) -> None:
        self.local_epochs = local_epochs
        self.batch_size = batch_size
        self.lr = lr
        self.device = "cuda" if torch.cuda.is_available() else "cpu"

        X, y = load_partition(Path(partition_path), max_samples)
        # The 20% hold-out picks the best local epoch. Private runs train on the same
        # 80% so the two modes stay comparable.
        self.Xtr, self.ytr, self.Xval, self.yval = _stratified_split(X, y)
        self.model = CentralizedNIDS(X.shape[1]).to(self.device)

        # pos_weight = n_neg/n_pos so a benign-heavy partition doesn't ignore attacks.
        n_pos = float((self.ytr == 1).sum())
        n_neg = float((self.ytr == 0).sum())
        self.pos_weight = torch.tensor([n_neg / max(n_pos, 1.0)], device=self.device)

        self.private = None
        if enable_dp:
            from backend.federated.privacy import PrivateTrainer  # slow import, DP runs only
            self.private = PrivateTrainer(self.Xtr, self.ytr, epsilon=epsilon,
                                          total_epochs=num_rounds * local_epochs,
                                          batch_size=batch_size)
        log.info("client %s: train=%d in_dim=%d dp=%s", cid, len(self.Xtr), X.shape[1], enable_dp)

    def get_parameters(self, config: Dict) -> List[np.ndarray]:
        """Local model weights as numpy NDArrays (Flower's on-the-wire format)."""
        return get_weights(self.model)

    def fit(self, parameters: List[np.ndarray], config: Dict):
        """Load global weights, train locally, return (weights, num_examples, metrics)."""
        set_weights(self.model, parameters)
        if self.private:
            spent = self.private.train(self.model, epochs=self.local_epochs, lr=self.lr,
                                       device=self.device)
            return get_weights(self.model), len(self.Xtr), {"epsilon": spent}

        # patience > epochs => run all epochs (no early stopping in a federated round).
        train_model(self.model, self.Xtr, self.ytr, self.Xval, self.yval,
                    epochs=self.local_epochs, lr=self.lr, batch_size=self.batch_size,
                    patience=self.local_epochs + 1, pos_weight=self.pos_weight,
                    device=self.device, log=lambda *_: None)
        return get_weights(self.model), len(self.Xtr), {}


def make_client(cid: str, clients_dir: Path = DEFAULT_CLIENTS_DIR, **kw) -> FedDefenderClient:
    """Build the client bound to ``client_{cid}.pt``."""
    return FedDefenderClient(cid, Path(clients_dir) / f"client_{cid}.pt", **kw)
