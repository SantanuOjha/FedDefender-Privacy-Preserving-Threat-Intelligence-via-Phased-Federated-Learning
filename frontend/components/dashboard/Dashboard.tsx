"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { Activity, Cpu, Gauge, Lock, Radio, TrendingDown } from "lucide-react";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ControlPanel } from "@/components/dashboard/ControlPanel";
import { MetricsChart } from "@/components/dashboard/MetricsChart";
import { XaiDrawer } from "@/components/dashboard/XaiDrawer";
import { useFederatedSocket } from "@/hooks/useFederatedSocket";
import type { RunStatusValue } from "@/lib/api";
import { cn } from "@/lib/utils";

// Three.js touches window/self — never render it on the server.
const NodeMesh = dynamic(() => import("@/components/3d/NodeMesh"), {
  ssr: false,
  loading: () => (
    <div className="text-muted-foreground flex h-full items-center justify-center text-sm">
      Initializing topology…
    </div>
  ),
});

const STATUS_META: Record<RunStatusValue, { label: string; dot: string; badge: string }> = {
  idle: { label: "Idle", dot: "bg-slate-400", badge: "text-slate-300" },
  running: { label: "Training", dot: "bg-teal-400 animate-pulse", badge: "text-teal-300" },
  finished: { label: "Finished", dot: "bg-emerald-400", badge: "text-emerald-300" },
  error: { label: "Error", dot: "bg-rose-500", badge: "text-rose-300" },
};

function Stat({
  icon,
  label,
  value,
  hint,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <Card className="gap-2 py-4">
      <CardContent className="flex items-center gap-3">
        <div className="bg-muted text-muted-foreground rounded-lg p-2">{icon}</div>
        <div className="min-w-0">
          <p className="text-muted-foreground text-xs">{label}</p>
          <p className="truncate text-lg font-semibold tabular-nums">{value}</p>
          {hint && <p className="text-muted-foreground text-xs">{hint}</p>}
        </div>
      </CardContent>
    </Card>
  );
}

export function Dashboard() {
  const run = useFederatedSocket();
  const { connected, rounds, baseline } = run;
  const latest = rounds.at(-1);

  const running = run.status === "running";
  const activeClients = latest?.active_clients ?? run.available_clients;
  const status = STATUS_META[run.status];

  const fmtPct = (v: number | null | undefined) =>
    v == null ? "—" : `${(v * 100).toFixed(1)}%`;

  return (
    <div className="flex flex-col gap-4">
      {run.error && (
        <p role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
          The last run failed: {run.error}
        </p>
      )}
      {/* Live status strip */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Card className="gap-2 py-4">
          <CardContent className="flex items-center gap-3">
            <span className={cn("size-2.5 rounded-full", status.dot)} />
            <div>
              <p className="text-muted-foreground text-xs">Run Status</p>
              <p className={cn("text-lg font-semibold", status.badge)}>{status.label}</p>
            </div>
          </CardContent>
        </Card>
        <Stat
          icon={<Activity className="size-4" />}
          label="Round"
          value={run.total_rounds ? `${run.current_round} / ${run.total_rounds}` : "—"}
        />
        <Stat icon={<Cpu className="size-4" />} label="Clients" value={String(activeClients)} />
        <Stat
          icon={<Lock className="size-4" />}
          label="Privacy Spent"
          value={run.epsilon == null ? "Off" : `ε ${(latest?.epsilon_spent ?? 0).toFixed(2)}`}
          hint={run.epsilon == null ? undefined : `of ${run.epsilon} for this run`}
        />
        <Stat
          icon={<Gauge className="size-4" />}
          label="Accuracy"
          value={fmtPct(latest?.accuracy)}
          hint={latest?.f1_score != null ? `F1 ${fmtPct(latest.f1_score)}` : undefined}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Left: 3D topology + metrics */}
        <div className="flex flex-col gap-4 lg:col-span-2">
          <Card className="overflow-hidden py-0">
            <CardContent className="relative h-[440px] p-0">
              <div className="absolute top-3 left-4 z-10">
                <p className="text-sm font-semibold">Federation Topology</p>
                <p className="text-muted-foreground text-xs">
                  Weight updates flow client → aggregator each round · drag to orbit
                </p>
              </div>
              <div className="absolute top-3 right-4 z-10">
                <Badge variant="outline" className="gap-1.5">
                  <Radio className={cn("size-3", connected ? "text-teal-400" : "text-rose-400")} />
                  {connected ? "Gateway live" : "Reconnecting…"}
                </Badge>
              </div>
              <NodeMesh activeClients={activeClients} round={run.current_round} running={running} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Convergence</CardTitle>
              <CardDescription>The combined model after each round, scored on test traffic no client has seen.</CardDescription>
            </CardHeader>
            <CardContent>
              <MetricsChart rounds={rounds} baseline={baseline} />
            </CardContent>
          </Card>
        </div>

        {/* Right: controls + diagnostics */}
        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Orchestration</CardTitle>
              <CardDescription>Configure and launch a federated run.</CardDescription>
            </CardHeader>
            <CardContent>
              <ControlPanel running={running} availableClients={run.available_clients} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Explainability</CardTitle>
              <CardDescription>
                Why the latest global model flagged a flow as an attack.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <XaiDrawer />
              <div className="text-muted-foreground flex items-center gap-2 text-xs">
                <TrendingDown className="size-3.5" />
                Latest loss: {latest?.loss != null ? latest.loss.toFixed(4) : "—"}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
