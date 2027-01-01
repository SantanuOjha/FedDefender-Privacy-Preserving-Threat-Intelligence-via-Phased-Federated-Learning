"use client";

import * as React from "react";

import { RunButton } from "@/components/watermelon/run-button";
import { Segmented } from "@/components/watermelon/segmented";
import { Stepper } from "@/components/watermelon/stepper";
import { SwitchDisclosure } from "@/components/watermelon/switch-disclosure";
import { startRun, type GatewayState } from "@/lib/api";

const BUDGETS = ["0.5", "1", "2", "5"].map((v) => ({ value: v, label: v }));

export function ControlPanel({ run, onLaunch }: { run: GatewayState; onLaunch: () => void }) {
  const [clients, setClients] = React.useState(3);
  const [rounds, setRounds] = React.useState(10);
  const [epochs, setEpochs] = React.useState(1);
  const [dp, setDp] = React.useState(false);
  const [epsilon, setEpsilon] = React.useState("1");
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const launch = async () => {
    setPending(true);
    setError(null);
    try {
      await startRun({
        num_clients: clients,
        num_rounds: rounds,
        local_epochs: epochs,
        enable_dp: dp,
        epsilon: Number(epsilon),
      });
      onLaunch();
    } catch (e) {
      setError((e as Error).message);
    }
    setPending(false);
  };

  const running = run.status === "running";
  const busy = pending || running;
  // The locked controls describe the run in progress, which another tab may have started.
  const form = running
    ? {
        clients: run.rounds.at(-1)?.active_clients ?? clients,
        rounds: run.total_rounds,
        dp: run.epsilon !== null,
        epsilon: String(run.epsilon ?? epsilon),
      }
    : { clients, rounds, dp, epsilon };
  const label = running
    ? `Training round ${Math.min(run.current_round + 1, run.total_rounds)} of ${run.total_rounds}`
    : pending
      ? "Starting…"
      : "Launch run";

  return (
    <div className="flex flex-col gap-4">
      <Stepper label="Clients" value={form.clients} min={1} max={Math.max(run.available_clients, 3)} onChange={setClients} disabled={busy} />
      <Stepper label="Rounds" value={form.rounds} min={1} max={30} onChange={setRounds} disabled={busy} />
      {/* The gateway does not report this one, so it is hidden rather than guessed. */}
      {!running && (
        <Stepper label="Local epochs" value={epochs} min={1} max={10} onChange={setEpochs} disabled={busy} />
      )}

      <SwitchDisclosure label="Differential privacy" checked={form.dp} onChange={setDp} disabled={busy}>
        <div className="flex flex-col gap-2 pt-2">
          <Segmented label="Privacy budget ε for the whole run" value={form.epsilon} onChange={setEpsilon} options={BUDGETS} disabled={busy} />
          <p className="text-muted-foreground text-xs">
            Budget ε for the whole run. Lower is more private, and misses more attacks.
          </p>
        </div>
      </SwitchDisclosure>

      <RunButton
        label={label}
        progress={running ? run.current_round / Math.max(run.total_rounds, 1) : null}
        disabled={busy}
        onClick={launch}
      />
      {error && (
        <p role="alert" className="border-missed rounded-md border p-2 text-sm">
          {error}
        </p>
      )}
    </div>
  );
}
