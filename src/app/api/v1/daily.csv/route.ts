import { NextResponse, type NextRequest } from "next/server";
import { queryObject, withApiAuth } from "@/lib/api/route";
import { apiRange, DAILY_COLUMNS, dailyRows } from "@/lib/api/service";
import { toCsv } from "@/lib/csv";

export const dynamic = "force-dynamic";

/**
 * Daily P&L as CSV for spreadsheets. Accepts the token as ?token= because Google
 * Sheets' IMPORTDATA cannot send headers: =IMPORTDATA("https://…/api/v1/daily.csv?range=30&token=om_…")
 */
export async function GET(req: NextRequest) {
  return withApiAuth(req, { allowQueryToken: true }, async () => {
    const range = await apiRange(queryObject(req));
    const { rows } = await dailyRows(range);
    const csv = toCsv([DAILY_COLUMNS.map(([, label]) => label), ...rows.map((r) => DAILY_COLUMNS.map(([key]) => r[key]))]);
    return new NextResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Cache-Control": "no-store" } });
  });
}
