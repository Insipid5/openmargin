"use client";

import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { multiple } from "@/lib/format";
import { useChartStyle } from "@/components/theme/theme-provider";
import { LegendItem, TooltipCard } from "./chart-tooltip";
import { useNarrow } from "./use-narrow";

export interface RoasDatum {
  name: string;
  metaRoas: number | null;
  adjustedRoas: number | null;
}

/** Meta-reported vs revenue-adjusted ROAS per campaign, with the break-even line. */
export function RoasChart({ data, breakEven }: { data: RoasDatum[]; breakEven: number | null }) {
  const rr = useChartStyle().barRadius;
  const narrow = useNarrow();
  const height = Math.max(160, data.length * 44 + 30);
  const max = narrow ? 16 : 34;
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-4 px-5">
        <LegendItem color="var(--chart-neutral)" label="Meta-reported ROAS" />
        <LegendItem color="var(--chart-profit)" label="Capped at store revenue" />
        {breakEven ? <LegendItem color="var(--chart-loss)" label="Capped, below break-even" /> : null}
        {breakEven ? <LegendItem color="var(--chart-ink)" label={`Break-even ${multiple(breakEven)}`} shape="line" /> : null}
      </div>
      <div style={{ height }} className="w-full" role="img" aria-label="ROAS by campaign">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ top: 4, right: narrow ? 12 : 24, bottom: 0, left: narrow ? 0 : 8 }} barGap={2} barCategoryGap="28%">
            <CartesianGrid horizontal={false} stroke="var(--chart-grid)" />
            <XAxis type="number" tickFormatter={(v: number) => `${v}×`} tickLine={false} axisLine={false} tick={{ fill: "var(--chart-axis)", fontSize: 11 }} />
            <YAxis
              type="category"
              dataKey="name"
              width={narrow ? 112 : 236}
              tickLine={false}
              axisLine={false}
              tick={{ fill: "var(--fg-2)", fontSize: 12, fontFamily: "var(--font-ui)" }}
              tickFormatter={(v: string) => (v.length > max ? `${v.slice(0, max - 1)}…` : v)}
            />
            <Tooltip
              cursor={{ fill: "var(--surface-2)", opacity: 0.7 }}
              content={({ active, payload }) => {
                const d = active ? (payload?.[0]?.payload as RoasDatum | undefined) : undefined;
                if (!d) return null;
                return (
                  <TooltipCard
                    title={d.name}
                    rows={[
                      { label: "Meta-reported", value: multiple(d.metaRoas), color: "var(--chart-neutral)" },
                      { label: "Capped", value: multiple(d.adjustedRoas), color: "var(--chart-profit)" },
                    ]}
                  />
                );
              }}
            />
            {breakEven ? <ReferenceLine x={breakEven} stroke="var(--chart-ink)" strokeDasharray="4 3" strokeWidth={1.5} /> : null}
            <Bar dataKey="metaRoas" fill="var(--chart-neutral)" radius={[0, rr, rr, 0]} maxBarSize={12} isAnimationActive={false} />
            <Bar dataKey="adjustedRoas" fill="var(--chart-profit)" radius={[0, rr, rr, 0]} maxBarSize={12} isAnimationActive={false}>
              {data.map((d) => (
                <Cell key={d.name} fill={breakEven && d.adjustedRoas !== null && d.adjustedRoas < breakEven ? "var(--chart-loss)" : "var(--chart-profit)"} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
