import type { NextRequest } from "next/server";
import { json, queryObject, withApiAuth } from "@/lib/api/route";
import { apiRange, dailyPnl } from "@/lib/api/service";

export const dynamic = "force-dynamic";

/** Daily P&L rows. See docs/api.md. */
export async function GET(req: NextRequest) {
  return withApiAuth(req, {}, async () => json(await dailyPnl(await apiRange(queryObject(req)))));
}
