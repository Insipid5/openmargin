#!/usr/bin/env node
/**
 * OpenMargin MCP server for stdio clients (Claude Desktop, Claude Code, Cursor, …).
 *
 * A thin bridge: each JSON-RPC message from stdin is forwarded to your OpenMargin
 * server's /api/mcp endpoint with your read-only API token, and the answer is written
 * to stdout. No data is stored here and nothing else is contacted.
 *
 *   OPENMARGIN_URL=https://profit.example.com OPENMARGIN_TOKEN=om_… npx openmargin-mcp
 *
 * See docs/api.md.
 */
import { realpathSync } from "node:fs";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";

/**
 * @param {{ url: string, token?: string, fetch?: typeof fetch, write: (line: string) => void }} opts
 * @returns {(line: string) => Promise<void>}
 */
export function createBridge({ url, token, fetch: fetchImpl = fetch, write }) {
  const endpoint = `${url.replace(/\/+$/, "")}/api/mcp`;
  const fail = (id, code, message) => write(JSON.stringify({ jsonrpc: "2.0", id: id ?? null, error: { code, message } }));

  return async function handleLine(line) {
    if (!line.trim()) return;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return fail(null, -32700, "Parse error");
    }
    const id = Array.isArray(msg) ? null : msg?.id;
    const expectsAnswer = Array.isArray(msg) || id !== undefined;
    let res;
    try {
      res = await fetchImpl(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: line,
      });
    } catch (err) {
      if (expectsAnswer) fail(id, -32603, `Could not reach ${endpoint}: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    if (res.status === 202 || !expectsAnswer) return;
    const text = await res.text();
    if (!res.ok) {
      let detail = text;
      try {
        detail = JSON.parse(text).error ?? text;
        if (typeof detail === "object") return write(JSON.stringify(JSON.parse(text)));
      } catch {
        /* plain text */
      }
      return fail(id, -32603, `OpenMargin answered ${res.status}: ${String(detail).slice(0, 200)}`);
    }
    write(JSON.stringify(JSON.parse(text)));
  };
}

function isMain() {
  try {
    return import.meta.url === pathToFileURL(realpathSync(process.argv[1] ?? "")).href;
  } catch {
    return false;
  }
}

if (isMain()) {
  const url = process.env.OPENMARGIN_URL || "http://127.0.0.1:3000";
  const token = process.env.OPENMARGIN_TOKEN;
  if (!token) console.error("[openmargin-mcp] OPENMARGIN_TOKEN is not set; only the public demo answers without a token.");
  const handle = createBridge({ url, token, write: (l) => process.stdout.write(`${l}\n`) });
  // Answer in order: queue each line behind the previous one.
  let queue = Promise.resolve();
  const rl = createInterface({ input: process.stdin });
  rl.on("line", (line) => {
    queue = queue.then(() => handle(line)).catch((err) => console.error("[openmargin-mcp]", err));
  });
  rl.on("close", () => void queue.then(() => process.exit(0)));
}
