import type { NextRequest } from "next/server";
import { json, queryObject, withApiAuth } from "@/lib/api/route";
import { apiRange, productsReport } from "@/lib/api/service";

export const dynamic = "force-dynamic";

/** Profit, break-even ROAS and max CPA per product and variant. See docs/api.md. */
export async function GET(req: NextRequest) {
  return withApiAuth(req, {}, async () => json(await productsReport(await apiRange(queryObject(req)))));
}
