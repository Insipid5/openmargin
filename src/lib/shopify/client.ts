import { SHOPIFY_API_VERSION } from "@/config/api-versions";
import { ApiError, backoffMs, sleep as defaultSleep, type FetchLike, type Sleep } from "@/lib/http";
import {
  ORDER_LINES_PAGE_SIZE,
  ORDER_LINES_QUERY,
  ORDERS_PAGE_SIZE,
  ORDERS_QUERY,
  ORDERS_QUERY_NO_ADDRESS,
  ORDERS_QUERY_NO_ADDRESS_NO_FEES,
  ORDERS_QUERY_NO_FEES,
  VARIANTS_PAGE_SIZE,
  REFUNDS_BATCH_SIZE,
  REFUNDS_QUERY,
  REFUND_LINES_PAGE_SIZE,
  REFUND_LINES_QUERY,
  SHOP_QUERY,
  VARIANTS_QUERY,
} from "./queries";
import {
  grossSalesOf,
  isShopDomain,
  parseOrderLinesPage,
  parseOrdersPage,
  parseRefund,
  parseRefundLinesPage,
  parseVariantsPage,
  refundNodes,
  type ParsedOrder,
} from "./parse";

/** Shopify refused a query because its requested cost is above the per-query cap. */
export class QueryTooExpensiveError extends ApiError {}

/** Shopify's refusal of `shippingAddress` to an app without protected customer data access to addresses. */
export function isAddressAccessError(message: string): boolean {
  return /shippingAddress|MailingAddress|protected customer data|not approved to access/i.test(message) && /access|approved|denied|permission/i.test(message);
}

export function isFeesAccessError(message: string): boolean {
  return /\bfees\b|TransactionFee/i.test(message) && /access|approved|denied|permission|doesn't exist|does not exist|undefined field/i.test(message);
}

/** Shopify's advice: wait at least a second before retrying a throttled request. */
const MIN_THROTTLE_WAIT_MS = 1000;

interface ThrottleStatus {
  maximumAvailable: number;
  currentlyAvailable: number;
  restoreRate: number;
}

interface GraphQLResponse<T> {
  data?: T;
  errors?: { message: string; extensions?: { code?: string; cost?: number; maxCost?: number } }[];
  extensions?: { cost?: { requestedQueryCost: number; throttleStatus: ThrottleStatus } };
}

/**
 * Either an Admin API access token (legacy custom app, `shpat_…`) or the
 * client ID + secret of a Dev Dashboard app installed on a store in the same
 * organization, exchanged for 24-hour tokens via the client credentials grant.
 */
export type ShopifyCredentials = { accessToken: string } | { clientId: string; clientSecret: string };

export interface ShopifyClientOptions {
  shop: string;
  credentials: ShopifyCredentials;
  fetch?: FetchLike;
  sleep?: Sleep;
  maxRetries?: number;
}

/**
 * Minimal Shopify Admin GraphQL client with cost-based throttling:
 * waits for the bucket to refill before the next call, and retries
 * THROTTLED errors, 429s and 5xx responses with exponential backoff.
 */
export class ShopifyClient {
  private readonly endpoint: string;
  private readonly fetch: FetchLike;
  private readonly sleep: Sleep;
  private readonly maxRetries: number;
  private lastCost: { requested: number; status: ThrottleStatus } | null = null;
  private token: { value: string; expiresAt: number } | null = null;
  /** Orders per page actually used; lowered when Shopify refuses a page as too expensive. */
  ordersPageSize = ORDERS_PAGE_SIZE;
  /** Set when Shopify refused the ship-to address: orders are then read without their country. */
  addressDenied = false;
  /** Set when Shopify refused transaction fees: payment fees then come from cost rules or settings. */
  feesDenied = false;

  constructor(private readonly opts: ShopifyClientOptions) {
    if (!isShopDomain(opts.shop)) throw new ApiError(`Not a .myshopify.com domain: ${opts.shop}`);
    this.endpoint = `https://${opts.shop}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`;
    this.fetch = opts.fetch ?? ((input, init) => fetch(input, init));
    this.sleep = opts.sleep ?? defaultSleep;
    this.maxRetries = opts.maxRetries ?? 5;
  }

