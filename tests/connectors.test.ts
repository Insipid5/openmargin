import { describe, expect, it, vi } from "vitest";
import ordersPage1 from "./fixtures/shopify-orders-page1.json";
import ordersPage2 from "./fixtures/shopify-orders-page2.json";
import throttled from "./fixtures/shopify-throttled.json";
import variantsPage from "./fixtures/shopify-variants.json";
import orderLinesPage from "./fixtures/shopify-order-lines.json";
import refundsResponse from "./fixtures/shopify-refunds.json";
import metaPage1 from "./fixtures/meta-insights-page1.json";
import metaPage2 from "./fixtures/meta-insights-page2.json";
import metaRateLimit from "./fixtures/meta-error-rate-limit.json";
import metaTokenError from "./fixtures/meta-error-token.json";
import { HISTORY_WARNING, historyLimited, missingScopes, normalizeShopDomain, parseOrdersPage, parseRefundsResponse, parseVariantsPage } from "@/lib/shopify/parse";
import { ShopifyClient } from "@/lib/shopify/client";
import { parseInsightsPage, purchaseValue } from "@/lib/meta/parse";
import { ALL_AD_STATUSES, MetaClient, normalizeAdAccountId, usagePauseMs } from "@/lib/meta/client";
import { SHOPIFY_API_VERSION, META_API_VERSION } from "@/config/api-versions";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("Shopify parser", () => {
  const { orders, pageInfo } = parseOrdersPage(ordersPage1);

  it("reads page info", () => {
    expect(pageInfo).toEqual({ hasNextPage: true, endCursor: "eyJsYXN0X2lkIjo1NTAxfQ==" });
    expect(orders).toHaveLength(2);
  });

  it("parses order money, gateway, shipping method and customer", () => {
    const { order, customer } = orders[0]!;
    expect(order).toMatchObject({
      id: "gid://shopify/Order/5501",
      name: "#1001",
      grossSales: 108,
      discounts: 12,
      shippingCharged: 6.95,
      taxes: 9.18,
      totalPrice: 124.13,
      gateway: "shopify_payments",
      shippingMethod: "Standard",
      customerId: "gid://shopify/Customer/7001",
    });
    expect(order.createdAt.toISOString()).toBe("2026-11-03T14:22:05.000Z");
    expect(customer?.firstOrderAt.toISOString()).toBe("2026-11-03T14:22:05.000Z");
  });

  it("parses line items, refund IDs and the line-item cursor", () => {
    const { lines, refundIds, moreLines } = orders[0]!;
    expect(lines[0]).toMatchObject({ variantId: "gid://shopify/ProductVariant/401", quantity: 2, unitPrice: 42, discount: 8.4 });
    expect(refundIds).toEqual(["gid://shopify/Refund/8001", "gid://shopify/Refund/8002"]);
    expect(moreLines).toBe("bGluZXM6Mg==");
    expect(orders[1]!.moreLines).toBeNull();
  });

  it("splits refunds into money returned excluding tax, and tax", () => {
    const refunds = parseRefundsResponse(refundsResponse);
    expect(refunds).toEqual([
      {
        id: "gid://shopify/Refund/8001",
        orderId: "gid://shopify/Order/5501",
        createdAt: new Date("2026-11-10T09:00:00Z"),
        amount: 35.14,
        tax: 2.86,
        lines: [{ lineId: "gid://shopify/LineItem/9001", quantity: 1 }],
      },
      // A shipping-only refund: 7.51 returned, of which 0.56 was tax.
      { id: "gid://shopify/Refund/8002", orderId: "gid://shopify/Order/5501", createdAt: new Date("2026-11-12T12:00:00Z"), amount: 6.95, tax: 0.56, lines: [] },
    ]);
  });

  it("marks tax-inclusive orders", () => {
    const eu = parseOrdersPage(ordersPage2).orders[1]!;
    expect(eu.order).toMatchObject({ taxesIncluded: true, grossSales: 119, taxes: 19.95, currency: "EUR" });
    expect(orders[0]!.order.taxesIncluded).toBe(false);
  });

  it("lists missing scopes, counting write_ as read_", () => {
    expect(missingScopes(["read_orders", "read_products", "read_inventory", "read_customers"])).toEqual([]);
    expect(missingScopes(["write_orders", "read_all_orders", "write_products", "read_inventory", "read_customers"])).toEqual([]);
    expect(missingScopes(["read_orders", "read_products"])).toEqual(["read_inventory", "read_customers"]);
  });

  it("read_all_orders is optional: without it the connection works with a 60-day warning", () => {
    expect(historyLimited(["read_orders", "read_products", "read_inventory", "read_customers"])).toBe(true);
    expect(historyLimited(["read_orders", "read_all_orders"])).toBe(false);
    expect(HISTORY_WARNING).toMatch(/60 days/);
    expect(HISTORY_WARNING).toMatch(/request access/);
  });

  it("handles returning customers, missing transactions, nulls and guests", () => {
    const returning = orders[1]!;
    expect(returning.customer?.firstOrderAt.toISOString()).toBe("2026-06-18T19:40:11.000Z");
    expect(returning.order.gateway).toBe("paypal");
    expect(returning.order.shippingMethod).toBeNull();
    const guest = parseOrdersPage(ordersPage2).orders[0]!;
    expect(guest.customer).toBeNull();
    expect(guest.order.discounts).toBe(0);
    expect(guest.order.taxes).toBe(0);
  });

  it("parses variants with and without unit cost", () => {
    const { variants } = parseVariantsPage(variantsPage);
    expect(variants[0]!.variant.unitCost).toBe(13.5);
    expect(variants[1]!.variant.unitCost).toBeNull();
    expect(variants[1]!.product.title).toBe("Paper Filters (100)");
  });

  it("rejects malformed responses", () => {
    expect(() => parseOrdersPage({ data: {} })).toThrow(/data.orders/);
  });

  it("normalises shop domains", () => {
    expect(normalizeShopDomain("My-Store")).toBe("my-store.myshopify.com");
    expect(normalizeShopDomain("https://my-store.myshopify.com/admin")).toBe("my-store.myshopify.com");
  });
});

