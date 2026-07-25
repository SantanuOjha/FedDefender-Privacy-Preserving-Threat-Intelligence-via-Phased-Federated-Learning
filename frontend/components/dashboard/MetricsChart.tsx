"use client";

import * as React from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { RoundEvent } from "@/lib/api";

const TOOLTIP_STYLE: React.CSSProperties = {
  background: "oklch(0.208 0.042 265.755)",
  border: "1px solid oklch(1 0 0 / 15%)",
  borderRadius: 8,
  fontSize: 12,
};

function ChartFrame({
  data,
  children,
  domain,
  format,
}: {
  data: RoundEvent[];
  children: React.ReactNode;
  domain?: [number | "auto", number | "auto"];
  format?: (v: number) => string;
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
      <LineChart data={data} margin={{ top: 8, right: 12, left: -8, bottom: 4 }}>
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
          width={44}
        />
        <Tooltip
          contentStyle={TOOLTIP_STYLE}
          labelFormatter={(l) => `Round ${l}`}
          formatter={(v: number, name) => [format ? format(v) : v, name]}
        />
        {children}
      </LineChart>
    </ResponsiveContainer>
  );
}

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

export function MetricsChart({ rounds }: { rounds: RoundEvent[] }) {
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
            dot={false}
            isAnimationActive={false}
            connectNulls
          />
        </ChartFrame>
      </TabsContent>

      <TabsContent value="accuracy" className="pt-2">
        <ChartFrame data={rounds} domain={[0, 1]} format={pct}>
          <Line
            type="monotone"
            dataKey="accuracy"
            name="Accuracy"
            stroke="#2dd4bf"
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
            connectNulls
          />
        </ChartFrame>
      </TabsContent>

      <TabsContent value="detection" className="pt-2">
        <ChartFrame data={rounds} domain={[0, 1]} format={pct}>
          <Line type="monotone" dataKey="precision" name="Precision" stroke="#38bdf8" strokeWidth={2} dot={false} isAnimationActive={false} connectNulls />
          <Line type="monotone" dataKey="recall" name="Recall" stroke="#fbbf24" strokeWidth={2} dot={false} isAnimationActive={false} connectNulls />
          <Line type="monotone" dataKey="f1_score" name="F1" stroke="#a78bfa" strokeWidth={2} dot={false} isAnimationActive={false} connectNulls />
        </ChartFrame>
      </TabsContent>
    </Tabs>
  );
}
