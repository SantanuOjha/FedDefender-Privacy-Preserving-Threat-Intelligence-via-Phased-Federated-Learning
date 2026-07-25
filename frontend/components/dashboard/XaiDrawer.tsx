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
import { cn } from "@/lib/utils";
import { SAMPLE_FLAGGED_LOGS, type FlaggedLog } from "@/lib/sample-flags";

const MALICIOUS = "#f43f5e"; // pushes toward "malicious"
const BENIGN = "#2dd4bf"; // pushes toward "benign"

function AttributionChart({ log }: { log: FlaggedLog }) {
  // Largest-magnitude drivers first — that's what an analyst reads top-down.
  const data = [...log.attributions].sort((a, b) => Math.abs(b.shap) - Math.abs(a.shap));
  return (
    <ResponsiveContainer width="100%" height={data.length * 34 + 24}>
      <BarChart
        data={data}
        layout="vertical"
        margin={{ top: 4, right: 40, left: 8, bottom: 4 }}
      >
        <XAxis type="number" hide domain={["dataMin", "dataMax"]} />
        <YAxis
          type="category"
          dataKey="feature"
          width={150}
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
          formatter={(v: number, _n, item) => [
            `${v > 0 ? "+" : ""}${v.toFixed(2)} · ${item?.payload?.value}`,
            "SHAP",
          ]}
        />
        <ReferenceLine x={0} stroke="oklch(1 0 0 / 25%)" />
        <Bar dataKey="shap" radius={3}>
          {data.map((d, i) => (
            <Cell key={i} fill={d.shap >= 0 ? MALICIOUS : BENIGN} />
          ))}
          <LabelList
            dataKey="shap"
            position="right"
            formatter={(v: number) => (v > 0 ? `+${v.toFixed(2)}` : v.toFixed(2))}
            style={{ fontSize: 10, fill: "oklch(0.704 0.04 256.788)" }}
          />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

export function XaiDrawer({ logs = SAMPLE_FLAGGED_LOGS }: { logs?: FlaggedLog[] }) {
  const [selectedId, setSelectedId] = React.useState(logs[0]?.id);
  const selected = logs.find((l) => l.id === selectedId) ?? logs[0];

  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="outline" size="sm">
          <ScanSearch />
          Inspect Flagged Logs
          <Badge variant="destructive" className="ml-1">
            {logs.length}
          </Badge>
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>SHAP Diagnostics</SheetTitle>
          <SheetDescription>
            Feature attribution for flows the global model flagged. Red drivers push
            toward <span className="text-rose-400">malicious</span>, teal toward{" "}
            <span className="text-teal-400">benign</span>.
          </SheetDescription>
        </SheetHeader>

        <div className="px-4 pb-2">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Flow</TableHead>
                <TableHead>Attack</TableHead>
                <TableHead className="text-right">Conf.</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {logs.map((log) => (
                <TableRow
                  key={log.id}
                  onClick={() => setSelectedId(log.id)}
                  data-state={log.id === selected?.id ? "selected" : undefined}
                  className="cursor-pointer"
                >
                  <TableCell className="font-mono text-xs">
                    <div>{log.srcIp}</div>
                    <div className="text-muted-foreground">
                      :{log.dstPort} · {log.id}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={log.prediction === "malicious" ? "destructive" : "secondary"}
                    >
                      {log.attackType}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs">
                    {(log.confidence * 100).toFixed(1)}%
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        {selected && (
          <div className="border-t px-4 pt-4 pb-6">
            <div className="mb-3 flex items-baseline justify-between">
              <h3 className="text-sm font-semibold">
                Attribution · <span className="font-mono">{selected.id}</span>
              </h3>
              <span className="text-muted-foreground text-xs">{selected.timestamp}</span>
            </div>
            <AttributionChart log={selected} />
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
