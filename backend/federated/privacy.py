"""Record-level Differential Privacy for federated clients (DP-SGD via Opacus).

Each training step clips every record's gradient and adds Gaussian noise, so the
weights a client sends reveal little about any single traffic record. The noise is
calibrated once so that epsilon covers *all* rounds and epochs of the run.
"""
from __future__ import annotations

from typing import Tuple

import torch
import torch.nn as nn
from opacus import PrivacyEngine
from opacus.accountants.utils import get_noise_multiplier
from opacus.data_loader import DPDataLoader
from torch.utils.data import DataLoader, TensorDataset

DELTA = 1e-6  # must stay below 1/N; the largest client trains on ~800k records


class _Rows(TensorDataset):
    """TensorDataset that fetches a whole batch in one index (per-row fetching is slow)."""

    def __getitems__(self, idx) -> Tuple[torch.Tensor, ...]:
        return tuple(t[torch.as_tensor(idx, dtype=torch.long)] for t in self.tensors)


class PrivateTrainer:
    """DP-SGD on one client's records, with one privacy budget across all rounds."""

    def __init__(self, X: torch.Tensor, y: torch.Tensor, *, epsilon: float, total_epochs: int,
                 batch_size: int = 2048, delta: float = DELTA, clip_norm: float = 1.0) -> None:
        self.delta = delta
        self.clip_norm = clip_norm
        self.loader = DataLoader(_Rows(X, y), batch_size=batch_size, collate_fn=lambda rows: rows)
        self.engine = PrivacyEngine(accountant="rdp")
        # Calibrate for the batch count Opacus will really use. Its rounding can drop a
        # batch, which raises the sampling rate it accounts for and would bust the budget.
        batches = len(DPDataLoader.from_data_loader(self.loader))
        self.plan = (1 / batches, total_epochs * batches)  # (sampling rate, steps)
        self.noise_multiplier = get_noise_multiplier(
            target_epsilon=epsilon, target_delta=delta, sample_rate=self.plan[0],
            steps=self.plan[1], accountant="rdp")

    def train(self, model: nn.Module, *, epochs: int, lr: float, device: str = "cpu") -> float:
        """Train ``model`` in place; return the epsilon spent since the run began.

        The loss is unweighted: a class weight would be an un-noised statistic of
        private data.
        """
        private, opt, loader = self.engine.make_private(
            module=model.train(), optimizer=torch.optim.Adam(model.parameters(), lr=lr),
            data_loader=self.loader, noise_multiplier=self.noise_multiplier,
            max_grad_norm=self.clip_norm)
        loss_fn = nn.BCEWithLogitsLoss()
        for _ in range(epochs):
            for xb, yb in loader:
                opt.zero_grad()
                loss_fn(private(xb.to(device)), yb.to(device)).backward()
                opt.step()
        private.to_standard_module()  # drop Opacus hooks so the next round can re-wrap
        return float(self.engine.get_epsilon(self.delta))
