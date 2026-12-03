/*
 * Channel classification for pixel touchpoints: from UTM parameters, the ad click id the
 * landing URL carried, and the referring host. Pure functions; see docs/pixel.md for the table.
 */
import type { AdChannel } from "@/lib/metrics/types";

export const CHANNELS = [
  "meta",
  "google",
  "tiktok",
  "bing",
  "pinterest",
  "paid_other",
  "email",
  "sms",
  "affiliate",
  "ai",
  "organic_search",
  "organic_social",
  "referral",
  "direct",
] as const;
export type Channel = (typeof CHANNELS)[number];

export const CHANNEL_NAMES: Record<Channel, string> = {
  meta: "Meta ads",
  google: "Google Ads",
  tiktok: "TikTok ads",
  bing: "Microsoft Ads",
  pinterest: "Pinterest ads",
  paid_other: "Other paid",
  email: "Email",
  sms: "SMS",
  affiliate: "Affiliates",
  ai: "AI assistants",
  organic_search: "Organic search",
  organic_social: "Organic social",
  referral: "Referral",
  direct: "Direct",
};

/** Which ad-spend channel pays for a pixel channel (for ROAS and profit). Unpaid channels have none. */
export const SPEND_CHANNEL: Partial<Record<Channel, AdChannel>> = {
  meta: "meta",
  google: "google",
  tiktok: "tiktok",
  bing: "bing",
  pinterest: "pinterest",
  paid_other: "other",
};

export const CLICK_IDS = ["fbclid", "gclid", "ttclid", "msclkid"] as const;
export type ClickId = (typeof CLICK_IDS)[number];

export interface TouchSource {
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  clickId?: string | null;
  /** External referrer host; internal and payment hosts are already removed at ingest. */
  referrerHost?: string | null;
}

const PAID_MEDIUMS = new Set([
  "cpc",
  "ppc",
  "paid",
  "paidsocial",
  "paid_social",
  "paid-social",
  "social_paid",
  "paidsearch",
  "paid_search",
  "paid-search",
  "sem",
  "cpm",
  "cpv",
  "cpa",
  "display",
  "ads",
  "ad",
  "banner",
  "retargeting",
  "video",
  "shopping",
]);
const ORGANIC_MEDIUMS = new Set(["social", "organic", "organic_social", "social-organic", "social_organic", "bio", "profile", "post", "story", "reel"]);
const EMAIL_MEDIUMS = new Set(["email", "e-mail", "e_mail", "newsletter", "mail"]);
const EMAIL_SOURCES = new Set([
  "klaviyo",
  "mailchimp",
  "omnisend",
  "newsletter",
  "email",
  "sendinblue",
  "brevo",
  "drip",
  "convertkit",
  "kit",
  "shopify_email",
  "shopify-email",
  "privy",
  "activecampaign",
  "mailerlite",
]);
const SMS_SOURCES = new Set(["sms", "postscript", "attentive", "smsbump", "yotpo_sms", "textmagic"]);
const AFFILIATE_MEDIUMS = new Set(["affiliate", "affiliates", "partner", "partnership", "influencer", "creator", "ambassador"]);

const PLATFORM_SOURCES: [Channel, RegExp][] = [
  ["meta", /^(facebook|fb|instagram|ig|meta|messenger|an|audience_network|threads)(\.com)?$/],
  ["google", /^(google|adwords|googleads|google_ads|google-ads|youtube|gdn)(\.com)?$/],
  ["tiktok", /^(tiktok|tik_tok|tt)(\.com)?$/],
  ["bing", /^(bing|microsoft|msads|microsoft_ads)(\.com)?$/],
  ["pinterest", /^(pinterest|pin)(\.com)?$/],
];

