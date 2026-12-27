"use client";

import * as React from "react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { GatewayState, RoundEvent } from "@/lib/api";

const TOOLTIP_STYLE: React.CSSProperties = {
  background: "oklch(0.208 0.042 265.755)",
  border: "1px solid oklch(1 0 0 / 15%)",
  borderRadius: 8,
  fontSize: 12,
};

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

/** Zoom to the nearest 10% below the data so differences near the top stay visible. */
const SCORE_DOMAIN: React.ComponentProps<typeof YAxis>["domain"] = [
  (min: number) => Math.floor(min * 10) / 10,
  1,
];

function ChartFrame({
  data,
  children,
  domain,
  format,
  baseline,
}: {
  data: RoundEvent[];
  children: React.ReactNode;
  domain?: React.ComponentProps<typeof YAxis>["domain"];
  format?: (v: number) => string;
  /** Centralized score on the same test split, drawn as a dashed target line. */
  baseline?: { label: string; value: number };
}) {
  if (data.length === 0) {
    return (
      <div className="text-muted-foreground flex h-[260px] items-center justify-center text-sm">
        Awaiting the first round…
      </div>
    );
  }
  return (
    <ResponsiveContainer width="100%" height={260}>
      <LineChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="oklch(1 0 0 / 8%)" />
        <XAxis
          dataKey="round"
          tick={{ fontSize: 11, fill: "oklch(0.704 0.04 256.788)" }}
          tickLine={false}
          axisLine={false}
        />
        <YAxis
          domain={domain}
          tickFormatter={format}
          tick={{ fontSize: 11, fill: "oklch(0.704 0.04 256.788)" }}
          tickLine={false}
          axisLine={false}
          width={48}
        />
        <Tooltip
          contentStyle={TOOLTIP_STYLE}
          labelFormatter={(l) => `Round ${l}`}
          formatter={(v: number, name) => [format ? format(v) : v, name]}
        />
        {baseline && (
          <ReferenceLine
            y={baseline.value}
            stroke="oklch(0.704 0.04 256.788)"
            strokeDasharray="6 4"
            label={{
              value: `${baseline.label} ${pct(baseline.value)}`,
              position: "insideBottomRight",
              fontSize: 11,
              fill: "oklch(0.704 0.04 256.788)",
            }}
          />
        )}
        {children}
      </LineChart>
    </ResponsiveContainer>
  );
}

export function MetricsChart({
  rounds,
  baseline,
}: {
  rounds: RoundEvent[];
  baseline: GatewayState["baseline"];
}) {
  return (
    <Tabs defaultValue="loss" className="w-full">
      <TabsList>
        <TabsTrigger value="loss">Loss</TabsTrigger>
        <TabsTrigger value="accuracy">Accuracy</TabsTrigger>
        <TabsTrigger value="detection">Detection</TabsTrigger>
      </TabsList>

      <TabsContent value="loss" className="pt-2">
        <ChartFrame data={rounds} domain={[0, "auto"]}>
          <Line
            type="monotone"
            dataKey="loss"
            name="Loss"
            stroke="#f43f5e"
            strokeWidth={2}
            dot={{ r: 3 }}
            isAnimationActive={false}
            connectNulls
          />
        </ChartFrame>
      </TabsContent>

      <TabsContent value="accuracy" className="pt-2">
        <ChartFrame
          data={rounds}
          domain={SCORE_DOMAIN}
          format={pct}
          baseline={baseline ? { label: "Centralized", value: baseline.accuracy } : undefined}
        >
          <Line
            type="monotone"
            dataKey="accuracy"
            name="Accuracy"
            stroke="#2dd4bf"
            strokeWidth={2}
            dot={{ r: 3 }}
            isAnimationActive={false}
            connectNulls
          />
        </ChartFrame>
      </TabsContent>

      <TabsContent value="detection" className="pt-2">
        <ChartFrame
          data={rounds}
          domain={SCORE_DOMAIN}
          format={pct}
          baseline={baseline ? { label: "Centralized F1", value: baseline.f1 } : undefined}
        >
          <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} />
          <Line type="monotone" dataKey="precision" name="Precision" stroke="#0284c7" strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} connectNulls />
          <Line type="monotone" dataKey="recall" name="Recall" stroke="#d97706" strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} connectNulls />
          <Line type="monotone" dataKey="f1_score" name="F1" stroke="#8b5cf6" strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} connectNulls />
        </ChartFrame>
      </TabsContent>
    </Tabs>
  );
}
