"""End-to-end checks on synthetic data (no dataset needed).

    python -m pytest backend/tests
"""
import json
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
import torch
import uvicorn
from sklearn.preprocessing import StandardScaler

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from backend import main  # noqa: E402
from backend.federated.client import load_partition  # noqa: E402
from backend.federated.privacy import PrivateTrainer  # noqa: E402
from backend.federated.server import _round4, worst_epsilon  # noqa: E402
from backend.federated.state import RUN, RunState  # noqa: E402
from backend.ml.explain import explain_flagged, load_model, shap_values  # noqa: E402
from backend.ml.model import CentralizedNIDS  # noqa: E402
from backend.ml.train import evaluate, train_model  # noqa: E402
from backend.run_phase2 import run_federated  # noqa: E402
from phase1_pipeline import Config, make_splits  # noqa: E402


def make_data(n, seed=0):
    X = torch.randn(n, 10, generator=torch.Generator().manual_seed(seed))
    return X, (X[:, 0] + X[:, 1] > 0).float().unsqueeze(1)


@pytest.fixture
def workspace(tmp_path):
    """Three client partitions and a test split, laid out like data/processed."""
    clients = tmp_path / "clients"
    clients.mkdir()
    for name, seed in (("clients/client_1", 1), ("clients/client_2", 2),
                       ("clients/client_3", 3), ("test", 9)):
        X, y = make_data(3000, seed)
        torch.save({"X": X, "y_binary": y, "y_multi": y.squeeze(1).long()}, tmp_path / f"{name}.pt")
    return dict(clients_dir=clients, test_path=tmp_path / "test.pt",
                history_path=tmp_path / "history.json", model_path=tmp_path / "global.pth")


# --- data ------------------------------------------------------------------- #
def test_no_test_row_occurs_in_training_data():
    rng = np.random.default_rng(0)
    frame = pd.DataFrame(np.repeat(rng.normal(size=(300, 4)).astype(np.float32), 3, axis=0))
    frame = pd.concat([frame, pd.DataFrame(rng.normal(size=(300, 4)).astype(np.float32))], ignore_index=True)
    labels = np.arange(len(frame)) % 2
    splits, _, _ = make_splits(frame, labels, labels, Config(data_csv=None))
    rows = {k: {r.tobytes() for r in v[0]} for k, v in splits.items()}
    assert 0 < len(rows["test"]) and not rows["test"] & (rows["train"] | rows["val"])


# --- privacy ---------------------------------------------------------------- #
def test_private_training_learns_within_budget():
    torch.manual_seed(0)
    X, y = make_data(20000)
    model = CentralizedNIDS(10)
    trainer = PrivateTrainer(X, y, epsilon=2.0, total_epochs=6, batch_size=512)
    spent = [trainer.train(model, epochs=2, lr=5e-3) for _ in range(3)]
    assert spent == sorted(spent) and spent[0] < spent[-1]
    assert 1.6 < spent[-1] <= 2.0, spent
    assert all(torch.isfinite(p).all() for p in model.parameters())
    assert evaluate(model, *make_data(2000, 5))["accuracy"] > 0.85


def test_noise_is_calibrated_for_what_opacus_accounts():
    # 93 batches: Opacus computes int(1 / (1/93)) = 92 and accounts at rate 1/92.
    X, y = make_data(93 * 4)
    trainer = PrivateTrainer(X, y, epsilon=0.5, total_epochs=2, batch_size=4)
    for _ in range(2):
        spent = trainer.train(CentralizedNIDS(10), epochs=1, lr=1e-3)
    assert len(trainer.loader) == 93 and trainer.plan == (1 / 92, 184)
    assert trainer.engine.accountant.history == [(trainer.noise_multiplier, *trainer.plan)]
    assert spent <= 0.5


def test_smaller_epsilon_means_more_noise():
    X, y = make_data(5000)
    noise = [PrivateTrainer(X, y, epsilon=e, total_epochs=2).noise_multiplier for e in (0.5, 5.0)]
    assert noise[0] > noise[1]


def test_run_epsilon_is_the_least_protected_client():
    assert worst_epsilon([(10, {"epsilon": 0.4}), (90, {"epsilon": 0.9})]) == {"epsilon": 0.9}
    assert worst_epsilon([(10, {})]) == {}


# --- federated run ---------------------------------------------------------- #
@pytest.mark.parametrize("dp,port", [(False, 8091), (True, 8092)])
def test_run_scores_and_saves_the_combined_model(workspace, dp, port):
    assert RUN.start(2, 5.0 if dp else None)
    run_federated(2, 3, dp, 5.0, host=f"127.0.0.1:{port}", **workspace)
    snap = RUN.snapshot()
    assert snap["status"] == "finished" and [r["round"] for r in snap["rounds"]] == [1, 2]
    last = snap["rounds"][-1]
    assert last["active_clients"] == 3 and last["loss"] is not None
    assert (last["epsilon_spent"] is not None) == dp
    # The saved file is the model that was scored.
    X, y = load_partition(workspace["test_path"])
    again = evaluate(load_model(workspace["model_path"]), X, y)
    assert last["accuracy"] == round(again["accuracy"], 4)
    assert json.loads(workspace["history_path"].read_text()) == snap["rounds"]


