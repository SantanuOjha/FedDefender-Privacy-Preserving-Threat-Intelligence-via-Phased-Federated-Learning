"""FedDefender control gateway (FastAPI).

REST to start/inspect a federated run, plus a WebSocket that streams each round's
metrics to the frontend. The heavy lifting runs in a background thread
(``backend.run_phase2.run_federated``); this layer only starts it and relays the
``RUN`` state the Flower strategy updates.

    uvicorn backend.main:app --reload
"""
from __future__ import annotations

import asyncio
import logging
import threading

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from backend.federated.state import RUN
from backend.run_phase2 import run_federated

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s",
                    datefmt="%H:%M:%S")
log = logging.getLogger("gateway")

app = FastAPI(title="FedDefender Control Gateway", version="2.0")


class StartRequest(BaseModel):
    num_rounds: int = Field(10, ge=1, le=100)
    num_clients: int = Field(3, ge=1, le=10)
    enable_dp: bool = False
    epsilon: float = Field(1.0, gt=0)
    local_epochs: int = Field(1, ge=1, le=20)
    max_samples: int | None = Field(None, description="cap rows/client for a fast smoke test")


@app.get("/")
def root():
    return {"service": "FedDefender", "phase": 2, "status": RUN.snapshot()["status"]}


@app.post("/api/federated/start")
def start(req: StartRequest):
    """Kick off a federated run in a background thread. 409 if one is already running."""
    if RUN.is_running():
        return JSONResponse(status_code=409, content={"error": "a run is already in progress",
                                                       "status": RUN.snapshot()})

    def _target():
        try:
            run_federated(
                num_rounds=req.num_rounds, num_clients=req.num_clients,
                enable_dp=req.enable_dp, epsilon=req.epsilon,
                local_epochs=req.local_epochs, max_samples=req.max_samples,
            )
        except Exception:  # run_federated already set RUN to error; just log
            log.exception("federated run failed")

    threading.Thread(target=_target, name="fed-run", daemon=True).start()
    log.info("started run: %s", req.model_dump())
    return {"message": "federated run started", "config": req.model_dump(),
            "status": RUN.snapshot()}


@app.get("/api/federated/status")
def status():
    """Current server round and run status."""
    return RUN.snapshot()


@app.websocket("/ws/federated")
async def ws_federated(ws: WebSocket):
    """Stream one JSON event per completed round; close when the run ends."""
    await ws.accept()
    sent = 0
    try:
        while True:
            for event in RUN.events_since(sent):
                await ws.send_json(event)
                sent += 1
            snap = RUN.snapshot()
            if snap["status"] in ("finished", "error") and sent >= RUN.event_count():
                await ws.send_json({"event": "run_complete", "status": snap["status"],
                                    "error": snap["error"]})
                break
            await asyncio.sleep(0.5)  # poll cadence; per-round latency is invisible to a UI
    except WebSocketDisconnect:
        log.info("websocket client disconnected")


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=8000)
