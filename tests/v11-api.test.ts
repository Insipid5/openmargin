import { PGlite } from "@electric-sql/pglite";
import { and, asc, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db";
import { unitCostSql } from "@/db/cost-sql";
import * as schema from "@/db/schema";
import { generateApiToken, hashApiToken, looksLikeApiToken, tokenFromRequest } from "@/lib/api/tokens";
import { costOnDate } from "@/lib/metrics";
import { handleMcpBody, handleMcpMessage, LATEST_PROTOCOL_VERSION, type McpTool, ToolInputError } from "@/lib/mcp/protocol";
import { recordShopifyCosts } from "@/lib/sync";
// @ts-expect-error: plain JavaScript bin script, no type declarations
import { createBridge } from "../bin/openmargin-mcp.mjs";

describe("API tokens", () => {
  it("are long, random, prefixed and stored only as a hash", () => {
    const a = generateApiToken();
    const b = generateApiToken();
    expect(a.token).toMatch(/^om_[A-Za-z0-9_-]{43}$/);
    expect(a.token).not.toBe(b.token);
    expect(a.hash).toBe(hashApiToken(a.token));
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(a.prefix).toBe(a.token.slice(0, 10));
    expect(looksLikeApiToken(a.token)).toBe(true);
    expect(looksLikeApiToken("om_short")).toBe(false);
    expect(looksLikeApiToken(`${a.token}'; drop table`)).toBe(false);
  });

  it("are read from the Bearer header, and from ?token= only where allowed", () => {
    const url = new URL("https://x.test/api/v1/daily.csv?token=om_q");
    expect(tokenFromRequest(new Headers({ authorization: "Bearer om_h" }), url, true)).toBe("om_h");
    expect(tokenFromRequest(new Headers(), url, true)).toBe("om_q");
    expect(tokenFromRequest(new Headers(), url, false)).toBeNull();
  });
});

describe("MCP protocol", () => {
  const tools: McpTool[] = [
    {
      name: "get_profit_summary",
      title: "Profit summary",
      description: "d",
      inputSchema: { type: "object", properties: { range: { type: "string" } } },
      handler: async (args) => {
        if (args.range === "bad") throw new ToolInputError("range must be 7, 30 or 90");
        return { netProfit: 12.5, range: args.range ?? "30" };
      },
    },
  ];
  const info = { name: "openmargin", version: "0.2.0", instructions: "Read-only." };

  it("negotiates the protocol version on initialize", async () => {
    const res = await handleMcpMessage({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } }, tools, info);
    expect(res).toEqual({
      jsonrpc: "2.0",
      id: 1,
      result: { protocolVersion: "2025-06-18", capabilities: { tools: { listChanged: false } }, serverInfo: { name: "openmargin", version: "0.2.0" }, instructions: "Read-only." },
    });
    const other = await handleMcpMessage({ jsonrpc: "2.0", id: 2, method: "initialize", params: { protocolVersion: "1999-01-01" } }, tools, info);
    expect((other as { result: { protocolVersion: string } }).result.protocolVersion).toBe(LATEST_PROTOCOL_VERSION);
  });

  it("lists read-only tools and calls them with structured results", async () => {
    const list = (await handleMcpMessage({ jsonrpc: "2.0", id: 3, method: "tools/list" }, tools, info)) as { result: { tools: { name: string; annotations: unknown }[] } };
    expect(list.result.tools[0]).toMatchObject({ name: "get_profit_summary", annotations: { readOnlyHint: true } });
    const call = (await handleMcpMessage({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "get_profit_summary", arguments: { range: "7" } } }, tools, info)) as {
      result: { structuredContent: unknown; content: { text: string }[]; isError: boolean };
    };
    expect(call.result.isError).toBe(false);
    expect(call.result.structuredContent).toEqual({ netProfit: 12.5, range: "7" });
    expect(JSON.parse(call.result.content[0]!.text)).toEqual({ netProfit: 12.5, range: "7" });
  });

  it("returns tool errors as results, and protocol errors as JSON-RPC errors", async () => {
    const bad = (await handleMcpMessage({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "get_profit_summary", arguments: { range: "bad" } } }, tools, info)) as {
      result: { isError: boolean; content: { text: string }[] };
    };
    expect(bad.result).toMatchObject({ isError: true, content: [{ text: "range must be 7, 30 or 90" }] });
    expect(await handleMcpMessage({ jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "drop_tables" } }, tools, info)).toMatchObject({ error: { code: -32602 } });
    expect(await handleMcpMessage({ jsonrpc: "2.0", id: 7, method: "resources/list" }, tools, info)).toMatchObject({ error: { code: -32601 } });
    expect(await handleMcpMessage({ id: 8, method: "ping" }, tools, info)).toMatchObject({ id: 8, error: { code: -32600 } });
    expect(await handleMcpMessage({ jsonrpc: "2.0", method: "notifications/initialized" }, tools, info)).toBeNull();
    expect(await handleMcpMessage({ jsonrpc: "2.0", id: "p", method: "ping" }, tools, info)).toEqual({ jsonrpc: "2.0", id: "p", result: {} });
  });

  it("answers batches, leaving out notifications", async () => {
    const out = await handleMcpBody([{ jsonrpc: "2.0", method: "notifications/initialized" }, { jsonrpc: "2.0", id: 9, method: "ping" }], tools, info);
    expect(out).toEqual([{ jsonrpc: "2.0", id: 9, result: {} }]);
    expect(await handleMcpBody([{ jsonrpc: "2.0", method: "notifications/x" }], tools, info)).toBeNull();
  });
});

