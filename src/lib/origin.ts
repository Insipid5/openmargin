import "server-only";
import { headers } from "next/headers";

/** This app's address as the browser sees it, for links shown or emailed (invitations, API examples). */
export async function requestOrigin(): Promise<string> {
  const h = await headers();
  const proto = h.get("x-forwarded-proto")?.split(",")[0]?.trim() ?? "http";
  const host = h.get("x-forwarded-host")?.split(",")[0]?.trim() ?? h.get("host") ?? "localhost:3000";
  return `${proto === "https" ? "https" : "http"}://${host}`;
}
