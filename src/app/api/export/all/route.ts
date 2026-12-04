import { NextResponse } from "next/server";
import { isSignedIn } from "@/lib/auth";
import { buildFullExport } from "@/lib/switch/export";

export const dynamic = "force-dynamic";

/** Everything the current store holds as one ZIP of CSV files plus one JSON file (signed-in browser). See docs/switch.md. */
export async function GET() {
  if (!(await isSignedIn())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { fileName, data } = await buildFullExport();
  return new NextResponse(new Uint8Array(data), {
    headers: {
      "Content-Type": "application/zip",
      "Cache-Control": "no-store",
      "Content-Disposition": `attachment; filename="${fileName}"`,
    },
  });
}
