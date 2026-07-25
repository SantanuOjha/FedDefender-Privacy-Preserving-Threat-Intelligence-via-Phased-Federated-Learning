/**
 * Typed client for the FedDefender control gateway (backend/main.py).
 *
 * Every shape here mirrors the FastAPI/Flower contract exactly — see
 * backend/federated/server.py (round events) and backend/main.py (REST + WS).
 * Override the host with NEXT_PUBLIC_API_BASE / NEXT_PUBLIC_WS_URL if the
 * gateway runs elsewhere; both default to the local uvicorn port.
 */

export const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE ?? "http://localhost:8000";

export const WS_URL =
  process.env.NEXT_PUBLIC_WS_URL ?? "ws://localhost:8000/ws/federated";

export type RunStatusValue = "idle" | "running" | "finished" | "error";

/** One completed round, as emitted by FedDefenderStrategy.aggregate_fit. */
export interface RoundEvent {
  round: number;
  loss: number | null;
  accuracy: number | null;
  precision: number | null;
  recall: number | null;
  f1_score: number | null;
  active_clients: number;
  timestamp: number;
}

/** Terminal WS frame sent once, right before the gateway closes the socket. */
export interface RunCompleteEvent {
  event: "run_complete";
  status: "finished" | "error";
  error: string | null;
}

export type FederatedMessage = RoundEvent | RunCompleteEvent;

/** Discriminator: round events have no `event` key; the terminal frame does. */
export function isRunComplete(msg: FederatedMessage): msg is RunCompleteEvent {
  return "event" in msg && msg.event === "run_complete";
}

/** GET /api/federated/status */
export interface RunStatus {
  status: RunStatusValue;
  current_round: number;
  total_rounds: number;
  error: string | null;
  latest: RoundEvent | null;
}

/** POST /api/federated/start body (StartRequest in backend/main.py). */
export interface StartConfig {
  num_rounds: number;
  num_clients: number;
  enable_dp: boolean;
  epsilon: number;
  local_epochs: number;
  max_samples?: number | null;
}

export interface StartResult {
  ok: boolean;
  /** 409 means a run is already in progress; the message explains any failure. */
  conflict: boolean;
  message: string;
  status?: RunStatus;
}

export async function startRun(cfg: StartConfig): Promise<StartResult> {
  try {
    const res = await fetch(`${API_BASE}/api/federated/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(cfg),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 409) {
      return { ok: false, conflict: true, message: data.error ?? "A run is already in progress." };
    }
    if (!res.ok) {
      return { ok: false, conflict: false, message: data.error ?? `Gateway returned ${res.status}` };
    }
    return { ok: true, conflict: false, message: data.message ?? "Run started", status: data.status };
  } catch (e) {
    return {
      ok: false,
      conflict: false,
      message: `Cannot reach gateway at ${API_BASE} — is uvicorn running?`,
    };
  }
}

export async function getStatus(): Promise<RunStatus | null> {
  try {
    const res = await fetch(`${API_BASE}/api/federated/status`, { cache: "no-store" });
    return res.ok ? ((await res.json()) as RunStatus) : null;
  } catch {
    return null;
  }
}
