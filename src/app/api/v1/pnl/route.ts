import { NextResponse, type NextRequest } from "next/server";
import { json, queryObject, withApiAuth } from "@/lib/api/route";
import { PNL_FORMATS, pnlApi, pnlCsvRows, pnlMonth, type PnlFormat } from "@/lib/api/cost-rules";
import { toCsv } from "@/lib/csv";

export const dynamic = "force-dynamic";

/**
 * One month's P&L: JSON, or with ?format=plain|quickbooks|xero a CSV (the token may then come as
 * ?token= for spreadsheets). ?month=YYYY-MM, default the last complete month. See docs/cost-rules.md.
 */
export async function GET(req: NextRequest) {
  const q = queryObject(req);
  const format = (PNL_FORMATS as readonly string[]).includes(q.format ?? "") ? (q.format as PnlFormat) : null;
  return withApiAuth(req, { allowQueryToken: Boolean(format) }, async () => {
    const month = await pnlMonth(q.month);
    if (!format) return json(await pnlApi(month));
    const { rows } = await pnlCsvRows(month, format, q.taxRate);
    return new NextResponse(toCsv(rows), { headers: { "Content-Type": "text/csv; charset=utf-8", "Cache-Control": "no-store" } });
  });
}
