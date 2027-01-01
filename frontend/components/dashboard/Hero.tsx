import * as React from "react";
import dynamic from "next/dynamic";
import { useReducedMotion } from "motion/react";
import { Pause, Play, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/dashboard/ThemeToggle";
import { XaiDrawer } from "@/components/dashboard/XaiDrawer";
import { cn, perHundred } from "@/lib/utils";

// Three.js touches window/self — never render it on the server.
const HeroScene = dynamic(() => import("@/components/3d/HeroScene"), { ssr: false });

/** Outline buttons on the green ground, in either theme. */
const ON_GREEN =
  "border-ink/50 text-ink hover:bg-ink/10 hover:text-ink focus-visible:border-ink focus-visible:ring-ink/40";

interface HeroProps {
  /** Share of attacks that got through; null before there is a score. */
  missed: number | null;
  /** Shown in place of the headline while there is no score. */
  empty: string;
  status: string;
  clients: number;
  round: number;
  running: boolean;
}

export function Hero({ missed, empty, status, clients, round, running }: HeroProps) {
  const [paused, setPaused] = React.useState(false);
  const still = useReducedMotion();
  const through = missed === null ? null : Math.round(missed * 100);

  return (
    <div className="bg-green text-ink relative overflow-hidden">
      <div className="mx-auto flex max-w-7xl flex-col px-4 py-6 sm:px-6 lg:min-h-112">
        <header className="relative z-10 flex items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-4">
            <p className="font-display flex items-center gap-2 text-xl/8 min-[360px]:text-2xl">
              <ShieldCheck aria-hidden className="size-6" />
              FedDefender
            </p>
            <p className="text-sm" aria-live="polite">
              {status}
            </p>
          </div>
          <ThemeToggle className={cn(ON_GREEN, "bg-green hover:bg-green/80")} />
        </header>

        <div className="relative z-10 flex flex-1 flex-col items-start justify-center gap-4 pt-8 lg:max-w-lg lg:py-8">
          <h1 className="font-display text-4xl text-balance [-webkit-text-stroke:0.02em] lg:text-5xl" aria-live="polite">
            {missed === null ? empty : `${perHundred(missed)} attacks got through`}
          </h1>
          <p className="max-w-md text-pretty">
            {clients > 1 ? `${clients} clients train` : "One client trains"} a shared intrusion detector
            without handing over any traffic.
            {through !== null &&
              " Each dot is one of 100 attacks: dark ones are stopped at the shield, red ones get through."}
          </p>
          <div className="flex flex-wrap gap-2">
            <XaiDrawer className="bg-ink hover:bg-ink/85 border-ink text-white hover:text-white focus-visible:border-ink focus-visible:ring-ink/40" />
            {!still && through !== null && (
              <Button
                variant="outline"
                size="icon"
                className={ON_GREEN}
                aria-label={paused ? "Play animation" : "Pause animation"}
                onClick={() => setPaused(!paused)}
              >
                {paused ? <Play /> : <Pause />}
              </Button>
            )}
          </div>
        </div>
      </div>

      <div
        className="h-64 lg:absolute lg:inset-y-0 lg:right-0 lg:left-1/2 lg:h-auto"
        role="img"
        aria-label={`${clients} clients around one shared model, inside a shield${through === null ? "" : `. ${through} of 100 attacks pass through it`}`}
      >
        <HeroScene missed={through} clients={clients} round={round} running={running} paused={paused} />
      </div>
    </div>
  );
}
