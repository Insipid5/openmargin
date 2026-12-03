// Prints headline numbers of the generated demo dataset (sanity check for realism).
import { generateDemoData } from "../src/lib/demo/generate";
import { summarize, toDayKey, addDays } from "../src/lib/metrics";

const end = process.argv[2] ?? toDayKey(new Date(), "America/New_York");
const d = generateDemoData(end);
const variantCost = new Map(d.variants.map((v) => [v.id, v.unitCost ?? v.price * 0.3]));
const cogsByOrder = new Map<string, number>();
for (const l of d.orderLines) cogsByOrder.set(l.orderId, (cogsByOrder.get(l.orderId) ?? 0) + l.quantity * variantCost.get(l.variantId)!);
const firstOrders = new Set<string>();
const seen = new Set<string>();
for (const o of [...d.orders].sort((a, b) => +a.createdAt - +b.createdAt)) {
  if (!seen.has(o.customerId)) { seen.add(o.customerId); firstOrders.add(o.id); }
}
const from = addDays(end, -29);
const day = (x: Date) => toDayKey(x, "America/New_York");
const orders = d.orders.filter((o) => day(o.createdAt) >= from).map((o) => ({ id: o.id, day: day(o.createdAt), customerId: o.customerId, isNewCustomer: firstOrders.has(o.id), grossSales: o.grossSales, discounts: o.discounts, shippingCharged: o.shippingCharged, taxes: o.taxes, gateway: o.gateway, shippingMethod: o.shippingMethod, totalPrice: o.totalPrice, cogs: cogsByOrder.get(o.id)!, units: 1 }));
const ads = d.adInsights.filter((a) => a.date >= from).map((a) => ({ ...a, day: a.date }));
const s = summarize(orders, [], ads, d.settings, 30);
console.log({ totalOrders: d.orders.length, customers: d.customers.length, refunds: d.refunds.length, adRows: d.adInsights.length });
console.log(Object.fromEntries(Object.entries(s).map(([k, v]) => [k, typeof v === "number" ? Math.round(v * 100) / 100 : v])));
