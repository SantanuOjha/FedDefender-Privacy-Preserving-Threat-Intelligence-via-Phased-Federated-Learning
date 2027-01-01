import { Eye } from "lucide-react";

import type { SavedRun } from "@/lib/api";
import { cn } from "@/lib/utils";

const runLabel = (r: SavedRun) =>
  !r.history ? "All data pooled" : r.epsilon == null ? "Privacy off" : `Budget ε ${r.epsilon}`;

/** Pooled first, then from least to most private. */
const strength = (r: SavedRun) => (!r.history ? -1 : r.epsilon == null ? 0 : 1 / r.epsilon);

const ROW =
  "grid w-full grid-cols-[6.5rem_minmax(0,1fr)_auto] items-center gap-2 rounded-md p-2 text-left text-sm sm:grid-cols-[8.5rem_minmax(0,1fr)_auto] sm:gap-4";

export function SavedRuns({
  runs,
  shown,
  onShow,
}: {
  /** null while loading */
  runs: SavedRun[] | null;
  shown: SavedRun | null;
  onShow: (run: SavedRun) => void;
}) {
  if (runs?.length === 0) return null;
  return (
    <section aria-label="Saved runs" className="bg-card rounded-xl border p-4 sm:p-6">
      <h2>What privacy costs</h2>
      <p className="text-muted-foreground mb-4 text-sm">
        Share of attacks caught and missed in saved runs. Select one to see it above.
      </p>
      <ul className="-mx-2 flex flex-col">
        {!runs &&
          Array.from({ length: 6 }, (_, i) => (
            <li key={i} className={ROW}>
              <span className="bg-muted h-4 rounded" />
              <span className="bg-muted h-4 rounded" />
              <span className="bg-muted h-4 w-20 rounded" />
            </li>
          ))}
        {runs
          ?.toSorted((a, b) => strength(a) - strength(b))
          .map((r) => {
            const active = r === shown;
            const cells = (
              <>
                <span className="flex items-center gap-2">
                  {runLabel(r)}
                  {active && <Eye aria-hidden className="text-muted-foreground size-4" />}
                </span>
                <span aria-hidden className="flex h-4 overflow-hidden rounded-sm">
                  <span className="bg-caught" style={{ width: `${r.recall * 100}%` }} />
                  <span className="bg-missed border-card flex-1 border-l-2" />
                </span>
                <span className="text-muted-foreground w-24 text-right whitespace-nowrap tabular-nums">
                  {((1 - r.recall) * 100).toFixed(1)}% missed
                </span>
              </>
            );
            return (
              <li key={r.name}>
                {r.history ? (
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => onShow(r)}
                    className={cn(
                      ROW,
                      "hover:bg-muted focus-visible:ring-ring cursor-pointer transition-colors duration-150 outline-none focus-visible:ring-2",
                      active && "bg-muted"
                    )}
                  >
                    {cells}
                  </button>
                ) : (
                  <div className={ROW}>{cells}</div>
                )}
              </li>
            );
          })}
      </ul>
    </section>
  );
}
