import type { NextRequest } from "next/server";
import { getDb } from "@/db";
import { adIngestLimits, handleAdIngestRequest, serverAdIngestLimits } from "@/lib/ads-ingest/ingest";
import { env } from "@/lib/env";
import { clientKey } from "@/lib/login-throttle";
import { readCapped } from "@/lib/read-capped";

export const dynamic = "force-dynamic";

const limits = serverAdIngestLimits(() => adIngestLimits(env.adIngestAddressLimit, env.adIngestStoreLimit));

async function handle(req: NextRequest) {
  const len = req.headers.get("content-length");
  const res = await handleAdIngestRequest(
    await getDb(),
    {
      method: req.method,
      key: req.nextUrl.searchParams.get("k"),
      address: clientKey(req.headers),
      contentType: req.headers.get("content-type"),
      contentLength: len && /^\d+$/.test(len) ? Number(len) : null,
      readBody: (max) => readCapped(req, max),
    },
    limits,
    { demo: env.demo },
  );
  return new Response(res.body, { status: res.status, headers: res.headers });
}

/** Daily campaign spend from the generated Google Ads Script (beta). See docs/google-tiktok.md. */
export const POST = handle;
export const GET = handle;
