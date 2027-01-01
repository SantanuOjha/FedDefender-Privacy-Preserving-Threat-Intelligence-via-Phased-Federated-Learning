"use client";

import * as React from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { Segmented } from "@/components/watermelon/segmented";
import type { RoundEvent, Scores } from "@/lib/api";

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

/** `baseline` names the matching pooled-data score; loss has none. */
const METRICS = {
  recall: { label: "Caught", name: "Attacks caught", baseline: "recall" },
  precision: { label: "Precision", name: "Precision", baseline: "precision" },
  f1_score: { label: "F1", name: "F1", baseline: "f1" },
  accuracy: { label: "Accuracy", name: "Accuracy", baseline: "accuracy" },
  loss: { label: "Loss", name: "Loss", baseline: null },
} as const satisfies Record<string, { label: string; name: string; baseline: keyof Scores | null }>;

type Metric = keyof typeof METRICS;

const OPTIONS = (Object.keys(METRICS) as Metric[]).map((value) => ({
  value,
  label: METRICS[value].label,
}));

const TICK = { fontSize: 12, fill: "var(--muted-foreground)" };

export function MetricsChart({ rounds, baseline }: { rounds: RoundEvent[]; baseline: Scores | null }) {
  const [metric, setMetric] = React.useState<Metric>("recall");
  const { name, baseline: key } = METRICS[metric];
  const target = key && baseline ? baseline[key] : null;
  const format = key ? pct : (v: number) => v.toFixed(3);

  // Zoom to the nearest 10% below the lowest score, so differences near the top stay visible.
  const values = [...rounds.map((r) => r[metric]), target].filter((v) => v != null);
  const floor = Math.min(0.9, Math.floor(Math.min(...values) * 10) / 10);
  const step = floor >= 0.9 ? 0.02 : floor >= 0.8 ? 0.05 : 0.1;
  const ticks = Array.from({ length: Math.round((1 - floor) / step) + 1 }, (_, i) => floor + i * step);

  return (
    <div className="flex flex-col gap-4">
      <Segmented
        label="Score to chart"
        value={metric}
        onChange={setMetric}
        options={OPTIONS}
        className="w-full sm:w-fit"
      />
      <div role="img" aria-label={`${name} after each round: ${rounds.map((r) => (r[metric] == null ? "no score" : format(r[metric]))).join(", ")}`}>
        <ResponsiveContainer width="100%" height={240}>
          <LineChart data={rounds} margin={{ top: 24, right: 8, left: 0, bottom: 0 }} accessibilityLayer={false}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis
              dataKey="round"
              tick={TICK}
              tickLine={false}
              axisLine={false}
              padding={{ left: 16, right: 8 }}
            />
            <YAxis
              domain={key ? [floor, 1] : [0, "auto"]}
              ticks={key ? ticks : undefined}
              tickFormatter={key ? (v: number) => `${Math.round(v * 100)}%` : undefined}
              tick={TICK}
              tickLine={false}
              axisLine={false}
              width={48}
            />
            <Tooltip
              cursor={{ stroke: "var(--input)" }}
              contentStyle={{
                background: "var(--popover)",
                border: "1px solid var(--border)",
                borderRadius: 8,
                padding: 8,
                fontSize: 13,
              }}
              itemStyle={{ color: "var(--popover-foreground)" }}
              labelFormatter={(l) => `Round ${l}`}
              formatter={(v: number) => [format(v), name]}
            />
            {target != null && (
              <ReferenceLine
                y={target}
                stroke="var(--muted-foreground)"
                strokeDasharray="5 4"
                label={{ value: `All data pooled ${pct(target)}`, position: "insideBottomRight", ...TICK }}
              />
            )}
            <Line
              type="linear"
              dataKey={metric}
              name={name}
              stroke="var(--caught)"
              strokeWidth={2}
              dot={{ r: 4, fill: "var(--caught)", stroke: "var(--card)", strokeWidth: 2 }}
              activeDot={{ r: 5 }}
              isAnimationActive={false}
              connectNulls
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
