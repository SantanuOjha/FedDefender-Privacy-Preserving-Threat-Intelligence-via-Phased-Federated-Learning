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
import { ScanSearch } from "lucide-react";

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

const ATTACK = "var(--missed)"; // pushes toward "attack"
const BENIGN = "var(--caught)"; // pushes toward "benign"

const signed = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(2)}`;

function AttributionChart({ flow }: { flow: FlaggedFlow }) {
  // The gateway already sorts by magnitude: that's what an analyst reads top-down.
  const data = flow.attributions;
  const low = Math.min(0, ...data.map((d) => d.shap));
  const high = Math.max(0, ...data.map((d) => d.shap));
  // Negative bars carry their label on the left, so leave it room beside the names.
  const pad = low < 0 ? (high - low) * 0.25 : 0;
  return (
    <ResponsiveContainer width="100%" height={data.length * 32 + 24}>
      <BarChart
        data={data}
        layout="vertical"
        margin={{ top: 8, right: 56, left: 8, bottom: 8 }}
      >
        <XAxis type="number" hide domain={[low - pad, high]} />
        <YAxis
          type="category"
          dataKey="feature"
          width={160}
          tick={{ fontSize: 12, fill: "var(--muted-foreground)" }}
          tickLine={false}
          axisLine={false}
        />
        <Tooltip
          cursor={{ fill: "var(--muted)" }}
          contentStyle={{
            background: "var(--popover)",
            border: "1px solid var(--border)",
            borderRadius: 8,
            padding: 8,
            fontSize: 13,
          }}
          itemStyle={{ color: "var(--popover-foreground)" }}
          formatter={(v: number, _n, item) => [
            `${signed(v)} (flow value ${item?.payload?.value?.toLocaleString()})`,
            "SHAP",
          ]}
        />
        <ReferenceLine x={0} stroke="var(--input)" />
        <Bar dataKey="shap" radius={3} isAnimationActive={false}>
          {data.map((d) => (
            <Cell key={d.feature} fill={d.shap >= 0 ? ATTACK : BENIGN} />
          ))}
          <LabelList
            dataKey="shap"
            position="right"
            formatter={signed}
            style={{ fontSize: 12, fill: "var(--muted-foreground)" }}
          />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Same shape as the loaded panel, so nothing jumps when the values arrive. */
function Placeholder() {
  return (
    <div className="flex flex-col gap-6 px-6 pb-6">
      <p role="status" className="text-muted-foreground text-sm">
        Working out the explanations. The first time can take about 20 seconds.
      </p>
      <div aria-hidden className="flex animate-pulse flex-col gap-4 motion-reduce:animate-none">
        {[80, 62, 48, 40, 30, 24, 18, 12].map((w) => (
          <div key={w} className="grid grid-cols-[9rem_1fr] gap-4">
            <div className="bg-muted h-4 rounded" />
            <div className="bg-muted h-4 rounded" style={{ width: `${w}%` }} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function XaiDrawer({ className }: { className?: string }) {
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
        <Button variant="outline" className={className}>
          <ScanSearch />
          Inspect flagged traffic
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto sm:max-w-xl">
        <SheetHeader className="p-6 pr-16">
          <SheetTitle className="text-lg">Why traffic was flagged</SheetTitle>
          <SheetDescription>
            One test flow per traffic type that the latest global model flagged, false alarms
            included. Bars are SHAP values: red, to the right, pushed the model toward attack;
            the rest, to the left, toward benign.
          </SheetDescription>
        </SheetHeader>

        {!flows && !error && <Placeholder />}
        {error && (
          <p role="alert" className="px-6 py-6 text-sm">
            {error}
          </p>
        )}
        {flows?.length === 0 && (
          <p className="text-muted-foreground px-6 py-6 text-sm">
            The latest model flagged nothing in the test split.
          </p>
        )}

        {selected && (
          <>
            <div className="border-b px-6 pb-6">
              <h3 className="mb-4 font-semibold">
                Flow <span className="font-mono">{selected.id}</span>, {(selected.confidence * 100).toFixed(1)}% sure it is an attack
              </h3>
              <AttributionChart flow={selected} />
            </div>
            <div className="px-4 pt-4 pb-6">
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
                      className="cursor-pointer transition-colors duration-150"
                    >
                      <TableCell className="font-mono text-xs">
                        <button type="button" aria-pressed={f === selected} className="focus-visible:ring-ring rounded text-left outline-none focus-visible:ring-2">
                          {f.id}
                          <span className="text-muted-foreground block">port {f.dst_port}</span>
                        </button>
                      </TableCell>
                      <TableCell>
                        <Badge variant={f.false_alarm ? "secondary" : "outline"}>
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
