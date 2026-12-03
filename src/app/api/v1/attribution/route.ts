import type { NextRequest } from "next/server";
import { json, queryObject, withApiAuth } from "@/lib/api/route";
import { apiRange, attributionApi } from "@/lib/api/service";

export const dynamic = "force-dynamic";

/** Pixel attribution per channel and campaign (?model=, ?lookback=). See docs/api.md. */
export async function GET(req: NextRequest) {
  return withApiAuth(req, {}, async () => {
    const q = queryObject(req);
    return json(await attributionApi(await apiRange(q), { model: q.model, lookback: q.lookback }));
  });
}
