/**
 * Typed client for the FedDefender control gateway (backend/main.py).
 *
 * Every shape here mirrors the FastAPI contract. Override the host with
 * NEXT_PUBLIC_API_BASE / NEXT_PUBLIC_WS_URL if the gateway runs elsewhere; both
 * default to the local uvicorn port.
 */

export const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE ?? "http://localhost:8000";

export const WS_URL =
  process.env.NEXT_PUBLIC_WS_URL ?? "ws://localhost:8000/ws/federated";

export type RunStatusValue = "idle" | "running" | "finished" | "error";

/** One round: the combined model scored on the central test split. */
export interface RoundEvent {
  round: number;
  loss: number | null;
  accuracy: number | null;
  precision: number | null;
  recall: number | null;
  f1_score: number | null;
  /** Privacy spent since the run began; null when privacy is off. */
  epsilon_spent: number | null;
  active_clients: number;
  timestamp: number;
}

/** Full run state: GET /api/federated/status and every WebSocket frame. */
export interface GatewayState {
  status: RunStatusValue;
  current_round: number;
  total_rounds: number;
  error: string | null;
  /** Privacy budget for the whole run; null when privacy is off. */
  epsilon: number | null;
  rounds: RoundEvent[];
  /** Client partitions on disk, i.e. the most clients a run can use. */
  available_clients: number;
  /** Centralized Phase 1 scores on the same test split. */
  baseline: Scores | null;
}

export interface Scores {
  accuracy: number;
  precision: number;
  recall: number;
  f1: number;
}

/** One saved run from backend/run_experiments.py. The baseline has only a name and scores. */
export interface SavedRun extends Scores {
  name: string;
  epsilon?: number | null;
  epsilon_spent?: number | null;
  history?: RoundEvent[];
}

/** POST /api/federated/start body (StartRequest in backend/main.py). */
export interface StartConfig {
  num_rounds: number;
  num_clients: number;
  enable_dp: boolean;
  epsilon: number;
  local_epochs: number;
}

export interface ShapFeature {
  feature: string;
  value: number;
  /** Signed SHAP contribution in log-odds: > 0 pushes toward "attack". */
  shap: number;
}

export interface FlaggedFlow {
  id: string;
  dst_port: number;
  /** What the dataset says the flow really was. */
  label: string;
  false_alarm: boolean;
  /** Model's P(attack), in [0, 1]. */
  confidence: number;
  attributions: ShapFeature[];
}

/** Fetch JSON; throw an Error whose message can be shown to the user. */
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, { cache: "no-store", ...init });
  } catch {
    throw new Error(`Cannot reach the gateway at ${API_BASE}. Is uvicorn running?`);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error ?? `Gateway returned ${res.status}`);
  return data as T;
}

export const startRun = (cfg: StartConfig) =>
  request<{ message: string }>("/api/federated/start", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(cfg),
  });

export const getSavedRuns = () => request<SavedRun[]>("/api/results");

export const getFlaggedFlows = () => request<FlaggedFlow[]>("/api/explain");
