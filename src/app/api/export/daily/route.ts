import { NextResponse, type NextRequest } from "next/server";
import { brand } from "@/config/brand";
import { DAILY_COLUMNS, dailyRows } from "@/lib/api/service";
import { isSignedIn } from "@/lib/auth";
import { toCsv } from "@/lib/csv";
import { storeToday } from "@/lib/data";
import { resolveRange } from "@/lib/metrics";

export const dynamic = "force-dynamic";

/** Daily P&L as CSV: /api/export/daily?range=30 or ?from=…&to=… (signed-in browser; API tokens use /api/v1/daily.csv). */
export async function GET(req: NextRequest) {
  if (!(await isSignedIn())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const p = req.nextUrl.searchParams;
  const range = resolveRange({ range: p.get("range") ?? undefined, from: p.get("from") ?? undefined, to: p.get("to") ?? undefined }, await storeToday());
  const { rows } = await dailyRows(range);
  const csv = toCsv([DAILY_COLUMNS.map(([, label]) => label), ...rows.map((r) => DAILY_COLUMNS.map(([key]) => r[key]))]);
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Disposition": `attachment; filename="${brand.slug}-daily-pnl-${range.from}-to-${range.to}.csv"`,
    },
  });
}
