"use client";

import * as React from "react";
import {
  Bar,
  BarChart,
  Cell,
  LabelList,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Loader2, ScanSearch } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getFlaggedFlows, type FlaggedFlow } from "@/lib/api";

const ATTACK = "#f43f5e"; // pushes toward "attack"
const BENIGN = "#2dd4bf"; // pushes toward "benign"

const signed = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(2)}`;

function AttributionChart({ flow }: { flow: FlaggedFlow }) {
  // The gateway already sorts by magnitude: that's what an analyst reads top-down.
  const data = flow.attributions;
  const low = Math.min(0, ...data.map((d) => d.shap));
  const high = Math.max(0, ...data.map((d) => d.shap));
  // Negative bars carry their label on the left, so leave it room beside the names.
  const pad = low < 0 ? (high - low) * 0.25 : 0;
  return (
    <ResponsiveContainer width="100%" height={data.length * 34 + 24}>
      <BarChart
        data={data}
        layout="vertical"
        margin={{ top: 4, right: 44, left: 8, bottom: 4 }}
      >
        <XAxis type="number" hide domain={[low - pad, high]} />
        <YAxis
          type="category"
          dataKey="feature"
          width={160}
          tick={{ fontSize: 11, fill: "oklch(0.704 0.04 256.788)" }}
          tickLine={false}
          axisLine={false}
        />
        <Tooltip
          cursor={{ fill: "oklch(1 0 0 / 5%)" }}
          contentStyle={{
            background: "oklch(0.208 0.042 265.755)",
            border: "1px solid oklch(1 0 0 / 15%)",
            borderRadius: 8,
            fontSize: 12,
          }}
          itemStyle={{ color: "oklch(0.929 0.013 255.508)" }}
          formatter={(v: number, _n, item) => [
            `${signed(v)} (flow value ${item?.payload?.value?.toLocaleString()})`,
            "SHAP",
          ]}
        />
        <ReferenceLine x={0} stroke="oklch(1 0 0 / 25%)" />
        <Bar dataKey="shap" radius={3} isAnimationActive={false}>
          {data.map((d) => (
            <Cell key={d.feature} fill={d.shap >= 0 ? ATTACK : BENIGN} />
          ))}
          <LabelList
            dataKey="shap"
            position="right"
            formatter={signed}
            style={{ fontSize: 10, fill: "oklch(0.704 0.04 256.788)" }}
          />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

export function XaiDrawer() {
  const [flows, setFlows] = React.useState<FlaggedFlow[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const selected = flows?.find((f) => f.id === selectedId) ?? flows?.[0];

  // Refetch on every open: the global model changes each round.
  const load = (open: boolean) => {
    if (!open) return;
    setFlows(null);
    setError(null);
    getFlaggedFlows().then(setFlows, (e: Error) => setError(e.message));
  };

  return (
    <Sheet onOpenChange={load}>
      <SheetTrigger asChild>
        <Button variant="outline" size="sm">
          <ScanSearch />
          Inspect Flagged Traffic
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>SHAP Diagnostics</SheetTitle>
          <SheetDescription>
            One test flow per traffic type that the latest global model flagged, false alarms
            included. Red bars pushed the model toward{" "}
            <span className="text-rose-400">attack</span>, teal toward{" "}
            <span className="text-teal-400">benign</span>.
          </SheetDescription>
        </SheetHeader>

        {!flows && !error && (
          <p className="text-muted-foreground flex items-center gap-2 px-4 py-6 text-sm">
            <Loader2 className="size-4 animate-spin" /> Computing SHAP values…
          </p>
        )}
        {error && (
          <p role="alert" className="px-4 py-6 text-sm text-rose-400">
            {error}
          </p>
        )}
        {flows?.length === 0 && (
          <p className="text-muted-foreground px-4 py-6 text-sm">
            The latest model flagged nothing in the test split.
          </p>
        )}

        {selected && (
          <>
            <div className="border-b px-4 pb-4">
              <h3 className="mb-3 text-sm font-semibold">
                Why <span className="font-mono">{selected.id}</span> was flagged
              </h3>
              <AttributionChart flow={selected} />
            </div>
            <div className="px-4 pt-2 pb-6">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Flow</TableHead>
                    <TableHead>Actually was</TableHead>
                    <TableHead className="text-right">P(attack)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {flows!.map((f) => (
                    <TableRow
                      key={f.id}
                      onClick={() => setSelectedId(f.id)}
                      data-state={f === selected ? "selected" : undefined}
                      className="cursor-pointer"
                    >
                      <TableCell className="font-mono text-xs">
                        <button type="button" aria-pressed={f === selected} className="text-left">
                          {f.id}
                          <span className="text-muted-foreground block">port {f.dst_port}</span>
                        </button>
                      </TableCell>
                      <TableCell>
                        <Badge variant={f.false_alarm ? "secondary" : "destructive"}>
                          {f.false_alarm ? "Benign (false alarm)" : f.label}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs">
                        {(f.confidence * 100).toFixed(1)}%
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
