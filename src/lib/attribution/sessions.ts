/*
 * Sessions from pixel events. A visitor's events are cut into sessions after 30 minutes
 * without an event, and whenever an event arrives with a different source (new UTM
 * parameters, an ad click id or an outside referrer), as analytics tools do. Each session
 * is one touchpoint; its channel and campaign come from its first event.
 */
import { classifyChannel, type Channel } from "./channels";

export const SESSION_GAP_MS = 30 * 60_000;

export interface TouchEvent {
  /** Epoch milliseconds. */
  at: number;
  name: string;
  path?: string | null;
  referrerHost?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmContent?: string | null;
  utmTerm?: string | null;
  clickId?: string | null;
}

export interface Session {
  start: number;
  end: number;
  channel: Channel;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmContent: string | null;
  referrerHost: string | null;
  clickId: string | null;
  landingPath: string | null;
  events: TouchEvent[];
}

const carriesSource = (e: TouchEvent) => Boolean(e.utmSource || e.utmMedium || e.utmCampaign || e.clickId || e.referrerHost);

function signature(e: TouchEvent): string {
  return [classifyChannel(e), e.utmSource ?? "", e.utmMedium ?? "", e.utmCampaign ?? "", e.utmContent ?? ""].map((x) => x.toLowerCase()).join("|");
}

function open(e: TouchEvent): Session {
  return {
    start: e.at,
    end: e.at,
    channel: classifyChannel(e),
    utmSource: e.utmSource ?? null,
    utmMedium: e.utmMedium ?? null,
    utmCampaign: e.utmCampaign ?? null,
    utmContent: e.utmContent ?? null,
    referrerHost: e.referrerHost ?? null,
    clickId: e.clickId ?? null,
    landingPath: e.path ?? null,
    events: [e],
  };
}

/** One visitor's events (any order) as sessions, oldest first. */
export function sessionise(events: readonly TouchEvent[], gapMs = SESSION_GAP_MS): Session[] {
  const sorted = [...events].sort((a, b) => a.at - b.at);
  const sessions: Session[] = [];
  let cur: Session | null = null;
  let curSig = "";
  for (const e of sorted) {
    const newSource = carriesSource(e) && signature(e) !== curSig;
    if (!cur || e.at - cur.end > gapMs || newSource) {
      cur = open(e);
      curSig = signature(e);
      sessions.push(cur);
      continue;
    }
    cur.end = e.at;
    cur.events.push(e);
  }
  return sessions;
}

/** The sessions that count for a conversion at `conversionAt`: started at or before it and within the lookback window. */
export function touchpointsFor(sessions: readonly Session[], conversionAt: number, lookbackDays: number): Session[] {
  const from = conversionAt - lookbackDays * 86_400_000;
  return sessions.filter((s) => s.start <= conversionAt && s.start >= from);
}
