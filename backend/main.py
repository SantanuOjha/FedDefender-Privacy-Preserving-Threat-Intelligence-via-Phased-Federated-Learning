"""FedDefender control gateway (FastAPI).

REST to start/inspect a federated run and explain flagged traffic, plus a WebSocket
that streams the run state to the dashboard. Training runs in a background thread
(``run_federated``); this layer only starts it and relays ``RUN``.

    uvicorn backend.main:app --port 8000          # from the repo root
    cd backend && uvicorn main:app --port 8000    # also works
"""
from __future__ import annotations

import asyncio
import json
import logging
import sys
import threading
from functools import lru_cache
from pathlib import Path
from typing import Any, Dict, List, Optional

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import joblib  # noqa: E402
import torch  # noqa: E402
from fastapi import FastAPI, WebSocket, WebSocketDisconnect  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402
from fastapi.responses import JSONResponse  # noqa: E402
from pydantic import BaseModel, Field  # noqa: E402

from backend.federated.server import DEFAULT_MODEL, DEFAULT_TEST  # noqa: E402
from backend.federated.state import RUN  # noqa: E402
from backend.ml.explain import explain_flagged, load_model  # noqa: E402
from backend.run_phase2 import available_clients, run_federated  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s",
                    datefmt="%H:%M:%S")
log = logging.getLogger("gateway")

PHASE1_SUMMARY = ROOT / "logs" / "phase1_summary.json"
EXPERIMENTS = ROOT / "logs" / "experiments.json"
PROCESSED = ROOT / "data" / "processed"

app = FastAPI(title="FedDefender Control Gateway", version="3.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


class StartRequest(BaseModel):
    num_rounds: int = Field(10, ge=1, le=100)
    num_clients: int = Field(3, ge=1, le=10)
    enable_dp: bool = False
    epsilon: float = Field(1.0, gt=0, le=100, description="privacy budget for the whole run")
    local_epochs: int = Field(1, ge=1, le=20)
    max_samples: Optional[int] = Field(None, ge=100, description="cap rows/client (smoke test)")


def _error(code: int, message: str) -> JSONResponse:
    return JSONResponse(status_code=code, content={"error": message})


def _state() -> Dict[str, Any]:
    """The run plus the fixed facts the dashboard draws around it."""
    baseline = None
    if PHASE1_SUMMARY.exists():
        metrics = json.loads(PHASE1_SUMMARY.read_text())["metrics"]
        baseline = {k: metrics[k] for k in ("accuracy", "precision", "recall", "f1")}
    return {**RUN.snapshot(), "available_clients": available_clients(), "baseline": baseline}


@app.get("/")
def root():
    return {"service": "FedDefender", "status": RUN.snapshot()["status"]}


@app.post("/api/federated/start")
def start(req: StartRequest):
    """Start a run in a background thread. 400 if data is missing, 409 if one is running."""
    ready = available_clients()
    if req.num_clients > ready:
        return _error(400, f"Only {ready} client partitions exist. Run phase1_pipeline.py "
                           f"--clients {req.num_clients} to create more.")
    if not RUN.start(req.num_rounds, req.epsilon if req.enable_dp else None):
        return _error(409, "A run is already in progress.")

    def _target():
        try:
            run_federated(**req.model_dump())
        except Exception:  # run_federated already set RUN to error; just log
            log.exception("federated run failed")

    threading.Thread(target=_target, name="fed-run", daemon=True).start()
    log.info("started run: %s", req.model_dump())
    return {"message": "Federated run started"}


@app.get("/api/federated/status")
def status():
    """Same payload the WebSocket streams."""
    return _state()


@app.get("/api/results")
def results():
    """Saved runs from run_experiments.py, so the dashboard has something to show before a run."""
    return json.loads(EXPERIMENTS.read_text())["results"] if EXPERIMENTS.exists() else []


@app.get("/api/explain")
def explain():
    """SHAP attributions for flows the latest global model flags in the test split."""
    if not (DEFAULT_MODEL.exists() and DEFAULT_TEST.exists()):
        return _error(404, "No trained global model yet. Launch a federated run first.")
    return _explanations(DEFAULT_MODEL.stat().st_mtime_ns)


@lru_cache(maxsize=1)
def _explanations(model_version: int) -> List[Dict[str, Any]]:
    """Cached until a new round rewrites the model file."""
    test = torch.load(DEFAULT_TEST, weights_only=True)
    summary = json.loads(PHASE1_SUMMARY.read_text())
    return explain_flagged(
        load_model(DEFAULT_MODEL), test["X"], test["y_multi"],
        joblib.load(PROCESSED / "scaler.pkl"),
        json.loads((PROCESSED / "feature_names.json").read_text()),
        {int(k): v for k, v in summary["class_mapping"].items()},
    )


@app.websocket("/ws/federated")
async def ws_federated(ws: WebSocket):
    """Send the full state on connect and again whenever it changes."""
    await ws.accept()
    closed = asyncio.create_task(ws.receive())  # clients never send, so this only ends on close
    last = None
    try:
        while not closed.done():
            state = _state()
            if state != last:
                await ws.send_json(state)
                last = state
            await asyncio.wait({closed}, timeout=0.5)
    except (WebSocketDisconnect, RuntimeError):  # socket went away mid-send
        pass
    finally:
        closed.cancel()


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=8000)
