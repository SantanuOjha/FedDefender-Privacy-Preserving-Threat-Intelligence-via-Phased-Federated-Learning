"use client";

import * as React from "react";
import { Play, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { startRun } from "@/lib/api";

function Field({
  label,
  value,
  onChange,
  options,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  disabled?: boolean;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-muted-foreground text-xs font-medium">{label}</span>
      <Select value={value} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </label>
  );
}

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => {
    const n = String(from + i);
    return { value: n, label: n };
  });

export function ControlPanel({
  running,
  availableClients,
}: {
  running: boolean;
  availableClients: number;
}) {
  const [numClients, setNumClients] = React.useState("3");
  const [numRounds, setNumRounds] = React.useState("10");
  const [localEpochs, setLocalEpochs] = React.useState("1");
  const [dp, setDp] = React.useState("off");
  const [epsilon, setEpsilon] = React.useState("1.0");
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const launch = async () => {
    setPending(true);
    setError(null);
    try {
      await startRun({
        num_clients: Number(numClients),
        num_rounds: Number(numRounds),
        local_epochs: Number(localEpochs),
        enable_dp: dp === "on",
        epsilon: Number(epsilon),
      });
    } catch (e) {
      setError((e as Error).message);
    }
    setPending(false);
  };

  const busy = pending || running;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Clients" value={numClients} onChange={setNumClients} options={range(1, Math.max(availableClients, 3))} disabled={busy} />
        <Field label="Rounds" value={numRounds} onChange={setNumRounds} options={range(1, 30)} disabled={busy} />
        <Field label="Local Epochs" value={localEpochs} onChange={setLocalEpochs} options={range(1, 10)} disabled={busy} />
        <Field
          label="Differential Privacy"
          value={dp}
          onChange={setDp}
          disabled={busy}
          options={[
            { value: "off", label: "Off" },
            { value: "on", label: "On" },
          ]}
        />
        {dp === "on" && (
          <Field
            label="Privacy Budget ε (whole run)"
            value={epsilon}
            onChange={setEpsilon}
            disabled={busy}
            options={[
              { value: "0.5", label: "0.5 (strict)" },
              { value: "1.0", label: "1.0" },
              { value: "2.0", label: "2.0" },
              { value: "5.0", label: "5.0 (loose)" },
            ]}
          />
        )}
      </div>

      <Button onClick={launch} disabled={busy} className="w-full">
        {busy ? <Loader2 className="animate-spin" /> : <Play />}
        {running ? "Run in progress…" : pending ? "Starting…" : "Launch Federated Run"}
      </Button>

      {error && (
        <p role="alert" className="text-xs text-rose-400">
          {error}
        </p>
      )}
    </div>
  );
}
