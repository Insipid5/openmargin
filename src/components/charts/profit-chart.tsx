"use client";

import { useId } from "react";
import { Bar, CartesianGrid, Cell, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useChartStyle } from "@/components/theme/theme-provider";
import type { DayPoint } from "@/lib/metrics/types";
import { money, moneyCompact, shortDay } from "@/lib/format";
import { LegendItem, TooltipCard } from "./chart-tooltip";

const tick = { fill: "var(--chart-axis)", fontSize: 11 };

/** Daily net profit (bars, loss days in the loss colour) with ad spend (line) on one money axis. */
export function ProfitChart({ data, currency }: { data: DayPoint[]; currency: string }) {
  const style = useChartStyle();
  const dense = data.length > 45;
  const r = style.barRadius;
  const gid = `pg${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const profitFill = style.profitGradient ? `url(#${gid})` : "var(--chart-profit)";
  return (
    <div className="chart-spend">
      <div className="mb-3 flex flex-wrap items-center gap-4 px-5">
        <LegendItem color="var(--chart-profit)" label="Net profit" />
        {data.some((d) => d.netProfit < 0) ? <LegendItem color="var(--chart-loss)" label="Loss day" /> : null}
        <LegendItem color="var(--chart-spend)" label="Ad spend" shape="line" />
      </div>
      <div className="h-[260px] w-full" role="img" aria-label="Daily net profit and ad spend chart">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 4, right: 16, bottom: 0, left: 0 }} barCategoryGap={dense ? 1 : style.barGap}>
            {style.profitGradient ? (
              <defs>
                <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="var(--chart-profit-hi)" />
                  <stop offset="1" stopColor="var(--chart-profit)" />
                </linearGradient>
              </defs>
            ) : null}
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" strokeDasharray="2 4" />
            <XAxis dataKey="day" tickFormatter={(d: string) => shortDay(d).toUpperCase()} tickLine={false} axisLine={false} tick={tick} minTickGap={32} tickMargin={8} />
            <YAxis tickFormatter={(v: number) => moneyCompact(v, currency)} tickLine={false} axisLine={false} tick={tick} width={58} />
            <ReferenceLine y={0} stroke="var(--chart-ink)" strokeOpacity={0.5} />
            <Tooltip
              cursor={{ fill: "var(--surface-2)", opacity: 0.8 }}
              content={({ active, payload }) => {
                const p = active ? (payload?.[0]?.payload as DayPoint | undefined) : undefined;
                if (!p) return null;
                return (
                  <TooltipCard
                    title={shortDay(p.day, true)}
                    rows={[
                      { label: "Net profit", value: money(p.netProfit, currency), color: p.netProfit >= 0 ? "var(--chart-profit)" : "var(--chart-loss)" },
                      { label: "Ad spend", value: money(p.adSpend, currency), color: "var(--chart-spend)" },
                      { label: "Net revenue", value: money(p.netRevenue, currency) },
                      { label: "Orders", value: String(p.orders) },
                    ]}
                  />
                );
              }}
            />
            <Bar dataKey="netProfit" radius={[r, r, r, r]} maxBarSize={26} isAnimationActive={false}>
              {data.map((d) => (
                <Cell key={d.day} fill={d.netProfit >= 0 ? profitFill : "var(--chart-loss)"} />
              ))}
            </Bar>
            <Line
              dataKey="adSpend"
              type={style.curve}
              stroke="var(--chart-spend)"
              strokeWidth={style.spendWidth}
              dot={false}
              activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--surface)" }}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