  /** Milliseconds to wait so that `cost` points are available again. */
  static waitFor(status: ThrottleStatus, cost: number): number {
    const missing = cost - status.currentlyAvailable;
    return missing <= 0 ? 0 : Math.ceil((missing / status.restoreRate) * 1000);
  }

  /** Current access token, fetching or refreshing it for client-credential apps. */
  async accessToken(): Promise<string> {
    const creds = this.opts.credentials;
    if ("accessToken" in creds) return creds.accessToken;
    if (this.token && this.token.expiresAt > Date.now() + 60_000) return this.token.value;
    const res = await this.fetch(`https://${this.opts.shop}/admin/oauth/access_token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({ grant_type: "client_credentials", client_id: creds.clientId, client_secret: creds.clientSecret }).toString(),
    });
    const json = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
    if (!res.ok || !json.access_token) {
      const reason = String(json.error_description ?? json.error ?? `HTTP ${res.status}`).slice(0, 200);
      throw new ApiError(
        `Shopify did not issue an access token (${reason}). Check the client ID and secret, and that the app is installed on this store.`,
        res.status,
      );
    }
    this.token = { value: json.access_token, expiresAt: Date.now() + (json.expires_in ?? 86_399) * 1000 };
    return this.token.value;
  }

  async request<T>(query: string, variables: Record<string, unknown> = {}): Promise<GraphQLResponse<T>> {
    for (let attempt = 0; ; attempt++) {
      if (this.lastCost) {
        const wait = ShopifyClient.waitFor(this.lastCost.status, this.lastCost.requested);
        if (wait > 0) await this.sleep(wait);
      }

      const token = await this.accessToken();
      let res: Response;
      try {
        res = await this.fetch(this.endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token },
          body: JSON.stringify({ query, variables }),
        });
      } catch (err) {
        if (attempt >= this.maxRetries) throw new ApiError(`Network error contacting Shopify: ${String(err)}`);
        await this.sleep(backoffMs(attempt));
        continue;
      }

      if (res.status === 429 || res.status >= 500) {
        if (attempt >= this.maxRetries) throw new ApiError(`Shopify returned ${res.status}`, res.status, true);
        const retryAfter = Number(res.headers.get("Retry-After"));
        await this.sleep(retryAfter > 0 ? retryAfter * 1000 : backoffMs(attempt));
        continue;
      }
      if (res.status === 401 && this.token && attempt < this.maxRetries) {
        this.token = null; // expired client-credentials token: fetch a fresh one
        continue;
      }
      if (res.status === 401 || res.status === 403) {
        throw new ApiError("Shopify rejected the access token. Check the token and the app's API scopes.", res.status);
      }
      // Never echo the upstream body: it can be large, and it is not ours to show.
      if (!res.ok) throw new ApiError(`Shopify returned HTTP ${res.status}.`, res.status);

      const json = (await res.json()) as GraphQLResponse<T>;
      const cost = json.extensions?.cost;
      this.lastCost = cost ? { requested: cost.requestedQueryCost, status: cost.throttleStatus } : null;

      if (json.errors?.some((e) => e.extensions?.code === "THROTTLED")) {
        if (attempt >= this.maxRetries) throw new ApiError("Shopify kept throttling the request", 429, true);
        const wait = cost ? ShopifyClient.waitFor(cost.throttleStatus, cost.requestedQueryCost) : backoffMs(attempt);
        await this.sleep(Math.max(MIN_THROTTLE_WAIT_MS, wait));
        this.lastCost = null; // already waited for this one
        continue;
      }
      const tooExpensive = json.errors?.find((e) => e.extensions?.code === "MAX_COST_EXCEEDED");
      if (tooExpensive) {
        throw new QueryTooExpensiveError(
          `Shopify refused a query as too expensive (cost ${tooExpensive.extensions?.cost ?? "?"} > ${tooExpensive.extensions?.maxCost ?? 1000}). ` +
            "Please open an issue with this message; the page sizes in src/lib/shopify/queries.ts need lowering.",
        );
      }
      if (json.errors?.length) {
        throw new ApiError(`Shopify GraphQL error: ${json.errors.map((e) => e.message).join("; ")}`);
      }
      return json;
    }
  }

  /** Shop details plus the access scopes this installation was actually granted. */
  async shop() {
    const json = await this.request<{
      shop: { name: string; currencyCode: string; ianaTimezone: string; myshopifyDomain: string };
      currentAppInstallation?: { accessScopes: { handle: string }[] } | null;
    }>(SHOP_QUERY);
    const data = json.data!;
    return { ...data.shop, scopes: data.currentAppInstallation?.accessScopes.map((s) => s.handle) ?? null };
  }

  /**
   * Yields complete pages of orders sorted by update time (oldest first), with
   * every line item and refund filled in. `search` is Shopify search syntax,
   * e.g. `updated_at:>='2026-11-01T00:00:00Z'`.
   */
  async *orders(search: string | null, pageSize = ORDERS_PAGE_SIZE): AsyncGenerator<ParsedOrder[]> {
    const query = search;
    this.ordersPageSize = pageSize;
    let after: string | null = null;
    for (;;) {
      let json: unknown;
      try {
        const q = this.addressDenied
          ? this.feesDenied ? ORDERS_QUERY_NO_ADDRESS_NO_FEES : ORDERS_QUERY_NO_ADDRESS
          : this.feesDenied ? ORDERS_QUERY_NO_FEES : ORDERS_QUERY;
        json = await this.request(q, { first: this.ordersPageSize, after, query });
      } catch (err) {
        // No protected customer data access to addresses: read orders without the ship-to country.
        if (!this.addressDenied && err instanceof ApiError && isAddressAccessError(err.message)) {
          this.addressDenied = true;
          continue;
        }
        // Transaction fees refused (scope or API version): estimate payment fees as before.
        if (!this.feesDenied && err instanceof ApiError && isFeesAccessError(err.message)) {
          this.feesDenied = true;
          continue;
        }
        // The cost estimate in queries.ts is not proven against a live store yet:
        // rather than stop the sync, retry the same page with half as many orders.
        if (err instanceof QueryTooExpensiveError && this.ordersPageSize > 1) {
          this.ordersPageSize = Math.max(1, Math.floor(this.ordersPageSize / 2));
          continue;
        }
        throw err;
      }
      const page = parseOrdersPage(json);
      for (const o of page.orders) await this.completeLines(o);
      await this.attachRefunds(page.orders);
      yield page.orders;
      after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
      if (!after) return;
    }
  }

  /** Fetches line items beyond the first page for orders that have many. */
  private async completeLines(order: ParsedOrder) {
    let after = order.moreLines;
    while (after) {
      const json = await this.request(ORDER_LINES_QUERY, { id: order.order.id, first: ORDER_LINES_PAGE_SIZE, after });
      const page = parseOrderLinesPage(json, order.order.id);
      order.lines.push(...page.lines);
      after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
    }
    order.moreLines = null;
    order.order.grossSales = grossSalesOf(order.lines);
  }

  /** Fetches refund details for every refund ID on the page, in batches. */
  private async attachRefunds(orders: ParsedOrder[]) {
    const ids = orders.flatMap((o) => o.refundIds);
    const byOrder = new Map(orders.map((o) => [o.order.id, o]));
    for (let i = 0; i < ids.length; i += REFUNDS_BATCH_SIZE) {
      const json = await this.request(REFUNDS_QUERY, { ids: ids.slice(i, i + REFUNDS_BATCH_SIZE) });
      for (const node of refundNodes(json)) {
        // Refunds with more than 20 lines: read the rest so refunded tax and quantities are complete.
        let after = node.refundLineItems.pageInfo?.hasNextPage ? (node.refundLineItems.pageInfo.endCursor ?? null) : null;
        while (after) {
          const more = parseRefundLinesPage(await this.request(REFUND_LINES_QUERY, { id: node.id, first: REFUND_LINES_PAGE_SIZE, after }));
          node.refundLineItems.nodes.push(...more.nodes);
          after = more.pageInfo?.hasNextPage ? (more.pageInfo.endCursor ?? null) : null;
        }
        const r = parseRefund(node);
        byOrder.get(r.orderId)?.refunds.push(r);
      }
    }
  }

  async *variants(pageSize = VARIANTS_PAGE_SIZE) {
    let after: string | null = null;
    do {
      const json = await this.request(VARIANTS_QUERY, { first: pageSize, after });
      const page = parseVariantsPage(json);
      yield page.variants;
      after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
    } while (after);
  }
}
