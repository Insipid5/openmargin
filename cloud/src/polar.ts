/**
 * The parts of Polar's subscription webhooks that cloud control needs.
 * Event reference: polar.sh/docs/integrate/webhooks/events.
 */

export const HANDLED_EVENTS = [
  "subscription.created",
  "subscription.active",
  "subscription.updated",
  "subscription.canceled",
  "subscription.uncanceled",
  "subscription.revoked",
] as const;

export type SubscriptionEventType = (typeof HANDLED_EVENTS)[number];

export interface SubscriptionEvent {
  type: SubscriptionEventType;
  /** Event time from the payload (ISO), used to ignore stale, out-of-order deliveries. */
  timestamp: Date;
  subscriptionId: string;
  status: string;
  productId: string;
  customerId: string;
  email: string;
  name?: string;
  cancelAtPeriodEnd: boolean;
  currentPeriodEnd?: Date;
}

export class PayloadError extends Error {}

const str = (v: unknown): string | undefined => (typeof v === "string" && v.length > 0 ? v : undefined);
const date = (v: unknown): Date | undefined => {
  const s = str(v);
  if (!s) return undefined;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? undefined : d;
};

/** Returns null for event types cloud control does not act on (they are acknowledged with 202). */
export function parseEvent(raw: unknown): SubscriptionEvent | null {
  if (!raw || typeof raw !== "object") throw new PayloadError("payload is not an object");
  const { type, timestamp, data } = raw as Record<string, unknown>;
  if (typeof type !== "string") throw new PayloadError("missing type");
  if (!(HANDLED_EVENTS as readonly string[]).includes(type)) return null;
  if (!data || typeof data !== "object") throw new PayloadError("missing data");
  const d = data as Record<string, unknown>;
  const customer = (d.customer && typeof d.customer === "object" ? d.customer : {}) as Record<string, unknown>;
  const product = (d.product && typeof d.product === "object" ? d.product : {}) as Record<string, unknown>;

  const subscriptionId = str(d.id);
  const productId = str(d.product_id) ?? str(product.id);
  const customerId = str(d.customer_id) ?? str(customer.id);
  const email = str(customer.email);
  const status = str(d.status);
  if (!subscriptionId || !productId || !customerId || !email || !status) {
    throw new PayloadError("subscription payload lacks id, product, customer, email or status");
  }
  return {
    type: type as SubscriptionEventType,
    timestamp: date(timestamp) ?? date(d.modified_at) ?? new Date(),
    subscriptionId,
    status,
    productId,
    customerId,
    email: email.toLowerCase(),
    name: str(customer.name),
    cancelAtPeriodEnd: d.cancel_at_period_end === true,
    currentPeriodEnd: date(d.current_period_end),
  };
}
