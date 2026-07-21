"""Training utilities for FedDefender.

A BCE training loop with early stopping + a binary-metrics evaluator, kept
data-agnostic (plain tensors in, dict out) so both phase1_pipeline.py and the
Phase 2 federated clients reuse the exact same loop.

Self-check:  python -m backend.ml.train
"""
import copy

import torch
import torch.nn as nn
from sklearn.metrics import (
    accuracy_score,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)
from torch.utils.data import DataLoader, TensorDataset


def _loader(X, y, bs, shuffle, drop_last=False):
    return DataLoader(TensorDataset(X, y), batch_size=bs, shuffle=shuffle, drop_last=drop_last)


@torch.no_grad()
def _mean_loss(model, X, y, loss_fn, device, bs):
    model.eval()
    total, n = 0.0, 0
    for xb, yb in _loader(X, y, bs, False):
        total += loss_fn(model(xb.to(device)), yb.to(device)).item() * len(xb)
        n += len(xb)
    return total / max(n, 1)


def train_model(model, X_train, y_train, X_val, y_val, *, epochs=15, lr=1e-3,
                batch_size=2048, patience=3, pos_weight=None, device="cpu", log=print):
    """Train with Adam + BCEWithLogitsLoss, early-stopping on val loss.

    X_* are float32 tensors; y_* are float32 tensors shaped (N, 1). Returns
    (model restored to best epoch, best_epoch).
    """
    model.to(device)
    loss_fn = nn.BCEWithLogitsLoss(pos_weight=pos_weight)
    opt = torch.optim.Adam(model.parameters(), lr=lr)
    # drop_last: a size-1 final batch would crash BatchNorm1d during training.
    dl = _loader(X_train, y_train, batch_size, shuffle=True, drop_last=True)

    best, best_state, wait, best_epoch = float("inf"), None, 0, 0
    for ep in range(1, epochs + 1):
        model.train()
        run = 0.0
        for xb, yb in dl:
            opt.zero_grad()
            loss = loss_fn(model(xb.to(device)), yb.to(device))
            loss.backward()
            opt.step()
            run += loss.item() * len(xb)
        vloss = _mean_loss(model, X_val, y_val, loss_fn, device, batch_size)
        log(f"epoch {ep:2d}/{epochs}  train_loss={run / len(dl.dataset):.4f}  val_loss={vloss:.4f}")

        if vloss < best - 1e-4:
            best, best_state, wait, best_epoch = vloss, copy.deepcopy(model.state_dict()), 0, ep
        else:
            wait += 1
            if wait >= patience:
                log(f"early stopping at epoch {ep} (best epoch {best_epoch})")
                break

    if best_state is not None:
        model.load_state_dict(best_state)
    return model, best_epoch


@torch.no_grad()
def evaluate(model, X_test, y_test, *, device="cpu", batch_size=2048):
    """Binary metrics on the test set (threshold 0.5). Returns a dict."""
    model.to(device).eval()
    probs = []
    for (xb,) in DataLoader(TensorDataset(X_test), batch_size=batch_size):
        probs.append(torch.sigmoid(model(xb.to(device))).cpu())
    prob = torch.cat(probs).squeeze(1).numpy()
    pred = (prob >= 0.5).astype(int)
    y = y_test.squeeze(1).numpy().astype(int)

    try:
        auc = float(roc_auc_score(y, prob))
    except ValueError:  # only one class present
        auc = None
    return {
        "accuracy": float(accuracy_score(y, pred)),
        "precision": float(precision_score(y, pred, zero_division=0)),
        "recall": float(recall_score(y, pred, zero_division=0)),
        "f1": float(f1_score(y, pred, zero_division=0)),
        "roc_auc": auc,
        "confusion_matrix": confusion_matrix(y, pred).tolist(),
    }


if __name__ == "__main__":
    # Self-check: separable synthetic data -> loop + early stopping + metrics must run.
    from backend.ml.model import CentralizedNIDS

    g = torch.Generator().manual_seed(0)
    X = torch.randn(4000, 10, generator=g)
    y = (X[:, 0] + X[:, 1] > 0).float().unsqueeze(1)
    m = CentralizedNIDS(10)
    m, be = train_model(m, X[:3000], y[:3000], X[3000:3500], y[3000:3500],
                        epochs=15, batch_size=256)
    met = evaluate(m, X[3500:], y[3500:])
    print("self-check:", {k: round(met[k], 4) for k in ("accuracy", "f1", "roc_auc")})
    assert met["accuracy"] > 0.9, met
    print("train.py self-check OK")
