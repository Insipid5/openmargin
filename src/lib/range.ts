import "server-only";
import { resolveRange } from "@/lib/metrics";
import { storeToday } from "@/lib/data";

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Reads ?range= / ?from=&to= from page search params, relative to the store's today. */
export async function rangeFromParams(searchParams: SearchParams) {
  const p = await searchParams;
  const today = await storeToday();
  return { ...resolveRange({ range: one(p.range), from: one(p.from), to: one(p.to) }, today), today };
}

export function param(p: Record<string, string | string[] | undefined>, name: string): string | undefined {
  return one(p[name]);
}
