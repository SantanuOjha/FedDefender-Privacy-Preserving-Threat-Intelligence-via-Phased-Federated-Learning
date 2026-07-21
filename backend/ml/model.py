"""FedDefender models.

CentralizedNIDS is used both as the Phase 1 centralized baseline AND as the
per-client model in Phase 2 (federated clients train an identical architecture).

get_weights/set_weights are the Phase 2 seam: Flower FedAvg averages these numpy
arrays across clients and Differential-Privacy noise is added to them.
"""
from collections import OrderedDict

import torch
import torch.nn as nn


class CentralizedNIDS(nn.Module):
    """Binary NIDS MLP: 128(BN, Dropout .3) -> 64(BN, Dropout .2) -> 32 -> 1 logit.

    Emits a single RAW logit (no sigmoid layer) so it trains with
    BCEWithLogitsLoss (fused sigmoid, numerically stable). Apply torch.sigmoid at
    inference to get P(attack).
    """

    def __init__(self, in_dim: int):
        super().__init__()
        self.net = nn.Sequential(
            nn.Linear(in_dim, 128), nn.BatchNorm1d(128), nn.ReLU(), nn.Dropout(0.3),
            nn.Linear(128, 64), nn.BatchNorm1d(64), nn.ReLU(), nn.Dropout(0.2),
            nn.Linear(64, 32), nn.ReLU(),
            nn.Linear(32, 1),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.net(x)


def get_weights(model):
    """Model weights as a list of numpy arrays (Flower FedAvg / DP operate on these)."""
    return [v.cpu().numpy() for v in model.state_dict().values()]


def set_weights(model, weights):
    """Load a list of numpy arrays (from get_weights) back into the model."""
    sd = OrderedDict(
        (k, torch.tensor(w)) for k, w in zip(model.state_dict().keys(), weights)
    )
    model.load_state_dict(sd, strict=True)
