"""SHAP explanations for traffic the global model flags as an attack."""
from __future__ import annotations

from typing import Any, Dict, List

import numpy as np
import torch
from sklearn.preprocessing import StandardScaler

from backend.ml.model import CentralizedNIDS

SEED = 42


def load_model(path) -> CentralizedNIDS:
    """Rebuild the model from saved weights (input width comes from the first layer)."""
    state = torch.load(path, map_location="cpu", weights_only=True)
    model = CentralizedNIDS(state["net.0.weight"].shape[1])
    model.load_state_dict(state)
    return model.eval()


def shap_values(model: torch.nn.Module, background: np.ndarray, rows: np.ndarray):
    """(values, base): base + values.sum(1) equals the model's logit for each row."""
    import shap  # slow import, only needed here

    @torch.no_grad()
    def logit(x: np.ndarray) -> np.ndarray:
        return model(torch.as_tensor(x, dtype=torch.float32)).squeeze(1).numpy()

    masker = shap.maskers.Independent(background, max_samples=len(background))
    out = shap.explainers.Permutation(logit, masker, seed=SEED)(rows, silent=True)
    return out.values, out.base_values


def explain_flagged(model: torch.nn.Module, X: torch.Tensor, y_multi: torch.Tensor,
                    scaler: StandardScaler, features: List[str], classes: Dict[int, str],
                    *, top: int = 8, n_background: int = 100) -> List[Dict[str, Any]]:
    """Explain one flagged flow per true traffic type, false alarms (BENIGN) included.

    SHAP values are in log-odds: positive pushes toward "attack".
    """
    with torch.no_grad():
        prob = torch.cat([torch.sigmoid(model(b)) for b in X.split(8192)]).squeeze(1).numpy()
    truth = y_multi.numpy()
    flagged = prob >= 0.5
    rng = np.random.default_rng(SEED)
    picks = [int(rng.choice(np.flatnonzero(flagged & (truth == c))))
             for c in np.unique(truth[flagged])]
    if not picks:
        return []

    background = X[rng.choice(len(X), min(n_background, len(X)), replace=False)].numpy()
    rows = X[picks].numpy()
    values, _ = shap_values(model, background, rows)
    raw = scaler.inverse_transform(rows)

    flows = []
    for row, sv, orig in zip(picks, values, raw):
        order = np.argsort(-np.abs(sv))[:top]
        label = classes[int(truth[row])]
        flows.append({
            "id": f"flow-{row}",
            "dst_port": int(round(orig[features.index("Destination Port")])),
            "label": label,
            "false_alarm": label.upper() == "BENIGN",
            "confidence": round(float(prob[row]), 4),
            "attributions": [{"feature": features[i], "value": round(float(orig[i]), 2),
                              "shap": round(float(sv[i]), 4)} for i in order],
        })
    return flows