def test_failed_run_ends_in_error_and_frees_the_slot(workspace):
    assert RUN.start(1)
    with pytest.raises(FileNotFoundError):
        run_federated(1, 4, **workspace)
    assert RUN.snapshot()["status"] == "error" and "phase1_pipeline" in RUN.snapshot()["error"]
    assert RUN.start(1)
    (workspace["clients_dir"] / "client_2.pt").write_bytes(b"corrupt")
    with pytest.raises(Exception):  # must fail, not hang waiting for client 2
        run_federated(1, 3, **workspace)
    assert RUN.snapshot()["status"] == "error"


def test_only_one_run_at_a_time():
    state, wins = RunState(), []
    threads = [threading.Thread(target=lambda: wins.append(state.start(1))) for _ in range(20)]
    [t.start() for t in threads], [t.join() for t in threads]
    assert wins.count(True) == 1


def test_non_finite_metrics_never_reach_json():
    assert _round4(float("nan")) is None and _round4(float("inf")) is None and _round4(0.12345) == 0.1235


# --- explanations ----------------------------------------------------------- #
def test_shap_explains_flagged_flows():
    torch.manual_seed(0)
    X, y = make_data(3000)
    model, _ = train_model(CentralizedNIDS(10), X, y, X, y, epochs=15, batch_size=256, log=lambda *_: None)
    model.eval()
    values, base = shap_values(model, X[:50].numpy(), X[50:55].numpy())
    logits = model(X[50:55]).detach().squeeze(1).numpy()
    np.testing.assert_allclose(base + values.sum(1), logits, atol=1e-2)

    features = ["Destination Port"] + [f"f{i}" for i in range(1, 10)]
    scaler = StandardScaler().fit(np.random.default_rng(0).normal(80, 5, (100, 10)))
    flows = explain_flagged(model, X, y.squeeze(1).long(), scaler, features, {0: "BENIGN", 1: "DDoS"})
    attack = next(f for f in flows if f["label"] == "DDoS")
    assert attack["confidence"] >= 0.5 and not attack["false_alarm"]
    # Only the first two features carry signal, so they must rank first.
    assert {a["feature"] for a in attack["attributions"][:2]} == {"Destination Port", "f1"}


# --- gateway ---------------------------------------------------------------- #
@pytest.fixture
def gateway(monkeypatch, tmp_path):
    monkeypatch.setattr(main, "DEFAULT_MODEL", tmp_path / "none.pth")
    monkeypatch.setattr(main, "available_clients", lambda: 3)
    monkeypatch.setattr(main, "RUN", RunState())
    monkeypatch.setattr(main, "run_federated", lambda **kw: None)  # slot stays claimed
    server = uvicorn.Server(uvicorn.Config(main.app, port=8093, log_level="error"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    while not server.started:
        time.sleep(0.05)
    yield "http://127.0.0.1:8093"
    server.should_exit = True
    thread.join(10)


def call(url, body=None, method=None, headers=None):
    req = urllib.request.Request(url, method=method, headers={"Content-Type": "application/json", **(headers or {})},
                                 data=json.dumps(body).encode() if body is not None else None)
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return r.status, r.headers, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.headers, e.read()


def test_gateway(gateway, monkeypatch, tmp_path):
    from websockets.sync.client import connect

    start = f"{gateway}/api/federated/start"
    preflight = {"Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type"}
    code, headers, _ = call(start, method="OPTIONS", headers={"Origin": "http://localhost:3000", **preflight})
    assert code == 200 and headers["access-control-allow-origin"] == "http://localhost:3000"
    code, headers, _ = call(start, method="OPTIONS", headers={"Origin": "http://evil.example", **preflight})
    assert "access-control-allow-origin" not in headers

    code, _, body = call(start, {"num_clients": 5})
    assert code == 400 and "Only 3" in json.loads(body)["error"]
    saved = json.loads(call(f"{gateway}/api/results")[2])
    assert {"recall", "precision", "history"} <= saved[1].keys()
    monkeypatch.setattr(main, "EXPERIMENTS", tmp_path / "none.json")
    assert json.loads(call(f"{gateway}/api/results")[2]) == []
    code, _, body = call(f"{gateway}/api/explain")
    assert code == 404 and "error" in json.loads(body)

    with connect(gateway.replace("http", "ws") + "/ws/federated") as ws:
        assert json.loads(ws.recv(timeout=5))["status"] == "idle"
        assert call(start, {"enable_dp": True, "epsilon": 2, "num_rounds": 4})[0] == 200
        state = json.loads(ws.recv(timeout=5))
        assert (state["status"], state["total_rounds"], state["epsilon"]) == ("running", 4, 2.0)
        assert state["available_clients"] == 3 and state["rounds"] == []
        assert state["baseline"].keys() == {"accuracy", "precision", "recall", "f1"}
    assert call(start, {})[0] == 409
