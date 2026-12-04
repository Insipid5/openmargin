import type { NextRequest } from "next/server";
import { json, withApiAuth } from "@/lib/api/route";
import { costRulesApi } from "@/lib/api/cost-rules";

export const dynamic = "force-dynamic";

/** Cost rules, expenses and the last 30 days' unmatched orders. See docs/api.md and docs/cost-rules.md. */
export async function GET(req: NextRequest) {
  return withApiAuth(req, {}, async () => json(await costRulesApi()));
}
