/**
 * Scale test: a large store through the real Shopify sync and the real profit maths.
 *
 *   SCALE_ORDERS=120000 SCALE_DAYS=365 npx vitest run tests/scale.test.ts
 *
 * Without SCALE_ORDERS it runs a small store (3,000 orders, 60 days) with the same checks, in CI.
 *
 * A stand-in for Shopify's Admin GraphQL API (same queries, documented response shapes, Shopify's
 * leaky-bucket rate limit on a virtual clock) serves a generated store: thousands of products, refunds
 * days after the order, discounts, tax, a store time zone west of UTC and repeat customers. The real
 * ShopifyClient and syncShopify write it into the database (PGlite in DATA_DIR, or DATABASE_URL), then
 * OpenMargin's daily numbers are compared with the generator's own totals, day by day, with the
 * Side-by-side check's code. Exits non-zero on any difference. Prints timings as a Markdown table.
 */
import { expect, it } from "vitest";

process.env.DEMO = "false";
process.env.DATA_DIR = `./data/scale-${process.pid}`;
process.env.APP_SECRET ??= "scale-test-secret-0123456789abcdefghijklmnopqrstuvwxyz";

it(
  "a large store syncs through the Shopify client and every day matches the generated totals to the cent",
  async () => {
    const ORDERS = Number(process.env.SCALE_ORDERS ?? 3_000);
    const DAYS = Number(process.env.SCALE_DAYS ?? 60);
    const TZ = "America/Los_Angeles";
    const VARIANTS = ORDERS >= 20_000 ? 2_000 : 300;

    const { rmSync } = await import("node:fs");
    process.on("exit", () => rmSync(process.env.DATA_DIR!, { recursive: true, force: true }));
    if (!process.env.DATABASE_URL) rmSync(process.env.DATA_DIR!, { recursive: true, force: true });
    const { getDb } = await import("../src/db");
    const schema = await import("../src/db/schema");
    const { ShopifyClient } = await import("../src/lib/shopify/client");
    const { syncShopify } = await import("../src/lib/sync");
    const { encrypt } = await import("../src/lib/crypto");
    const { appSecret } = await import("../src/lib/env");
    const { runTrusted } = await import("../src/lib/request-context");
    const { ourDays } = await import("../src/lib/side-by-side/data");
    const { compareDays } = await import("../src/lib/side-by-side/compare");
    const { toDayKey } = await import("../src/lib/metrics/dates");
    const { count, eq, sql } = await import("drizzle-orm");

    /* ----------------------------------------------------------------- the generated store */

    let seed = 20261205;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    const cents = (n: number) => Math.round(n * 100) / 100;
    const money = (n: number) => ({ shopMoney: { amount: n.toFixed(2), currencyCode: "USD" } });

    const variants = Array.from({ length: VARIANTS }, (_, i) => ({
      id: `gid://shopify/ProductVariant/${100000 + i}`,
      product: `gid://shopify/Product/${50000 + Math.floor(i / 4)}`,
      sku: `SKU-${i}`,
      price: cents(8 + rand() * 140),
      cost: rand() < 0.97 ? cents(2 + rand() * 40) : null,
    }));

    interface Truth {
      orders: number;
      grossSales: number;
      discounts: number;
      refunds: number;
      shippingRevenue: number;
      taxes: number;
    }
    const truth = new Map<string, Truth>();
    const at = (day: string) => truth.get(day) ?? truth.set(day, { orders: 0, grossSales: 0, discounts: 0, refunds: 0, shippingRevenue: 0, taxes: 0 }).get(day)!;

    const now = Date.now();
    const start = now - DAYS * 86_400_000;
    type Node = Record<string, unknown>;
    const orderNodes: Node[] = [];
    const refundNodes = new Map<string, Node>();
    for (let i = 0; i < ORDERS; i++) {
      const created = new Date(start + (i / ORDERS) * (DAYS - 1) * 86_400_000 + Math.floor(rand() * 3_600_000));
      const lines = Array.from({ length: 1 + Math.floor(rand() * 3) }, (_, j) => {
        const v = variants[Math.floor(rand() * rand() * VARIANTS)]!;
        const qty = 1 + Math.floor(rand() * rand() * 4);
        const discount = rand() < 0.3 ? cents(v.price * qty * 0.1) : 0;
        return { id: `gid://shopify/LineItem/${i * 10 + j}`, v, qty, discount };
      });
      const gross = cents(lines.reduce((s, l) => s + l.v.price * l.qty, 0));
      const disc = cents(lines.reduce((s, l) => s + l.discount, 0));
      const shipping = gross - disc >= 75 ? 0 : 6.95;
      const tax = cents((gross - disc + shipping) * 0.0825);
      const id = `gid://shopify/Order/${1_000_000 + i}`;
      const refundIds: { id: string }[] = [];
      let updated = created;
      // 6% of orders get one unit of their first line back, two to six days later (tax included in the refund).
      const refundAt = new Date(created.getTime() + (2 + Math.floor(rand() * 5)) * 86_400_000 + 3_600_000);
      if (rand() < 0.06 && refundAt.getTime() < now - 3_600_000) {
        const line = lines[0]!;
        const unit = cents(line.v.price - line.discount / line.qty);
        const unitTax = cents(unit * 0.0825);
        const rid = `gid://shopify/Refund/${i}`;
        refundIds.push({ id: rid });
        refundNodes.set(rid, {
          id: rid,
          createdAt: refundAt.toISOString(),
          order: { id },
          totalRefundedSet: money(unit + unitTax),
          refundLineItems: { pageInfo: { hasNextPage: false }, nodes: [{ quantity: 1, lineItem: { id: line.id }, totalTaxSet: money(unitTax) }] },
          refundShippingLines: { nodes: [] },
        });
        at(toDayKey(refundAt, TZ)).refunds += unit;
        updated = refundAt;
      }
      const day = at(toDayKey(created, TZ));
      day.orders++;
      day.grossSales += gross;
      day.discounts += disc;
      day.shippingRevenue += shipping;
      day.taxes += tax;
      const customer = `gid://shopify/Customer/${rand() < 0.35 ? Math.floor(rand() * i) : i}`;
      orderNodes.push({
        id,
        name: `#${1001 + i}`,
        createdAt: created.toISOString(),
        updatedAt: updated.toISOString(),
        cancelledAt: null,
        test: false,
        currencyCode: "USD",
        taxesIncluded: false,
        displayFinancialStatus: refundIds.length ? "PARTIALLY_REFUNDED" : "PAID",
        paymentGatewayNames: ["shopify_payments"],
        totalWeight: String(300 * lines.length),
        sourceName: "web",
        app: { name: "Online Store" },
        shippingAddress: { countryCodeV2: rand() < 0.8 ? "US" : "CA" },
        subtotalPriceSet: money(gross - disc),
        totalDiscountsSet: money(disc),
        totalShippingPriceSet: money(shipping),
        totalTaxSet: money(tax),
        totalPriceSet: money(gross - disc + shipping + tax),
        customer: { id: customer, orders: { nodes: [{ createdAt: created.toISOString() }] } },
        shippingLines: { nodes: [{ title: shipping ? "Standard" : "Free shipping", source: "usps" }] },
        transactions: [{ kind: "SALE", status: "SUCCESS", gateway: "shopify_payments" }],
        lineItems: {
          pageInfo: { hasNextPage: false, endCursor: null },
          nodes: lines.map((l) => ({
            id: l.id,
            title: `Product ${l.v.sku}`,
            variantTitle: null,
            sku: l.v.sku,
            quantity: l.qty,
            product: { id: l.v.product },
            variant: { id: l.v.id },
            originalUnitPriceSet: money(l.v.price),
            totalDiscountSet: money(l.discount),
          })),
        },
        refunds: refundIds,
      });
    }
    orderNodes.sort((a, b) => String(a.updatedAt).localeCompare(String(b.updatedAt)));

    /* ----------------------------------------------------------------- Shopify on a virtual clock */

    let clock = 0; // ms of simulated Shopify time
    let bucket = 2000;
    const MAX = 2000;
    const RESTORE = 100; // points per second, Shopify's standard rate
    let calls = 0;
    const refill = () => {
      bucket = Math.min(MAX, bucket + 0); // refilled in sleep()
    };
    const sleep = async (ms: number) => {
      clock += ms;
      bucket = Math.min(MAX, bucket + (ms / 1000) * RESTORE);
    };
    const respond = (data: unknown, requested: number, actual: number) => {
      refill();
      if (bucket < requested) return { errors: [{ message: "Throttled", extensions: { code: "THROTTLED" } }], extensions: { cost: { requestedQueryCost: requested, actualQueryCost: 0, throttleStatus: { maximumAvailable: MAX, currentlyAvailable: bucket, restoreRate: RESTORE } } } };
      bucket -= actual;
      clock += 150; // network round trip
      bucket = Math.min(MAX, bucket + 0.15 * RESTORE);
      return { data, extensions: { cost: { requestedQueryCost: requested, actualQueryCost: actual, throttleStatus: { maximumAvailable: MAX, currentlyAvailable: bucket, restoreRate: RESTORE } } } };
    };
    const page = <T>(all: T[], first: number, after: string | null) => {
      const from = after ? Number(Buffer.from(after, "base64").toString()) : 0;
      const nodes = all.slice(from, from + first);
      const next = from + first < all.length;
      return { nodes, pageInfo: { hasNextPage: next, endCursor: next ? Buffer.from(String(from + first)).toString("base64") : null } };
    };

    const fakeFetch = async (_url: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      calls++;
      const { query, variables } = JSON.parse(String(init?.body)) as { query: string; variables: Record<string, unknown> };
      let body: unknown;
      if (/query Shop\b/.test(query)) body = respond({ shop: { name: "Scale Test Store", currencyCode: "USD", ianaTimezone: TZ, myshopifyDomain: "scale-test.myshopify.com" }, currentAppInstallation: { accessScopes: ["read_orders", "read_all_orders", "read_products", "read_inventory", "read_customers"].map((handle) => ({ handle })) } }, 2, 2);
      else if (/query Variants\b/.test(query)) {
        const p = page(variants, Number(variables.first), (variables.after as string) ?? null);
        body = respond({ productVariants: { pageInfo: p.pageInfo, nodes: p.nodes.map((v) => ({ id: v.id, title: "Default Title", sku: v.sku, price: v.price.toFixed(2), product: { id: v.product, title: `Product ${v.sku}` }, inventoryItem: { unitCost: v.cost === null ? null : { amount: v.cost.toFixed(2), currencyCode: "USD" } } })) } }, 202, 22);
      } else if (/query Orders\b/.test(query)) {
        const search = String(variables.query ?? "");
        const since = /updated_at:>='([^']+)'/.exec(search)?.[1];
        const pool = since ? orderNodes.filter((o) => String(o.updatedAt) >= since) : orderNodes;
        const p = page(pool, Number(variables.first), (variables.after as string) ?? null);
        body = respond({ orders: p }, 874, 6 * p.nodes.length + 4);
      } else if (/query Refunds\b/.test(query)) {
        body = respond({ nodes: (variables.ids as string[]).map((id) => refundNodes.get(id) ?? null) }, 842, 2 + 2 * (variables.ids as string[]).length);
      } else throw new Error(`Unexpected query: ${query.slice(0, 80)}`);
      return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    };

    /* ----------------------------------------------------------------- run */

    const db = await getDb();
    await db.insert(schema.connections).values({ storeId: 1, provider: "shopify", account: "scale-test.myshopify.com", encryptedToken: encrypt("shpat_scale_test", appSecret()) });
    const [conn] = await db.select().from(schema.connections).where(eq(schema.connections.storeId, 1));
    const client = new ShopifyClient({ shop: "scale-test.myshopify.com", credentials: { accessToken: "shpat_scale_test" }, fetch: fakeFetch, sleep });

    const t0 = performance.now();
    let lastLog = 0;
    const result = await syncShopify(db, conn!, async (records) => {
      if (records - lastLog >= 20_000) {
        lastLog = records;
        console.log(`  … ${records} records, ${((performance.now() - t0) / 1000).toFixed(0)} s`);
      }
    }, client);
    const syncSeconds = (performance.now() - t0) / 1000;
    const [orderRows] = await db.select({ n: count() }).from(schema.orders);
    const [lineRows] = await db.select({ n: count() }).from(schema.orderLines);
    const [refundRows] = await db.select({ n: count() }).from(schema.refunds);

    // Incremental sync right after: nothing changed, so nothing but the cursor check should be read.
    const [conn2] = await db.select().from(schema.connections).where(eq(schema.connections.storeId, 1));
    await db.update(schema.connections).set({ cursor: result.cursor }).where(eq(schema.connections.storeId, 1));
    const callsBefore = calls;
    const t1 = performance.now();
    const again = await syncShopify(db, { ...conn2!, cursor: result.cursor }, async () => {}, client);
    const incrementalSeconds = (performance.now() - t1) / 1000;

    const days = [...truth.keys()].sort();
    const from = days[0]!;
    const to = days[days.length - 1]!;
    const t2 = performance.now();
    const ours = await runTrusted({ via: "cron", storeIds: "all", storeId: 1 }, () => ourDays(from, to));
    const loadSeconds = (performance.now() - t2) / 1000;
    const t3 = performance.now();
    const last30 = await runTrusted({ via: "cron", storeIds: "all", storeId: 1 }, () => ourDays(days[days.length - 30]!, to));
    const load30Seconds = (performance.now() - t3) / 1000;

    const theirs = new Map(
      days.map((d) => {
        const t = truth.get(d)!;
        return [
          d,
          {
            orders: t.orders,
            grossSales: cents(t.grossSales),
            discounts: cents(t.discounts),
            refunds: cents(t.refunds),
            netSales: cents(t.grossSales - t.discounts - t.refunds),
            shippingRevenue: cents(t.shippingRevenue),
            taxes: cents(t.taxes),
            netRevenue: cents(t.grossSales - t.discounts - t.refunds + t.shippingRevenue),
          },
        ];
      }),
    );
    const cmp = compareDays(ours.days, theirs, { timezone: TZ }, { pct: 0, abs: 0.01 });
    const bad = cmp.metrics.filter((m) => m.matched !== m.days);

    let size: number | null = null;
    try {
      const res = (await db.execute(sql`select pg_database_size(current_database()) as size`)) as unknown as { rows?: { size: string }[] } & { size: string }[];
      size = Number((res.rows ?? res)[0]?.size ?? NaN) || null;
    } catch {
      size = null;
    }
    console.log(`
    | Measure | Result |
    |---|---|
    | Orders generated | ${ORDERS.toLocaleString("en-US")} over ${DAYS} days (${Math.round(ORDERS / DAYS)} a day), ${VARIANTS.toLocaleString("en-US")} variants, ${refundNodes.size.toLocaleString("en-US")} refunds |
    | Rows written | ${Number(orderRows!.n).toLocaleString("en-US")} orders, ${Number(lineRows!.n).toLocaleString("en-US")} order lines, ${Number(refundRows!.n).toLocaleString("en-US")} refunds |
    | First sync, OpenMargin's own time | ${syncSeconds.toFixed(0)} s (${Math.round(ORDERS / syncSeconds)} orders/s) on ${process.env.DATABASE_URL ? "Postgres" : "embedded PGlite"} |
    | First sync at Shopify's standard rate limit | about ${(clock / 3_600_000).toFixed(1)} h of API time (${calls - (calls - callsBefore)} requests), resumable page by page |
    | Next sync with nothing new | ${again.records - VARIANTS} order read again (the cursor is inclusive), ${calls - callsBefore} requests, ${incrementalSeconds.toFixed(1)} s |
    | Daily numbers, ${days.length} days | ${loadSeconds.toFixed(1)} s |
    | Daily numbers, last 30 days | ${last30.days.length} days in ${load30Seconds.toFixed(2)} s |
    | Days matching the generator to the cent | ${cmp.metrics.map((m) => `${m.label}: ${m.matched}/${m.days}`).join("; ")} |
    | Database size | ${size ? `${(Number(size) / 1e6).toFixed(0)} MB` : "n/a"} |
    `);
    if (bad.length) {
      for (const m of bad) {
        const firstBad = cmp.rows.find((r) => r.cells[m.id] && !r.cells[m.id]!.ok)!;
        console.error(`MISMATCH ${m.label}: ${m.days - m.matched} days, e.g. ${firstBad.date}: ours ${firstBad.cells[m.id]!.ours} vs generated ${firstBad.cells[m.id]!.theirs}`);
      }
    }
    expect(bad.map((m) => m.label)).toEqual([]);
    expect(Number(orderRows!.n)).toBe(ORDERS);
    // The cursor is inclusive, so the newest order is read once more; nothing else is.
    expect(again.records - VARIANTS).toBeLessThanOrEqual(1);
  },
  Number(process.env.SCALE_ORDERS ?? 0) > 20_000 ? 6 * 3_600_000 : 120_000,
);
