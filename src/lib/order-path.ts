const SHOPIFY_ORDER = "gid://shopify/Order/";

/** URL of an order's receipt page. Shopify order IDs become their number; anything else is URL-encoded. */
export function orderPath(orderId: string): string {
  return `/orders/${encodeURIComponent(orderId.startsWith(SHOPIFY_ORDER) ? orderId.slice(SHOPIFY_ORDER.length) : orderId)}`;
}

/** The stored order ID for a receipt URL segment (the inverse of orderPath). */
export function orderIdFromParam(param: string): string {
  const decoded = decodeURIComponent(param);
  return /^\d+$/.test(decoded) ? `${SHOPIFY_ORDER}${decoded}` : decoded;
}
