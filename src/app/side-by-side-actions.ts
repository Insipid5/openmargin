"use server";

import { z } from "zod";
import { isDemo, requireViewer } from "@/lib/auth";
import { storeToday } from "@/lib/data";
import { addDays } from "@/lib/metrics/dates";
import { METRICS } from "@/lib/side-by-side/compare";
import { ourDays, runSideBySide, type SideBySideResult } from "@/lib/side-by-side/data";

const MAX_CHARS = 2_000_000;

const columnKeys = ["date", ...METRICS.map((m) => m.id)] as const;

const schema = z.object({
  text: z.string().min(1, "The file is empty.").max(MAX_CHARS, "The file is larger than 2 MB. Export fewer days."),
  map: z.record(z.enum(columnKeys), z.string().max(200)).optional(),
  dateOrder: z.enum(["dmy", "mdy"]).optional(),
  tolerancePct: z.number().min(0).max(0.5).optional(),
});

export type SideBySideState = { result?: SideBySideResult; error?: string };

/** Compares a daily export from another tool with OpenMargin's numbers. Reads only; writes nothing. */
export async function compareSideBySideAction(payload: unknown): Promise<SideBySideState> {
  try {
    await requireViewer();
    const input = schema.parse(payload);
    const result = await runSideBySide({
      text: input.text,
      map: input.map,
      dateOrder: input.dateOrder,
      tolerance: input.tolerancePct === undefined ? undefined : { pct: input.tolerancePct, abs: 1 },
    });
    return { result };
  } catch (err) {
    return { error: err instanceof z.ZodError ? (err.issues[0]?.message ?? "Invalid input") : err instanceof Error ? err.message : "Something went wrong." };
  }
}

/**
 * Demo only: the last three weeks of the demo store in the shape of Shopify's "Total sales over time"
 * report, so the comparison can be tried without another tool. Real stores export their own file.
 */
export async function sampleSideBySideAction(): Promise<{ text?: string; error?: string }> {
  try {
    await requireViewer();
    if (!isDemo()) return { error: "The sample file is only for the demo. Export a daily report from your current tool." };
    const today = await storeToday();
    const { days } = await ourDays(addDays(today, -21), addDays(today, -1));
    const head = ["Day", "Orders", "Gross sales", "Discounts", "Returns", "Net sales", "Shipping charges", "Taxes", "Total sales"];
    const f = (n: number) => n.toFixed(2);
    const lines = days.map((d) => [d.date, String(d.orders), f(d.grossSales), f(-d.discounts), f(-d.refunds), f(d.netSales), f(d.shippingRevenue), f(d.taxes), f(d.totalSales)].join(","));
    return { text: [head.join(","), ...lines].join("\n") };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Something went wrong." };
  }
}
