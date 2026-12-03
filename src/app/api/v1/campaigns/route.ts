import type { NextRequest } from "next/server";
import { json, queryObject, withApiAuth } from "@/lib/api/route";
import { apiRange, campaignsReport } from "@/lib/api/service";

export const dynamic = "force-dynamic";

/** Campaigns, ad sets or ads (?level=) for Meta and manual channels (?channel=). See docs/api.md. */
export async function GET(req: NextRequest) {
  return withApiAuth(req, {}, async () => {
    const q = queryObject(req);
    return json(await campaignsReport(await apiRange(q), { level: q.level as "campaign" | undefined, channel: q.channel as "all" | undefined }));
  });
}
