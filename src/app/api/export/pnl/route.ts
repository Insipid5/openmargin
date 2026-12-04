import { NextResponse, type NextRequest } from "next/server";
import { brand } from "@/config/brand";
import { PNL_FORMATS, pnlCsvRows, pnlMonth, type PnlFormat } from "@/lib/api/cost-rules";
import { isSignedIn } from "@/lib/auth";
import { toCsv } from "@/lib/csv";

export const dynamic = "force-dynamic";

/** Monthly P&L as CSV for a signed-in browser: ?month=YYYY-MM&format=plain|quickbooks|xero (API tokens: /api/v1/pnl). */
export async function GET(req: NextRequest) {
  if (!(await isSignedIn())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const p = req.nextUrl.searchParams;
  const format = (PNL_FORMATS as readonly string[]).includes(p.get("format") ?? "") ? (p.get("format") as PnlFormat) : "plain";
  try {
    const month = await pnlMonth(p.get("month"));
    const { rows } = await pnlCsvRows(month, format, p.get("taxRate") ?? undefined);
    return new NextResponse(toCsv(rows), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Cache-Control": "no-store",
        "Content-Disposition": `attachment; filename="${brand.slug}-pnl-${month}-${format}.csv"`,
      },
    });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Invalid request" }, { status: 400 });
  }
}
