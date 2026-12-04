/**
 * The Google Ads Script a store pastes into Google Ads (Tools › Bulk actions › Scripts). It reads the
 * account's own campaign report and posts it to this install; it changes nothing in Google Ads.
 * Client-safe: plain string building, no server imports.
 *
 * Google documents what it relies on: AdsApp.report() with a GAQL query, and UrlFetchApp.fetch()
 * with method "post", a JSON payload and muteHttpExceptions (developers.google.com/google-ads/scripts,
 * "Third-party APIs" and "Reports"). Not yet run in a live Google Ads account: beta.
 */
import { INGEST_KEY_PATTERN } from "./payload";

export interface ScriptOptions {
  /** Absolute URL of this install's ingest endpoint, without the key. */
  endpoint: string;
  key: string;
  storeName: string;
  /** Days sent per run, ending today in the ad account's time zone. Default 8 (today and the 7 days before). */
  days?: number;
  /** Day the script was generated, for the header comment. */
  generatedOn: string;
}

/** Days per request: whole days only, because the server replaces each day it receives. */
const ROWS_PER_REQUEST = 2000;

export function ingestUrl(endpoint: string, key: string): string {
  const u = new URL(endpoint);
  u.searchParams.set("k", key);
  return u.toString();
}

export function generateGoogleAdsScript(o: ScriptOptions): string {
  if (!INGEST_KEY_PATTERN.test(o.key)) throw new Error("Not an ingest key.");
  const endpoint = new URL(o.endpoint);
  if (endpoint.protocol !== "https:" && endpoint.protocol !== "http:") throw new Error("The ingest address must be http(s).");
  const days = Math.min(31, Math.max(1, Math.floor(o.days ?? 8)));
  // JSON.stringify gives a valid JS string literal; a store name cannot end the comment it sits in.
  const store = o.storeName
    .replace(/\*\//g, "* /")
    .replace(/[\r\n]+/g, " ")
    .slice(0, 80);
  const url = JSON.stringify(ingestUrl(o.endpoint, o.key));
  return `/**
 * OpenMargin: daily Google Ads spend for "${store}" (beta)
 * Generated ${o.generatedOn}. Keep the address below private: it can add ad spend to this store.
 *
 * 1. Google Ads > Tools > Bulk actions > Scripts > + (new script). Paste this whole file.
 * 2. Authorise, then Preview once: the log should end with "OpenMargin answered 200".
 * 3. Save, and set Frequency to Daily (pick an hour after midnight in the account's time zone).
 *
 * Each run sends today and the ${days - 1} days before it: cost, clicks, impressions, conversions and
 * conversion value per campaign, in the account's currency. Days sent again replace what OpenMargin
 * has for them, so late conversions are corrected and nothing is counted twice. It only reads reports.
 */
var OPENMARGIN_URL = ${url};
var DAYS = ${days};
var ROWS_PER_REQUEST = ${ROWS_PER_REQUEST};

function main() {
  var account = AdsApp.currentAccount();
  var tz = account.getTimeZone();
  var end = new Date();
  var start = new Date(end.getTime() - (DAYS - 1) * 86400000);
  var day = function (d) { return Utilities.formatDate(d, tz, 'yyyy-MM-dd'); };
  var num = function (v) { var n = Number(String(v === undefined || v === null ? 0 : v).replace(/,/g, '')); return isFinite(n) ? n : 0; };
  var query =
    'SELECT segments.date, campaign.id, campaign.name, metrics.cost_micros, metrics.clicks, ' +
    'metrics.impressions, metrics.conversions, metrics.conversions_value ' +
    'FROM campaign ' +
    "WHERE segments.date BETWEEN '" + day(start) + "' AND '" + day(end) + "'";
  var byDay = {};
  var rows = AdsApp.report(query).rows();
  while (rows.hasNext()) {
    var r = rows.next();
    var d = String(r['segments.date']);
    (byDay[d] = byDay[d] || []).push({
      date: d,
      campaignId: String(r['campaign.id']),
      campaign: String(r['campaign.name']),
      cost: num(r['metrics.cost_micros']) / 1000000,
      clicks: num(r['metrics.clicks']),
      impressions: num(r['metrics.impressions']),
      conversions: num(r['metrics.conversions']),
      value: num(r['metrics.conversions_value'])
    });
  }
  var batch = [];
  var sent = 0;
  var send = function () {
    if (!batch.length) return;
    var res = UrlFetchApp.fetch(OPENMARGIN_URL, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({ v: 1, source: 'google_ads_script', account: account.getCustomerId(), currency: account.getCurrencyCode(), rows: batch }),
      muteHttpExceptions: true
    });
    var code = res.getResponseCode();
    Logger.log('OpenMargin answered ' + code + ': ' + res.getContentText());
    if (code !== 200) throw new Error('OpenMargin refused the push (' + code + '): ' + res.getContentText());
    sent += batch.length;
    batch = [];
  };
  Object.keys(byDay).sort().forEach(function (d) {
    if (batch.length && batch.length + byDay[d].length > ROWS_PER_REQUEST) send();
    batch = batch.concat(byDay[d]);
  });
  send();
  Logger.log('Sent ' + sent + ' campaign days from ' + day(start) + ' to ' + day(end) + '.');
}
`;
}
