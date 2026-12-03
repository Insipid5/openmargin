import { NextResponse } from "next/server";
import { brand } from "@/config/brand";
import { isSignedIn } from "@/lib/auth";
import { toCsv } from "@/lib/csv";
import { listCostLedger, storeToday } from "@/lib/data";
import { COGS_CSV_HEADER } from "@/lib/metrics";

export const dynamic = "force-dynamic";

/**
 * The COGS ledger as CSV: every entry, plus one blank-cost row per variant dated today
 * as a template (fill in unit_cost to add a new entry; blank rows are skipped on import).
 */
export async function GET() {
  if (!(await isSignedIn())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const [variants, today] = await Promise.all([listCostLedger(), storeToday()]);
  const rows: unknown[][] = [[...COGS_CSV_HEADER]];
  for (const v of variants) {
    const variant = v.title === "Default Title" ? "" : v.title;
    for (const e of [...v.entries].reverse()) rows.push([v.id, v.sku ?? "", v.productTitle, variant, e.effectiveFrom, e.unitCost]);
    if (!v.entries.some((e) => e.effectiveFrom === today)) rows.push([v.id, v.sku ?? "", v.productTitle, variant, today, ""]);
  }
  return new NextResponse(toCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Disposition": `attachment; filename="${brand.slug}-cogs-ledger-${today}.csv"`,
    },
  });
}