describe("Shopify client", () => {
  it("paginates orders, completes long orders and fetches refund details", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(json(ordersPage1))
      .mockResolvedValueOnce(json(orderLinesPage))
      .mockResolvedValueOnce(json(refundsResponse))
      .mockResolvedValueOnce(json(ordersPage2));
    const client = new ShopifyClient({ shop: "s.myshopify.com", credentials: { accessToken: "shpat_x" }, fetch, sleep: async () => {} });
    const pages = [];
    for await (const page of client.orders("updated_at:>='2026-11-01T00:00:00Z'")) pages.push(page);
    expect(pages.map((p) => p.length)).toEqual([2, 2]);
    expect(fetch.mock.calls[0]![0]).toBe(`https://s.myshopify.com/admin/api/${SHOPIFY_API_VERSION}/graphql.json`);
    const body = (n: number) => JSON.parse(fetch.mock.calls[n]![1].body);
    expect(body(0).variables).toEqual({ first: 8, after: null, query: "updated_at:>='2026-11-01T00:00:00Z'" });
    expect(body(1).variables).toEqual({ id: "gid://shopify/Order/5501", first: 100, after: "bGluZXM6Mg==" });
    expect(body(2).variables).toEqual({ ids: ["gid://shopify/Refund/8001", "gid://shopify/Refund/8002"] });
    expect(body(3).variables.after).toBe("eyJsYXN0X2lkIjo1NTAxfQ==");
    expect(fetch.mock.calls[0]![1].headers["X-Shopify-Access-Token"]).toBe("shpat_x");

    const long = pages[0]![0]!;
    expect(long.lines).toHaveLength(3);
    expect(long.order.grossSales).toBe(42 * 2 + 12 * 2 + 32);
    expect(long.refunds.map((r) => r.amount)).toEqual([35.14, 6.95]);
    expect(pages[0]![1]!.refunds).toEqual([]);
  });

  it("halves the orders page size when Shopify refuses a page as too expensive", async () => {
    const tooExpensive = () => json({ errors: [{ message: "too expensive", extensions: { code: "MAX_COST_EXCEEDED", cost: 1100, maxCost: 1000 } }] });
    const single = { data: { orders: { ...ordersPage1.data.orders, pageInfo: { hasNextPage: false, endCursor: null }, nodes: [ordersPage1.data.orders.nodes[1]] } } };
    const fetch = vi.fn().mockResolvedValueOnce(tooExpensive()).mockResolvedValueOnce(tooExpensive()).mockResolvedValueOnce(json(single));
    const client = new ShopifyClient({ shop: "s.myshopify.com", credentials: { accessToken: "t" }, fetch, sleep: async () => {} });
    const pages = [];
    for await (const page of client.orders(null)) pages.push(page);
    const sizes = fetch.mock.calls.map((c) => JSON.parse(c[1].body).variables.first);
    expect(sizes).toEqual([8, 4, 2]);
    expect(client.ordersPageSize).toBe(2);
    expect(pages).toHaveLength(1);
  });

  it("reads every line of a refund with more than 20 lines", async () => {
    const node = structuredClone(refundsResponse.data.nodes[0]!) as unknown as {
      id: string;
      refundLineItems: { pageInfo: { hasNextPage: boolean; endCursor?: string | null }; nodes: unknown[] };
    };
    node.refundLineItems.pageInfo = { hasNextPage: true, endCursor: "cur1" };
    const extra = {
      data: {
        node: {
          refundLineItems: {
            pageInfo: { hasNextPage: false, endCursor: null },
            nodes: [{ quantity: 2, lineItem: { id: "gid://shopify/LineItem/9002" }, totalTaxSet: { shopMoney: { amount: "1.14" } } }],
          },
        },
      },
    };
    const orderOnly = { data: { orders: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [ordersPage1.data.orders.nodes[1]] } } };
    const order = orderOnly.data.orders.nodes[0] as unknown as { id: string; refunds: { id: string }[] };
    const withRefund = { data: { orders: { ...orderOnly.data.orders, nodes: [{ ...order, refunds: [{ id: node.id }] }] } } };
    (node as unknown as { order: { id: string } }).order = { id: order.id };
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(json(withRefund))
      .mockResolvedValueOnce(json({ data: { nodes: [node] } }))
      .mockResolvedValueOnce(json(extra));
    const client = new ShopifyClient({ shop: "s.myshopify.com", credentials: { accessToken: "t" }, fetch, sleep: async () => {} });
    const pages = [];
    for await (const page of client.orders(null)) pages.push(page);
    expect(JSON.parse(fetch.mock.calls[2]![1].body).variables).toEqual({ id: node.id, first: 100, after: "cur1" });
    const refund = pages[0]![0]!.refunds[0]!;
    expect(refund.lines).toHaveLength(2);
    expect(refund.tax).toBe(4);
    expect(refund.amount).toBe(34);
  });

  it("explains a query that exceeds Shopify's cost cap", async () => {
    const fetch = vi.fn().mockResolvedValue(
      json({ errors: [{ message: "Query cost is 2003, which exceeds the single query max cost limit (1000).", extensions: { code: "MAX_COST_EXCEEDED", cost: 2003, maxCost: 1000 } }] }),
    );
    const client = new ShopifyClient({ shop: "s.myshopify.com", credentials: { accessToken: "t" }, fetch, sleep: async () => {} });
    await expect(client.shop()).rejects.toThrow(/too expensive \(cost 2003 > 1000\)/);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("waits at least a second on THROTTLED even when the bucket looks full", async () => {
    const sleep = vi.fn(async () => {});
    const almost = { ...throttled, extensions: { cost: { requestedQueryCost: 10, throttleStatus: { maximumAvailable: 2000, currentlyAvailable: 1990, restoreRate: 100 } } } };
    const fetch = vi.fn().mockResolvedValueOnce(json(almost)).mockResolvedValueOnce(json(variantsPage));
    const client = new ShopifyClient({ shop: "s.myshopify.com", credentials: { accessToken: "t" }, fetch, sleep });
    for await (const page of client.variants()) expect(page).toHaveLength(2);
    expect(sleep).toHaveBeenCalledWith(1000);
  });

  it("returns granted scopes with the shop", async () => {
    const fetch = vi.fn().mockResolvedValue(
      json({
        data: {
          shop: { name: "S", currencyCode: "CHF", ianaTimezone: "Europe/Zurich", myshopifyDomain: "s.myshopify.com" },
          currentAppInstallation: { accessScopes: [{ handle: "read_orders" }, { handle: "read_products" }] },
        },
      }),
    );
    const client = new ShopifyClient({ shop: "s.myshopify.com", credentials: { accessToken: "t" }, fetch, sleep: async () => {} });
    expect(await client.shop()).toMatchObject({ currencyCode: "CHF", scopes: ["read_orders", "read_products"] });
  });

  it("refuses hosts other than .myshopify.com", () => {
    expect(() => new ShopifyClient({ shop: "evil.test:8443", credentials: { accessToken: "t" } })).toThrow(/myshopify/);
  });

  it("waits for the cost bucket and retries THROTTLED errors", async () => {
    const sleep = vi.fn(async () => {});
    const fetch = vi.fn().mockResolvedValueOnce(json(throttled)).mockResolvedValueOnce(json(variantsPage));
    const client = new ShopifyClient({ shop: "s.myshopify.com", credentials: { accessToken: "t" }, fetch, sleep });
    const pages = [];
    for await (const page of client.variants()) pages.push(page);
    expect(pages[0]).toHaveLength(2);
    // (252 − 52) / 100 per second = 2 s
    expect(sleep).toHaveBeenCalledWith(2000);
  });

  it("retries 5xx and honours Retry-After on 429", async () => {
    const sleep = vi.fn(async () => {});
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("", { status: 503 }))
      .mockResolvedValueOnce(new Response("", { status: 429, headers: { "Retry-After": "3" } }))
      .mockResolvedValueOnce(json(variantsPage));
    const client = new ShopifyClient({ shop: "s.myshopify.com", credentials: { accessToken: "t" }, fetch, sleep });
    for await (const page of client.variants()) expect(page).toHaveLength(2);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenLastCalledWith(3000);
  });

  it("fails fast on a bad token", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response("", { status: 401 }));
    const client = new ShopifyClient({ shop: "s.myshopify.com", credentials: { accessToken: "t" }, fetch, sleep: async () => {} });
    await expect(client.shop()).rejects.toThrow(/rejected the access token/);
  });

  it("exchanges client credentials for a token and caches it", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(json({ access_token: "shpca_123", scope: "read_orders", expires_in: 86399 }))
      .mockResolvedValueOnce(json(variantsPage))
      .mockResolvedValueOnce(json(variantsPage));
    const client = new ShopifyClient({ shop: "s.myshopify.com", credentials: { clientId: "id", clientSecret: "sec" }, fetch, sleep: async () => {} });
    for await (const page of client.variants()) expect(page).toHaveLength(2);
    for await (const page of client.variants()) expect(page).toHaveLength(2);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(fetch.mock.calls[0]![0]).toBe("https://s.myshopify.com/admin/oauth/access_token");
    expect(String(fetch.mock.calls[0]![1].body)).toBe("grant_type=client_credentials&client_id=id&client_secret=sec");
    expect(fetch.mock.calls[1]![1].headers["X-Shopify-Access-Token"]).toBe("shpca_123");
  });

  it("explains a failed client-credentials exchange", async () => {
    const fetch = vi.fn().mockResolvedValue(json({ error: "shop_not_permitted" }, 400));
    const client = new ShopifyClient({ shop: "s.myshopify.com", credentials: { clientId: "id", clientSecret: "x" }, fetch, sleep: async () => {} });
    await expect(client.shop()).rejects.toThrow(/shop_not_permitted/);
  });

  it("computes throttle waits", () => {
    const status = { maximumAvailable: 2000, currentlyAvailable: 100, restoreRate: 100 };
    expect(ShopifyClient.waitFor(status, 50)).toBe(0);
    expect(ShopifyClient.waitFor(status, 350)).toBe(2500);
  });
});