describe("stdio bridge (bin/openmargin-mcp.mjs)", () => {
  const setup = (responses: Response[]) => {
    const out: string[] = [];
    const fetch = vi.fn(async () => responses.shift()!);
    const handle = createBridge({ url: "https://profit.example.com/", token: "om_tok", fetch, write: (l: string) => out.push(l) }) as (line: string) => Promise<void>;
    return { out, fetch, handle };
  };

  it("forwards each message to /api/mcp with the token and prints the answer on one line", async () => {
    const { out, fetch, handle } = setup([new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: {} }), { status: 200 })]);
    await handle('{"jsonrpc":"2.0","id":1,"method":"ping"}');
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://profit.example.com/api/mcp");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer om_tok");
    expect(out).toEqual(['{"jsonrpc":"2.0","id":1,"result":{}}']);
  });

  it("stays silent for notifications and turns HTTP errors into JSON-RPC errors", async () => {
    const { out, handle } = setup([new Response(null, { status: 202 }), new Response(JSON.stringify({ error: "Invalid or revoked API token." }), { status: 401 })]);
    await handle('{"jsonrpc":"2.0","method":"notifications/initialized"}');
    await handle('{"jsonrpc":"2.0","id":2,"method":"tools/list"}');
    await handle("not json");
    expect(out.map((l) => JSON.parse(l))).toEqual([
      { jsonrpc: "2.0", id: 2, error: { code: -32603, message: "OpenMargin answered 401: Invalid or revoked API token." } },
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } },
    ]);
  });
});

