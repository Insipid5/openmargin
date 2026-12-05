import { NextResponse, type NextRequest } from "next/server";
import { brand } from "@/config/brand";
import { jsonError, withApiAuth } from "@/lib/api/route";
import { ERRORS, handleMcpBody } from "@/lib/mcp/protocol";
import { MCP_TOOLS } from "@/lib/mcp/tools";

export const dynamic = "force-dynamic";

const INFO = {
  name: brand.slug,
  version: "0.6.0",
  instructions:
    "Read-only profit data for one or more Shopify stores. Call list_stores first when a token can read several; pass store to the other tools. Money is in that store's currency. Ranges are 7, 30 or 90 days, or from/to dates. For questions about why profit moved, call explain_profit_change and use its numbers. For which channels or campaigns drove orders, call get_attribution (pixel data; say which model you used).",
};

/**
 * MCP over streamable HTTP (JSON responses, no server-sent stream). Every request needs
 * `Authorization: Bearer <API token>`; the public demo answers without one.
 */
export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  // Browsers send Origin; only this app's own pages may call it from a browser (DNS-rebinding guard).
  if (origin && origin !== req.nextUrl.origin) return jsonError(403, "Cross-origin requests are not allowed.");
  return withApiAuth(req, {}, async () => {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: ERRORS.parse, message: "Parse error" } }, { status: 400 });
    }
    const out = await handleMcpBody(body, MCP_TOOLS, INFO);
    if (out === null) return new NextResponse(null, { status: 202 });
    return NextResponse.json(out, { headers: { "Cache-Control": "no-store" } });
  });
}

/** No server-initiated stream: clients fall back to plain POST requests. */
export async function GET() {
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}

export async function DELETE() {
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}
