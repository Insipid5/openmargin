import { NextResponse } from "next/server";
import { brand } from "@/config/brand";
import { isSignedIn } from "@/lib/auth";
import { costRulesOverview } from "@/lib/cost-rules-data";
import { toCsv } from "@/lib/csv";
import { storeToday } from "@/lib/data";
import { RATE_CSV_HEADER, rateCsvRow } from "@/lib/metrics/cost-rules";

export const dynamic = "force-dynamic";

/** The shipping rules as a rate table CSV, in the format the rate import reads (re-importing it changes nothing). */
export async function GET() {
  if (!(await isSignedIn())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const [{ rules }, today] = await Promise.all([costRulesOverview(), storeToday()]);
  const rows = [[...RATE_CSV_HEADER], ...rules.filter((r) => r.kind === "shipping").map(rateCsvRow)];
  return new NextResponse(toCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Disposition": `attachment; filename="${brand.slug}-shipping-rates-${today}.csv"`,
    },
  });
}
