import type { NextRequest } from "next/server";
import { json, queryObject, withApiAuth } from "@/lib/api/route";
import { apiRange, profitSummary } from "@/lib/api/service";

export const dynamic = "force-dynamic";

/** Net profit summary for a range and the period before it. See docs/api.md. */
export async function GET(req: NextRequest) {
  return withApiAuth(req, {}, async () => json(await profitSummary(await apiRange(queryObject(req)))));
}