describe("Meta parser", () => {
  it("prefers omni_purchase and falls back to pixel purchases", () => {
    const { rows, next } = parseInsightsPage(metaPage1);
    expect(next).toContain("after=MQZDZD");
    expect(rows[0]).toMatchObject({
      date: "2026-11-03",
      campaignName: "Prospecting | Broad | ASC",
      spend: 182.44,
      impressions: 14210,
      clicks: 231,
      purchases: 7,
      purchaseValue: 461.2,
    });
    expect(rows[1]).toMatchObject({ purchases: 3, purchaseValue: 151.8 });
  });

  it("treats rows without actions as zero purchases", () => {
    const { rows, next } = parseInsightsPage(metaPage2);
    expect(next).toBeNull();
    expect(rows[0]).toMatchObject({ spend: 0, purchases: 0, purchaseValue: 0 });
    expect(purchaseValue(undefined)).toBe(0);
  });
});

describe("Meta client", () => {
  it("requests daily ad-level insights and follows paging.next", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(json(metaPage1)).mockResolvedValueOnce(json(metaPage2));
    const client = new MetaClient({ adAccountId: "1234567890", accessToken: "EAAB", fetch, sleep: async () => {} });
    const pages = [];
    for await (const page of client.insights("2026-11-01", "2026-11-04")) pages.push(page);
    expect(pages.map((p) => p.length)).toEqual([2, 1]);
    const url = new URL(fetch.mock.calls[0]![0]);
    expect(url.pathname).toBe(`/${META_API_VERSION}/act_1234567890/insights`);
    expect(url.searchParams.get("time_increment")).toBe("1");
    expect(url.searchParams.get("level")).toBe("ad");
    expect(JSON.parse(url.searchParams.get("time_range")!)).toEqual({ since: "2026-11-01", until: "2026-11-04" });
    expect(url.searchParams.has("access_token")).toBe(false);
    expect(META_API_VERSION).toBe("v25.0");
    expect(url.searchParams.get("use_unified_attribution_setting")).toBe("true");
    expect(JSON.parse(url.searchParams.get("filtering")!)).toEqual([{ field: "ad.effective_status", operator: "IN", value: [...ALL_AD_STATUSES] }]);
    expect(ALL_AD_STATUSES).toEqual(expect.arrayContaining(["ARCHIVED", "DELETED", "PAUSED"]));
    expect(fetch.mock.calls[0]![1].headers.Authorization).toBe("Bearer EAAB");
    expect(fetch.mock.calls[1]![0]).toBe(metaPage1.paging.next);
  });

  it("backs off on rate-limit errors", async () => {
    const sleep = vi.fn(async () => {});
    const fetch = vi.fn().mockResolvedValueOnce(json(metaRateLimit, 400)).mockResolvedValueOnce(json(metaPage2));
    const client = new MetaClient({ adAccountId: "act_1", accessToken: "t", fetch, sleep });
    for await (const page of client.insights("2026-11-04", "2026-11-04")) expect(page).toHaveLength(1);
    expect(sleep).toHaveBeenCalledTimes(1);
  });

  it("explains expired tokens", async () => {
    const fetch = vi.fn().mockResolvedValue(json(metaTokenError, 400));
    const client = new MetaClient({ adAccountId: "act_1", accessToken: "t", fetch, sleep: async () => {} });
    const it = client.insights("2026-11-04", "2026-11-04");
    await expect(it.next()).rejects.toThrow(/expired or revoked/);
  });

  it("slows down before hitting the Business Use Case limit", async () => {
    expect(usagePauseMs(null)).toBe(0);
    expect(usagePauseMs("not json")).toBe(0);
    expect(usagePauseMs(JSON.stringify({ "1": [{ type: "ads_insights", call_count: 40, total_cputime: 10, total_time: 12 }] }))).toBe(0);
    expect(usagePauseMs(JSON.stringify({ "1": [{ type: "ads_insights", call_count: 90, total_cputime: 10, total_time: 12 }] }))).toBe(32_000);
    expect(usagePauseMs(JSON.stringify({ "1": [{ call_count: 100, estimated_time_to_regain_access: 3 }] }))).toBe(180_000);

    const sleep = vi.fn(async () => {});
    const busy = new Response(JSON.stringify(metaPage2), {
      status: 200,
      headers: { "x-business-use-case-usage": JSON.stringify({ "1": [{ call_count: 80 }] }) },
    });
    const client = new MetaClient({ adAccountId: "act_1", accessToken: "t", fetch: vi.fn().mockResolvedValue(busy), sleep });
    for await (const page of client.insights("2026-11-04", "2026-11-04")) expect(page).toHaveLength(1);
    expect(sleep).toHaveBeenCalledWith(12_000);
  });

  it("normalises ad account ids", () => {
    expect(normalizeAdAccountId("123")).toBe("act_123");
    expect(normalizeAdAccountId(" act_123 ")).toBe("act_123");
  });
});