describe("COGS ledger in the database (PGlite)", () => {
  let db: Db;
  beforeAll(async () => {
    const pg = drizzle(new PGlite(), { schema });
    await migrate(pg, { migrationsFolder: "./drizzle" });
    db = pg as unknown as Db;
    await db.insert(schema.variants).values([
      { storeId: 1, id: "v1", productId: "p", title: "A", unitCost: 13 },
      { storeId: 1, id: "v2", productId: "p", title: "B", unitCost: null },
    ]);
  });

  it("the SQL cost expression matches costOnDate for every precedence step", async () => {
    await db.insert(schema.cogsLedger).values([
      { storeId: 1, variantId: "v1", effectiveFrom: "2026-06-01", unitCost: 10 },
      { storeId: 1, variantId: "v1", effectiveFrom: "2026-09-01", unitCost: 12 },
      // Another store's ledger for a variant with the same id must never be used.
      { storeId: 2, variantId: "v1", effectiveFrom: "2026-01-01", unitCost: 999 },
      { storeId: 2, variantId: "v2", effectiveFrom: "2026-01-01", unitCost: 999 },
    ]);
    const cases = [
      { id: "o1", at: "2026-09-01T03:30:00Z", variant: "v1", snapshot: 9 }, // still Aug 31 in New York: 10
      { id: "o2", at: "2026-09-01T12:00:00Z", variant: "v1", snapshot: 9 },
      { id: "o3", at: "2026-05-01T12:00:00Z", variant: "v1", snapshot: 9 },
      { id: "o4", at: "2026-05-01T12:00:00Z", variant: "v1", snapshot: null },
      { id: "o5", at: "2026-05-01T12:00:00Z", variant: "v2", snapshot: null },
    ];
    for (const c of cases) {
      await db.insert(schema.orders).values({ storeId: 1, id: c.id, name: c.id, createdAt: new Date(c.at), updatedAt: new Date(c.at), currency: "USD", grossSales: 40, totalPrice: 40 });
      await db.insert(schema.orderLines).values({ storeId: 1, id: `${c.id}-l`, orderId: c.id, variantId: c.variant, title: "x", quantity: 1, unitPrice: 40, unitCost: c.snapshot });
    }
    const rows = await db
      .select({ id: orders.id, cost: unitCostSql(25, "America/New_York") })
      .from(orderLines)
      .innerJoin(orders, eq(orders.id, orderLines.orderId))
      .leftJoin(variants, eq(variants.id, orderLines.variantId))
      .orderBy(asc(orders.id));
    const entries = [
      { effectiveFrom: "2026-06-01", unitCost: 10 },
      { effectiveFrom: "2026-09-01", unitCost: 12 },
    ];
    const expected = [
      costOnDate(entries, "2026-08-31", { snapshot: 9, shopify: 13, unitPrice: 40, defaultCogsPercent: 25 }),
      costOnDate(entries, "2026-09-01", { snapshot: 9, shopify: 13, unitPrice: 40, defaultCogsPercent: 25 }),
      costOnDate(entries, "2026-05-01", { snapshot: 9, shopify: 13, unitPrice: 40, defaultCogsPercent: 25 }),
      costOnDate(entries, "2026-05-01", { snapshot: null, shopify: 13, unitPrice: 40, defaultCogsPercent: 25 }),
      costOnDate([], "2026-05-01", { snapshot: null, shopify: null, unitPrice: 40, defaultCogsPercent: 25 }),
    ];
    expect(rows.map((r) => Number(r.cost))).toEqual(expected.map((e) => e.unitCost));
    expect(expected.map((e) => e.source)).toEqual(["ledger", "ledger", "snapshot", "backfill", "default"]);
  });

  it("a sync adds Shopify's cost to the ledger only when it changed, and never overwrites a cost typed in that day", async () => {
    await db.insert(schema.variants).values({ storeId: 1, id: "v3", productId: "p", title: "C", unitCost: 5 });
    await recordShopifyCosts(db, 1, [{ id: "v3", unitCost: 5 }], "2026-12-01"); // no ledger entry yet: becomes the first
    await recordShopifyCosts(db, 1, [{ id: "v3", unitCost: 5 }], "2026-12-02"); // unchanged: nothing
    await db.update(schema.variants).set({ unitCost: 5 }).where(eq(schema.variants.id, "v3"));
    await db.insert(schema.cogsLedger).values({ storeId: 1, variantId: "v3", effectiveFrom: "2026-12-03", unitCost: 6.5, source: "manual" });
    await recordShopifyCosts(db, 1, [{ id: "v3", unitCost: 7 }], "2026-12-03"); // changed in Shopify the same day as a manual entry
    await recordShopifyCosts(db, 1, [{ id: "v3", unitCost: 8 }], "2026-12-04");
    const rows = await db
      .select()
      .from(schema.cogsLedger)
      .where(and(eq(schema.cogsLedger.storeId, 1), eq(schema.cogsLedger.variantId, "v3")))
      .orderBy(asc(schema.cogsLedger.effectiveFrom));
    expect(rows.map((r) => [r.effectiveFrom, r.unitCost, r.source])).toEqual([
      ["2026-12-01", 5, "shopify"],
      ["2026-12-03", 6.5, "manual"],
      ["2026-12-04", 8, "shopify"],
    ]);
  });

  it("the upgrade migration turns existing Shopify costs into ledger entries dated the upgrade day", async () => {
    // Apply the migrations up to 0.1.0, add a catalogue, then upgrade.
    const dir = mkdtempSync(path.join(tmpdir(), "om-migrations-"));
    cpSync("./drizzle", dir, { recursive: true });
    const journal = JSON.parse(readFileSync(path.join(dir, "meta/_journal.json"), "utf8")) as { entries: { tag: string }[] };
    journal.entries = journal.entries.filter((e) => e.tag < "0002");
    writeFileSync(path.join(dir, "meta/_journal.json"), JSON.stringify(journal));
    const d = drizzle(new PGlite(), { schema });
    await migrate(d, { migrationsFolder: dir });
    await d.execute(sql`insert into variants (id, product_id, title, unit_cost) values ('old1', 'p', 'A', 11.5), ('old2', 'p', 'B', null)`);
    await migrate(d, { migrationsFolder: "./drizzle" });
    const rows = await d.select().from(schema.cogsLedger);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ variantId: "old1", unitCost: 11.5, source: "shopify" });
  });
});

const { orders, orderLines, variants } = schema;
