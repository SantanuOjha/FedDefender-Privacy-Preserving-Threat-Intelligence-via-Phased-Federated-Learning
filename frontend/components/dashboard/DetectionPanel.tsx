import * as React from "react";

import { MetricsChart } from "@/components/dashboard/MetricsChart";
import type { RoundEvent, Scores } from "@/lib/api";
import { cn, perHundred } from "@/lib/utils";

const pct = (v: number | null) => (v == null ? "–" : `${(v * 100).toFixed(1)}%`);

/** 100 marks standing for 100 attacks; the missed ones are last, shorter and red. */
function AttackStrip({ missed }: { missed: number | null }) {
  const n = missed == null ? 0 : Math.round(missed * 100);
  return (
    <div
      role="img"
      aria-label={missed == null ? "No score yet" : `${100 - n} of 100 attacks caught, ${n} missed`}
      className="grid grid-cols-[repeat(20,minmax(0,1fr))] items-end gap-2 sm:grid-cols-[repeat(25,minmax(0,1fr))] xl:grid-cols-[repeat(50,minmax(0,1fr))]"
    >
      {Array.from({ length: 100 }, (_, i) => (
        <span
          key={i}
          className={cn(
            "h-6 origin-bottom rounded-sm transition-[background-color,transform] duration-200 ease-out motion-reduce:transition-none",
            missed == null ? "bg-muted" : i < 100 - n ? "bg-caught" : "bg-missed scale-y-60"
          )}
        />
      ))}
    </div>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline gap-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-semibold tabular-nums">{children}</dd>
    </div>
  );
}

export interface DetectionView {
  /** What the numbers come from, e.g. "Saved run, privacy budget ε 1". */
  source: string;
  rounds: RoundEvent[];
  epsilon: number | null;
}

export function DetectionPanel({
  view,
  baseline,
  actions,
}: {
  view: DetectionView | null;
  baseline: Scores | null;
  actions: React.ReactNode;
}) {
  const latest = view?.rounds.at(-1);
  const missed = latest?.recall == null ? null : 1 - latest.recall;

  return (
    <section aria-label="Detection" className="bg-card flex flex-col gap-6 rounded-xl border p-4 sm:p-6">
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
        <h2>{view?.source ?? "Detection"}</h2>
        {actions}
      </div>

      <AttackStrip missed={missed} />

      {view && latest && (
        <>
          <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <Fact label="False alarms">
              {latest.precision == null ? "–" : `${perHundred(1 - latest.precision)} alerts`}
            </Fact>
            <Fact label="F1">{pct(latest.f1_score)}</Fact>
            <Fact label="Accuracy">{pct(latest.accuracy)}</Fact>
            <Fact label="Privacy spent">
              {view.epsilon == null ? "No protection" : `ε ${(latest.epsilon_spent ?? 0).toFixed(2)} of ${view.epsilon}`}
            </Fact>
          </dl>
          <MetricsChart rounds={view.rounds} baseline={baseline} />
          <p className="text-muted-foreground text-sm">
            Score after each round, on test traffic no client has seen.
          </p>
        </>
      )}
    </section>
  );
}
