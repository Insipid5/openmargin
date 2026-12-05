/**
 * Units of a refund line whose cost of goods comes back: the ones Shopify restocked.
 * Refunds synced before 0.6.0 carry no flag and count as restocked, as they always did.
 */
export function restockedQuantity(line: { quantity: number; restocked?: boolean | null }): number {
  return line.restocked === false ? 0 : line.quantity;
}
