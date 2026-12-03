import type { NextRequest } from "next/server";
import { json, withApiAuth } from "@/lib/api/route";
import { storesReport } from "@/lib/api/service";

export const dynamic = "force-dynamic";

/** The stores this token or session may read, and the default one. Other endpoints take ?store=<id>. */
export async function GET(req: NextRequest) {
  return withApiAuth(req, {}, async () => json(await storesReport()));
}
