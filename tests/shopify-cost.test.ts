import { describe, expect, it } from "vitest";
import {
  ORDER_LINES_PAGE_SIZE,
  ORDER_LINES_QUERY,
  ORDERS_PAGE_SIZE,
  ORDERS_QUERY,
  REFUNDS_BATCH_SIZE,
  REFUNDS_QUERY,
  REFUND_LINES_PAGE_SIZE,
  REFUND_LINES_QUERY,
  SHOP_QUERY,
  VARIANTS_PAGE_SIZE,
  VARIANTS_QUERY,
} from "@/lib/shopify/queries";

/**
 * Upper-bound estimate of Shopify's *requested* query cost, using the documented
 * rules: an object costs 1, a scalar 0, and a field sized by `first:` (or a list of
 * `ids`) costs 2 + size × (cost of one item); pageInfo is treated as free.
 * Shopify rejects queries above 1,000 points with MAX_COST_EXCEEDED.
 */
function estimateCost(query: string, vars: Record<string, unknown>): number {
  const body = query.slice(query.indexOf("{")); // variable definitions never contain "{"
  const tokens = body.match(/\.\.\.|[A-Za-z_$][\w$]*|\d+|\(|\)|\{|\}|:|[^\s]/g) ?? [];
  let i = 0;

  const size = (args: string[]): number | null => {
    const text = args.join(" ");
    const first = /first : (\$?\w+)/.exec(text)?.[1];
    if (first) return first.startsWith("$") ? Number(vars[first.slice(1)]) : Number(first);
    const ids = /ids : (\$\w+)/.exec(text)?.[1];
    if (ids) return (vars[ids.slice(1)] as unknown[]).length;
    return null;
  };

  function selection(): number {
    // assumes tokens[i] === "{"
    i++;
    let total = 0;
    while (tokens[i] !== "}") {
      if (tokens[i] === "...") {
        i += 3; // ... on Type
        total += selection();
        continue;
      }
      i++; // field name
      let args: string[] = [];
      if (tokens[i] === "(") {
        let depth = 0;
        do {
          if (tokens[i] === "(") depth++;
          if (tokens[i] === ")") depth--;
          args.push(tokens[i]!);
          i++;
        } while (depth > 0);
      }
      if (tokens[i] === "{" && tokens[i - 1] === "pageInfo") {
        selection(); // pageInfo: one small object per connection, not per item
        continue;
      }
      if (tokens[i] === "{") {
        const child = selection();
        const n = size(args);
        total += n === null ? 1 + child : 2 + n * child;
      }
      args = [];
    }
    i++;
    return total;
  }
  return selection();
}

describe("Shopify query cost stays under the 1,000-point cap", () => {
  const cases: [string, string, Record<string, unknown>][] = [
    ["orders page", ORDERS_QUERY, { first: ORDERS_PAGE_SIZE }],
    ["extra line items", ORDER_LINES_QUERY, { first: ORDER_LINES_PAGE_SIZE }],
    ["refund details", REFUNDS_QUERY, { ids: Array.from({ length: REFUNDS_BATCH_SIZE }, (_, k) => `gid://shopify/Refund/${k}`) }],
    ["extra refund lines", REFUND_LINES_QUERY, { first: REFUND_LINES_PAGE_SIZE }],
    ["variants page", VARIANTS_QUERY, { first: VARIANTS_PAGE_SIZE }],
    ["shop", SHOP_QUERY, {}],
  ];
  for (const [name, query, vars] of cases) {
    it(name, () => {
      const cost = estimateCost(query, vars);
      expect(cost).toBeGreaterThan(0);
      expect(cost).toBeLessThanOrEqual(1000);
    });
  }

  it("the estimator catches the old query shape (50 orders with nested refunds)", () => {
    const old = `query Orders($first: Int!) { orders(first: $first) { nodes { id lineItems(first: 100) { nodes { id product { id } } }
      refunds(first: 20) { id refundLineItems(first: 100) { nodes { quantity lineItem { id } } } } } } }`;
    expect(estimateCost(old, { first: 50 })).toBeGreaterThan(100_000);
  });
});
