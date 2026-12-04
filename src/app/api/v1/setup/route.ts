import type { NextRequest } from "next/server";
import { json, withApiAuth } from "@/lib/api/route";
import { setupReport } from "@/lib/api/v05";

export const dynamic = "force-dynamic";

/** The guided setup's checks, status per step and score. See docs/setup.md. */
export async function GET(req: NextRequest) {
  return withApiAuth(req, {}, async () => json(await setupReport()));
}
