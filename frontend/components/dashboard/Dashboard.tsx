"use client";

import * as React from "react";
import { MotionConfig } from "motion/react";

import { Button } from "@/components/ui/button";
import { ControlPanel } from "@/components/dashboard/ControlPanel";
import { DetectionPanel, type DetectionView } from "@/components/dashboard/DetectionPanel";
import { Hero } from "@/components/dashboard/Hero";
import { SavedRuns } from "@/components/dashboard/SavedRuns";
import { useFederatedSocket } from "@/hooks/useFederatedSocket";
import { API_BASE, getSavedRuns, type GatewayState, type SavedRun } from "@/lib/api";

function statusText(run: GatewayState) {
  switch (run.status) {
    case "running":
      return `Training, ${run.current_round} of ${run.total_rounds} rounds done`;
    case "finished":
      return `Finished ${run.total_rounds} rounds`;
    case "error":
      return "Last run failed";
    default:
      return "Ready";
  }
}

export function Dashboard() {
  const run = useFederatedSocket();
  const { connected } = run;
  const [saved, setSaved] = React.useState<SavedRun[] | null>(null);
  /** A saved run the user picked; null follows the live run, or the default saved run. */
  const [picked, setPicked] = React.useState<SavedRun | null>(null);

  React.useEffect(() => {
    if (connected) getSavedRuns().then(setSaved, () => setSaved([]));
  }, [connected]);

  const detail = React.useRef<HTMLDivElement>(null);
  const show = (saved: SavedRun) => {
    setPicked(saved);
    // On a phone the panel this changes is usually scrolled out of view.
    if (detail.current && detail.current.getBoundingClientRect().top < 0) {
      const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
      detail.current.scrollIntoView({ behavior: calm ? "auto" : "smooth" });
    }
  };

  const running = run.status === "running";
  const hasLiveRun = running || run.rounds.length > 0;
  const fallback = saved?.find((r) => r.epsilon === 1) ?? saved?.find((r) => r.history) ?? null;
  const shown = picked ?? (hasLiveRun ? null : fallback);

  const view: DetectionView | null = shown
    ? {
        source: `Saved run, ${shown.epsilon == null ? "privacy off" : `privacy budget ε ${shown.epsilon}`}`,
        rounds: shown.history ?? [],
        epsilon: shown.epsilon ?? null,
      }
    : hasLiveRun
      ? {
          source: `${running ? "Live run" : "Latest run"}, ${run.epsilon == null ? "privacy off" : `privacy budget ε ${run.epsilon}`}`,
          rounds: run.rounds,
          epsilon: run.epsilon,
        }
      : null;

  const empty = running
    ? "Waiting for the first round’s score"
    : !connected
      ? "Connecting to the gateway"
      : saved
        ? "Launch a run to see how many attacks get through"
        : "Loading saved runs";
  const clients = run.rounds.at(-1)?.active_clients ?? (run.available_clients || 3);
  const recall = view?.rounds.at(-1)?.recall;

  return (
    <MotionConfig reducedMotion="user">
      <Hero
        missed={recall == null ? null : 1 - recall}
        empty={empty}
        status={connected ? statusText(run) : "Gateway offline, reconnecting"}
        clients={clients}
        round={run.current_round}
        running={running}
      />

      <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6">
        {run.error && (
          <p role="alert" className="border-missed/50 bg-missed/10 mb-4 rounded-lg border p-4 text-sm">
            The last run failed: {run.error}
          </p>
        )}

        <div className="grid items-start gap-4 lg:grid-cols-[19rem_minmax(0,1fr)]">
          {/* On a phone the result comes first and the controls follow. */}
          <div className="order-last flex flex-col gap-4 lg:order-none">
            <section aria-label="New run" className="on-red bg-card rounded-xl border p-4 sm:p-6">
              <h2 className="mb-4">New run</h2>
              <ControlPanel run={run} onLaunch={() => setPicked(null)} />
            </section>
          </div>

          <div ref={detail} className="flex min-w-0 scroll-mt-4 flex-col gap-4">
            <DetectionPanel
              view={view}
              baseline={run.baseline}
              actions={
                picked &&
                hasLiveRun && (
                  <Button variant="outline" size="sm" onClick={() => setPicked(null)}>
                    Back to {running ? "live" : "latest"} run
                  </Button>
                )
              }
            />
            {!connected && !saved && (
              <p className="text-muted-foreground text-sm">
                Nothing at {API_BASE} yet. Start the gateway and this page connects by itself.
              </p>
            )}
            {(connected || saved) && <SavedRuns runs={saved} shown={shown} onShow={show} />}
          </div>
        </div>
      </main>
    </MotionConfig>
  );
}
