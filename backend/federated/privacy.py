"""Differential Privacy for FedDefender federated updates (DP-FedAvg).

A lightweight client-side Gaussian mechanism (McMahan et al. 2018,
"Learning Differentially Private Recurrent Language Models"): each client clips
its *weight update* (local - global) to an L2 ceiling ``S`` and adds calibrated
Gaussian noise before sending it back. Clipping bounds one client's sensitivity;
the noise masks its individual contribution.

Operates on Flower's on-the-wire format (a list of numpy NDArrays), so it drops
straight into ``FedDefenderClient.fit`` right before the return.

Self-check:  python -m backend.federated.privacy
"""
from __future__ import annotations

import math
from typing import List, Optional

import numpy as np

NDArrays = List[np.ndarray]


def gaussian_sigma(clip_norm: float, epsilon: float, delta: float) -> float:
    """Noise std for the (epsilon, delta) Gaussian mechanism at sensitivity=clip_norm.

    sigma = S * sqrt(2 ln(1.25/delta)) / epsilon. Smaller epsilon -> more noise.
    """
    if epsilon <= 0:
        raise ValueError(f"epsilon must be > 0, got {epsilon}")
    if not 0 < delta < 1:
        raise ValueError(f"delta must be in (0, 1), got {delta}")
    return clip_norm * math.sqrt(2.0 * math.log(1.25 / delta)) / epsilon


def global_l2_norm(update: NDArrays) -> float:
    """L2 norm of the whole update treated as one flat vector."""
    return math.sqrt(sum(float(np.sum(np.square(a))) for a in update))


def clip_update(update: NDArrays, clip_norm: float) -> NDArrays:
    """Scale the update so its global L2 norm is at most clip_norm (no-op if under)."""
    scale = min(1.0, clip_norm / (global_l2_norm(update) + 1e-12))
    return [a * scale for a in update]


def privatize(
    global_weights: NDArrays,
    local_weights: NDArrays,
    *,
    clip_norm: float = 1.0,
    epsilon: float = 1.0,
    delta: float = 1e-5,
    enabled: bool = True,
    rng: Optional[np.random.Generator] = None,
) -> NDArrays:
    """Return DP-protected weights to send to the server.

    When ``enabled`` is False this is the identity (returns ``local_weights``) so
    the same call site works with DP on or off. When enabled: clip the update
    (local - global) to ``clip_norm``, add N(0, sigma^2) noise, re-anchor to the
    global weights. Only float arrays are perturbed; integer buffers (e.g.
    BatchNorm ``num_batches_tracked``) pass through untouched.
    """
    if not enabled:
        return local_weights

    rng = rng or np.random.default_rng()
    sigma = gaussian_sigma(clip_norm, epsilon, delta)

    update = [lw - gw for gw, lw in zip(global_weights, local_weights)]
    update = clip_update(update, clip_norm)

    out: NDArrays = []
    for gw, up in zip(global_weights, update):
        if np.issubdtype(gw.dtype, np.floating):
            noise = rng.normal(0.0, sigma, size=up.shape).astype(up.dtype)
            out.append((gw + up + noise).astype(gw.dtype))
        else:  # counters / integer buffers: DP noise is meaningless -> keep as-is
            out.append(gw + up.astype(gw.dtype))
    return out


if __name__ == "__main__":
    # Self-check: identity when off; clip actually bounds; noise actually perturbs.
    rng = np.random.default_rng(0)
    gw = [rng.normal(size=(4, 3)).astype(np.float32), rng.normal(size=(4,)).astype(np.float32)]
    lw = [g + rng.normal(scale=5.0, size=g.shape).astype(np.float32) for g in gw]

    off = privatize(gw, lw, enabled=False)
    assert all(np.array_equal(a, b) for a, b in zip(off, lw)), "disabled must be identity"

    # Clipping alone (verify the norm ceiling holds before noise is added).
    raw_update = [l - g for g, l in zip(gw, lw)]
    clipped = clip_update(raw_update, clip_norm=1.0)
    assert global_l2_norm(clipped) <= 1.0 + 1e-5, global_l2_norm(clipped)

    # sigma monotonicity: stronger privacy (smaller epsilon) => more noise.
    assert gaussian_sigma(1.0, 0.5, 1e-5) > gaussian_sigma(1.0, 5.0, 1e-5)

    on = privatize(gw, lw, clip_norm=1.0, epsilon=1.0, delta=1e-5,
                   rng=np.random.default_rng(1))
    assert not any(np.array_equal(a, b) for a, b in zip(on, lw)), "DP must change weights"
    print("privacy.py self-check OK  (sigma@eps=1:",
          round(gaussian_sigma(1.0, 1.0, 1e-5), 4), ")")
