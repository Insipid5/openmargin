import type { NextRequest } from "next/server";
import { json, withApiAuth } from "@/lib/api/route";
import { cohortsReport } from "@/lib/api/service";

export const dynamic = "force-dynamic";

/** Customer cohorts by first-order month. See docs/api.md. */
export async function GET(req: NextRequest) {
  return withApiAuth(req, {}, async () => json(await cohortsReport()));
}