const AI_HOSTS = /(^|\.)(chatgpt\.com|chat\.openai\.com|perplexity\.ai|gemini\.google\.com|copilot\.microsoft\.com|claude\.ai|you\.com|meta\.ai)$/;
const AI_SOURCES = /^(chatgpt(\.com)?|openai|perplexity(\.ai)?|gemini|copilot|claude(\.ai)?)$/;
const SEARCH_HOSTS = /(^|\.)(google|bing|duckduckgo|yahoo|ecosia|baidu|yandex|naver|seznam|qwant|startpage|ask|aol)\.[a-z.]+$|(^|\.)search\.brave\.com$/;
const SOCIAL_HOSTS =
  /(^|\.)(facebook\.com|fb\.com|fb\.me|instagram\.com|t\.co|twitter\.com|x\.com|tiktok\.com|pinterest\.[a-z.]+|pin\.it|reddit\.com|linkedin\.com|lnkd\.in|youtube\.com|youtu\.be|threads\.net|snapchat\.com|bsky\.app|tumblr\.com|quora\.com)$/;
const WEBMAIL_HOSTS = /^(mail\.google\.com|outlook\.live\.com|outlook\.office\.com|outlook\.office365\.com|mail\.yahoo\.com|mail\.proton\.me|mail\.aol\.com|webmail\.[a-z.]+)$/;

const norm = (v: string | null | undefined) => (v ?? "").trim().toLowerCase();

/** The channel of one touchpoint. */
export function classifyChannel(src: TouchSource): Channel {
  const source = norm(src.utmSource);
  const medium = norm(src.utmMedium);
  const click = norm(src.clickId);
  const ref = norm(src.referrerHost);
  const hasUtm = Boolean(source || medium || norm(src.utmCampaign));

  // Click ids that only ad clicks carry.
  if (click === "gclid") return "google";
  if (click === "ttclid") return "tiktok";
  if (click === "msclkid") return "bing";

  if (EMAIL_MEDIUMS.has(medium) || EMAIL_SOURCES.has(source)) return "email";
  if (medium === "sms" || SMS_SOURCES.has(source)) return "sms";
  if (AFFILIATE_MEDIUMS.has(medium)) return "affiliate";
  if (AI_SOURCES.test(source)) return "ai";

  // Meta adds fbclid to organic link clicks too: an organic medium wins over the click id.
  if (click === "fbclid") return ORGANIC_MEDIUMS.has(medium) ? "organic_social" : "meta";

  if (hasUtm) {
    for (const [channel, rx] of PLATFORM_SOURCES) {
      if (!rx.test(source)) continue;
      if (medium === "organic" && channel === "google") return "organic_search";
      if (ORGANIC_MEDIUMS.has(medium)) return "organic_social";
      return channel;
    }
    if (PAID_MEDIUMS.has(medium)) return "paid_other";
    if (ORGANIC_MEDIUMS.has(medium)) return medium === "organic" ? "organic_search" : "organic_social";
    if (ref) return classifyReferrer(ref);
    return "referral";
  }
  if (ref) return classifyReferrer(ref);
  return "direct";
}

function classifyReferrer(host: string): Channel {
  if (AI_HOSTS.test(host)) return "ai";
  if (WEBMAIL_HOSTS.test(host)) return "email";
  if (SEARCH_HOSTS.test(host)) return "organic_search";
  if (SOCIAL_HOSTS.test(host)) return "organic_social";
  return "referral";
}

/**
 * Hosts that are part of the purchase itself, not a source of traffic: Shopify's checkout
 * and Shop Pay, and payment providers a buyer comes back from. Treated as no referrer.
 */
const INTERNAL_REFERRERS =
  /(^|\.)(myshopify\.com|shopify\.com|shop\.app|shopifycdn\.com|paypal\.com|paypal\.me|klarna\.com|stripe\.com|afterpay\.com|clearpay\.co\.uk|affirm\.com|sezzle\.com|zip\.co|mollie\.com|adyen\.com|amazonpay\.com|pay\.google\.com|apple\.com|3dsecure\.io|cardinalcommerce\.com|arcot\.com)$/;

/** The referrer host to keep for a page on `pageHost`, or null when it is internal or a payment step. */
export function externalReferrer(referrerHost: string | null | undefined, pageHost: string | null | undefined, ownHosts: readonly string[] = []): string | null {
  const ref = norm(referrerHost).replace(/^www\./, "");
  if (!ref) return null;
  const page = norm(pageHost).replace(/^www\./, "");
  if (ref === page) return null;
  if (ownHosts.some((h) => norm(h).replace(/^www\./, "") === ref)) return null;
  if (INTERNAL_REFERRERS.test(ref)) return null;
  return ref;
}
