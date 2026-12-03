/**
 * Reads the per-gateway fee and per-shipping-method rate fields of the settings form
 * (`gateway[paypal][percent]`, `shipping[Standard]`).
 *
 * The names in brackets come from the request, so the results are built on objects
 * without a prototype and reserved names are refused: `gateway[__proto__][percent]`
 * must never write to Object.prototype.
 */
export interface CostOverrides {
  gatewayFees: Record<string, { percent: number; fixed: number }>;
  shippingRates: Record<string, number>;
}

const RESERVED = new Set(["__proto__", "prototype", "constructor"]);
const MAX_NAME = 120;
const MAX_ENTRIES = 200;

function checkName(name: string): string {
  if (RESERVED.has(name) || name.length > MAX_NAME) throw new Error("That gateway or shipping method name cannot be used.");
  return name;
}

export function parseCostOverrides(entries: Iterable<[string, unknown]>): CostOverrides {
  const gatewayFees: CostOverrides["gatewayFees"] = Object.create(null);
  const shippingRates: CostOverrides["shippingRates"] = Object.create(null);
  let seen = 0;
  for (const [field, value] of entries) {
    const text = String(value).trim();
    if (text === "") continue;
    const gw = /^gateway\[(.+)\]\[(percent|fixed)\]$/.exec(field);
    const rate = gw ? null : /^shipping\[(.+)\]$/.exec(field);
    if (!gw && !rate) continue;
    if (++seen > MAX_ENTRIES * 2) throw new Error("Too many gateway or shipping overrides.");
    if (gw) {
      const name = checkName(gw[1]!);
      const entry = Object.hasOwn(gatewayFees, name) ? gatewayFees[name]! : (gatewayFees[name] = { percent: NaN, fixed: NaN });
      entry[gw[2] as "percent" | "fixed"] = Number(text);
    } else if (rate) {
      shippingRates[checkName(rate[1]!)] = Number(text);
    }
  }
  // A gateway override needs both parts; fill a missing part with 0.
  for (const fee of Object.values(gatewayFees)) {
    if (Number.isNaN(fee.percent)) fee.percent = 0;
    if (Number.isNaN(fee.fixed)) fee.fixed = 0;
  }
  // Plain objects again (own properties only), for validation and JSON storage.
  return { gatewayFees: { ...gatewayFees }, shippingRates: { ...shippingRates } };
}
