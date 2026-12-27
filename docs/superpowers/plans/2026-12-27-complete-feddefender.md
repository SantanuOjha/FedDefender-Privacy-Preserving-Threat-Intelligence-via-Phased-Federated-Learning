# Complete FedDefender Implementation Plan

> **For agentic workers:** execute with superpowers:executing-plans, task by task.

**Goal:** Make launch, privacy, scoring and explanations real, then report measured results.
**Architecture:** The Flower strategy scores and saves the averaged model in its `evaluate`
hook and pushes to `RUN`. The gateway streams the full run state on change. Opacus runs
inside each client's `fit`.
**Tech Stack:** PyTorch, Opacus, Flower, SHAP, FastAPI, Next.js, Recharts.
**Spec:** `docs/superpowers/specs/2026-12-27-complete-feddefender-design.md`

## Global Constraints
- delta = 1e-6; epsilon covers all rounds and epochs of one run; rdp accountant.
- Never write NaN to JSON. Never commit `.pth`, datasets, or attribution trailers.
- Tests live in `backend/tests/`, use synthetic data, and need no dataset.

## Review Focus
- Two launches at once: exactly one starts (Task 4).
- More clients than partitions: a clear 400, not a silent idle (Task 4).
- Explanations requested before any run: a clear 404 (Task 5).
- Gateway restarted mid-session: dashboard reconnects without stale state (Task 6).
- Client fails to build: run ends in `error`, not a hang (Task 3).

## Tasks
- [x] **1. Model and data.** `ml/model.py`: BatchNorm1d -> LayerNorm. `ml/train.py`: slice
  tensors instead of DataLoader. `phase1_pipeline.py`: save `data/processed/test.pt`
  `{X, y_binary, y_multi}`. Rerun it. Check: baseline accuracy >= 0.95.
- [x] **2. Privacy.** `federated/privacy.py`:
  `PrivateTrainer(n_rows, *, epsilon, delta, batch_size, steps_epochs, clip_norm)`,
  `.train(model, X, y, *, epochs, lr, pos_weight) -> float` (epsilon spent so far).
  Test: spend rises each round, ends in (0.8*eps, eps]; weights finite; model learns.
- [x] **3. Server.** `FedDefenderStrategy.evaluate` scores on `test.pt`, saves
  `models/global_model.pth`, pushes the event (adds `epsilon_spent`). Clients are built
  before the server starts. Test: end-to-end run on synthetic partitions; saved model
  reproduces the last event's accuracy; a missing partition ends in `error`.
- [x] **4. Gateway.** CORS for localhost:3000; both start commands work; `RUN.start` is
  atomic; status and WS send `{status, current_round, total_rounds, error, epsilon,
  rounds, available_clients, baseline}`. Test: live uvicorn preflight, 400, 409.
- [x] **5. Explanations.** `ml/explain.py`: `explain_flagged(...) -> list[dict]`, one flagged
  flow per true label, top 8 features. `GET /api/explain`. Test: SHAP values sum to
  f(x) - E[f] within tolerance; 404 with no model.
- [x] **6. Dashboard.** Consume the new state; baseline line; privacy-spent tile; live SHAP
  drawer with loading, empty and error states; delete `lib/sample-flags.ts`.
- [x] **7. Results.** `run_experiments.py` -> `logs/experiments.json`; README table.
- [x] **8. README, full test run, browser check.**
