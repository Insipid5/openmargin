import type { NextRequest } from "next/server";
import { json, withApiAuth } from "@/lib/api/route";
import { todayReport } from "@/lib/api/v05";

export const dynamic = "force-dynamic";

/** The Today screen as JSON: yesterday, the month against the goal and the ad return needed today. See docs/today.md. */
export async function GET(req: NextRequest) {
  return withApiAuth(req, {}, async () => json(await todayReport()));
}
