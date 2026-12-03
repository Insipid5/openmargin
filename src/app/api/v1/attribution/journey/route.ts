import type { NextRequest } from "next/server";
import { json, withApiAuth } from "@/lib/api/route";
import { orderJourneyApi } from "@/lib/api/service";

export const dynamic = "force-dynamic";

/** The pixel journey of one order (?order=<id or name>). See docs/api.md. */
export async function GET(req: NextRequest) {
  return withApiAuth(req, {}, async () => json(await orderJourneyApi(req.nextUrl.searchParams.get("order") ?? "")));
}
