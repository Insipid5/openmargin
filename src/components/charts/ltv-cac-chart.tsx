"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { money, moneyCompact, monthLabel, multiple } from "@/lib/format";
import { useChartStyle } from "@/components/theme/theme-provider";
import { LegendItem, TooltipCard } from "./chart-tooltip";

export interface LtvCacDatum {
  cohort: string;
  ltv30: number | null;
  ltv90: number | null;
  cac: number | null;
}

export function LtvCacChart({ data, currency }: { data: LtvCacDatum[]; currency: string }) {
  const rr = useChartStyle().barRadius;
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-4 px-5">
        <LegendItem color="var(--chart-spend)" label="Acquisition cost (CAC)" />
        <LegendItem color="var(--chart-profit)" label="Revenue per customer, first 30 days" />
      </div>
      <div className="h-[260px] w-full" role="img" aria-label="CAC compared with 30-day LTV by cohort month">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 4, right: 20, bottom: 0, left: 4 }} barGap={3} barCategoryGap="30%">
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
            <XAxis
              dataKey="cohort"
              tickFormatter={(m: string) => monthLabel(m).replace(/ \d{4}$/, "")}
              tickLine={false}
              axisLine={false}
              tick={{ fill: "var(--chart-axis)", fontSize: 11 }}
              tickMargin={8}
            />
            <YAxis tickFormatter={(v: number) => moneyCompact(v, currency)} tickLine={false} axisLine={false} tick={{ fill: "var(--chart-axis)", fontSize: 11 }} width={52} />
            <Tooltip
              cursor={{ fill: "var(--surface-2)", opacity: 0.7 }}
              content={({ active, payload }) => {
                const d = active ? (payload?.[0]?.payload as LtvCacDatum | undefined) : undefined;
                if (!d) return null;
                return (
                  <TooltipCard
                    title={`${monthLabel(d.cohort)} cohort`}
                    rows={[
                      { label: "CAC", value: money(d.cac, currency), color: "var(--chart-spend)" },
                      { label: "Revenue, 30 days", value: money(d.ltv30, currency), color: "var(--chart-profit)" },
                      { label: "Revenue, 90 days", value: d.ltv90 === null ? "not yet" : money(d.ltv90, currency) },
                      { label: "Revenue:CAC (90d)", value: d.ltv90 && d.cac ? multiple(d.ltv90 / d.cac) : "—" },
                    ]}
                  />
                );
              }}
            />
            <Bar dataKey="cac" fill="var(--chart-spend)" radius={[rr, rr, 0, 0]} maxBarSize={28} isAnimationActive={false} />
            <Bar dataKey="ltv30" fill="var(--chart-profit)" radius={[rr, rr, 0, 0]} maxBarSize={28} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
