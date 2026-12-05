/**
 * Shopify Admin GraphQL queries.
 *
 * Shopify rejects any single query whose *requested* cost is above 1,000 points
 * (MAX_COST_EXCEEDED), and the requested cost counts every connection at its full
 * `first:` size: a connection costs 2 + first × (cost of one node), an object 1,
 * a scalar 0. The bucket is refunded down to the actual cost afterwards, so small
 * real orders stay cheap; only the worst case has to fit under the cap.
 *
 * Budget (estimated with that rule by tests/shopify-cost.test.ts, which fails above 1,000):
 *   ORDERS_QUERY         8 orders, 10 line items each, refunds as IDs   ≈ 750
 *   ORDER_LINES_QUERY    100 more line items of one order               ≈ 700
 *   REFUNDS_QUERY        8 refunds with up to 20 lines each             ≈ 800
 *   REFUND_LINES_QUERY   100 more lines of one refund                   ≈ 300
 *   VARIANTS_QUERY       200 variants                                   ≈ 800
 * Orders with more than 10 line items, refund details, and refunds with more than
 * 20 lines are fetched with the follow-up queries. If Shopify still refuses the
 * orders query as too expensive, the client halves the page size and retries. These numbers need confirming against a live store
 * (read `extensions.cost.requestedQueryCost`).
 */

export const ORDERS_PAGE_SIZE = 8;
export const ORDER_LINES_FIRST = 10;
export const ORDER_LINES_PAGE_SIZE = 100;
export const REFUNDS_BATCH_SIZE = 6;
export const REFUND_LINES_PAGE_SIZE = 100;
export const VARIANTS_PAGE_SIZE = 200;

const money = "shopMoney { amount }";

const LINE_ITEM_FIELDS = /* GraphQL */ `
  id
  title
  variantTitle
  sku
  quantity
  isGiftCard
  product { id }
  variant { id }
  originalUnitPriceSet { ${money} }
  totalDiscountSet { ${money} }
`;

/**
 * The orders page. `withAddress: false` leaves out the ship-to country: Shopify refuses
 * `shippingAddress` to apps without protected customer data access to addresses, and the
 * client then falls back to the query without it (country-based shipping rules cannot match).
 * Only the country code is read; no name, street or postcode. `withFees` reads the processing
 * fees Shopify Payments charged on each transaction, so the payment fee is the real one, not an estimate.
 */
export function ordersQuery(withAddress = true, withFees = true) {
  return /* GraphQL */ `
  query Orders($first: Int!, $after: String, $query: String) {
    orders(first: $first, after: $after, query: $query, sortKey: UPDATED_AT) {
      pageInfo { hasNextPage endCursor }
      nodes {
        id
        name
        createdAt
        updatedAt
        cancelledAt
        test
        currencyCode
        taxesIncluded
        displayFinancialStatus
        paymentGatewayNames
        totalWeight
        sourceName
        app { name }
        ${withAddress ? "shippingAddress { countryCodeV2 }" : ""}
        subtotalPriceSet { ${money} }
        totalDiscountsSet { ${money} }
        totalShippingPriceSet { ${money} }
        totalTaxSet { ${money} }
        totalPriceSet { ${money} }
        customer {
          id
          orders(first: 1, sortKey: CREATED_AT) { nodes { createdAt } }
        }
        shippingLines(first: 1) { nodes { title source } }
        transactions(first: 5) { kind status gateway ${withFees ? "fees { amount { amount currencyCode } }" : ""} }
        lineItems(first: ${ORDER_LINES_FIRST}) {
          pageInfo { hasNextPage endCursor }
          nodes { ${LINE_ITEM_FIELDS} }
        }
        refunds(first: 10) { id }
      }
    }
  }
`;
}

export const ORDERS_QUERY = ordersQuery(true);
export const ORDERS_QUERY_NO_ADDRESS = ordersQuery(false);
/** Without the processing fees Shopify Payments charged: for API versions or apps that are refused them. */
export const ORDERS_QUERY_NO_FEES = ordersQuery(true, false);
export const ORDERS_QUERY_NO_ADDRESS_NO_FEES = ordersQuery(false, false);

/** The rest of an order's line items, for orders with more than ORDER_LINES_FIRST. */
export const ORDER_LINES_QUERY = /* GraphQL */ `
  query OrderLines($id: ID!, $first: Int!, $after: String) {
    order(id: $id) {
      lineItems(first: $first, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes { ${LINE_ITEM_FIELDS} }
      }
    }
  }
`;

const REFUND_LINE_FIELDS = `quantity restocked lineItem { id isGiftCard } subtotalSet { ${money} } totalTaxSet { ${money} }`;

/** Refund details by ID: money returned, the tax inside it, and which line items. */
export const REFUNDS_QUERY = /* GraphQL */ `
  query Refunds($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on Refund {
        id
        createdAt
        order { id }
        totalRefundedSet { ${money} }
        refundLineItems(first: 20) {
          pageInfo { hasNextPage endCursor }
          nodes { ${REFUND_LINE_FIELDS} }
        }
        refundShippingLines(first: 4) {
          nodes { taxAmountSet { ${money} } }
        }
      }
    }
  }
`;

/** The rest of a refund's line items, for refunds with more than 20. */
export const REFUND_LINES_QUERY = /* GraphQL */ `
  query RefundLines($id: ID!, $first: Int!, $after: String) {
    node(id: $id) {
      ... on Refund {
        refundLineItems(first: $first, after: $after) {
          pageInfo { hasNextPage endCursor }
          nodes { ${REFUND_LINE_FIELDS} }
        }
      }
    }
  }
`;

export const VARIANTS_QUERY = /* GraphQL */ `
  query Variants($first: Int!, $after: String) {
    productVariants(first: $first, after: $after) {
      pageInfo { hasNextPage endCursor }
      nodes {
        id
        title
        sku
        price
        product { id title }
        inventoryItem { unitCost { amount currencyCode } }
      }
    }
  }
`;

export const SHOP_QUERY = /* GraphQL */ `
  query Shop {
    shop { name currencyCode ianaTimezone myshopifyDomain }
    currentAppInstallation { accessScopes { handle } }
  }
`;
