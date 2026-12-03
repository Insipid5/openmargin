import type { NextRequest } from "next/server";
import { getDb } from "@/db";
import { env } from "@/lib/env";
import { clientKey } from "@/lib/login-throttle";
import { handlePixelRequest, pixelLimits, serverPixelLimits } from "@/lib/pixel/ingest";

export const dynamic = "force-dynamic";

const limits = serverPixelLimits(() => pixelLimits(env.pixelAddressLimit, env.pixelStoreLimit, undefined, env.pixelVisitorLimit, env.pixelDailyCap));

/** Reads at most `max` bytes of the body; null when there is more. */
async function readCapped(req: NextRequest, max: number): Promise<string | null> {
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function handle(req: NextRequest) {
  const len = req.headers.get("content-length");
  const res = await handlePixelRequest(
    await getDb(),
    {
      method: req.method,
      key: req.nextUrl.searchParams.get("k"),
      origin: req.headers.get("origin"),
      referer: req.headers.get("referer"),
      address: clientKey(req.headers),
      userAgent: req.headers.get("user-agent"),
      contentLength: len && /^\d+$/.test(len) ? Number(len) : null,
      readBody: (max) => readCapped(req, max),
    },
    limits,
    { demo: env.demo },
  );
  return new Response(res.body, { status: res.status, headers: res.headers });
}

/** Events from the Shopify custom pixel. See docs/pixel.md. */
export const POST = handle;
export const OPTIONS = handle;
