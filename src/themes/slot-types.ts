/**
 * Signature component slots. A theme registers any subset in src/themes/slots.ts;
 * missing slots fall back to Till's. Props are plain data (already computed on the
 * server), so a slot is free to render it as a receipt, a ring or a dot-matrix.
 */
import type { ComponentType, ReactNode } from "react";
import type { OrderReceipt as OrderReceiptData } from "@/lib/metrics/receipt";
import type { BridgeStep } from "@/lib/metrics/bridge";

export interface KpiItem {
  label: string;
  /** Shorter label used below 640 px (e.g. "CAC"). */
  short?: string;
  value: string;
  delta?: number | null;
  goodWhen?: "up" | "down" | "neutral";
  hint?: ReactNode;
  sub?: ReactNode;
}

export interface OverviewHeroProps {
  store: string;
  from: string;
  to: string;
  days: number;
  currency: string;
  netProfit: number;
  netRevenue: number;
  orders: number;
  margin: number | null;
  /** Change in net profit vs the previous period of the same length. */
  delta: number | null;
  /** Cost lines in receipt order; negative values are costs. */
  lines: { label: string; value: number; hint?: string }[];
  mer: number | null;
  breakEven: number | null;
  metaRoas: number | null;
  cac: number | null;
  topProducts: { id: string; title: string; grossProfit: number }[];
  /** Campaigns whose estimated profit is below zero. */
  losing: { count: number; profit: number };
  shopifyTotalSales: number;
  taxes: number;
  /** Tax returned with refunds: Shopify's total sales = net revenue + taxes − refunded tax. */
  refundedTax?: number;
  /** Net profit per day of the range, oldest first (Meter draws it on its LED matrix). */
  daily: { day: string; netProfit: number }[];
  /** The daily profit chart, for themes whose hero holds it (registry: overview.heroHoldsChart). */
  chart?: ReactNode;
}

export interface ProductBarsProps {
  currency: string;
  rows: { id: string; title: string; grossProfit: number; margin: number | null; netSales: number }[];
}

export interface CampaignBarsProps {
  currency: string;
  breakEven: number | null;
  rows: { id: string; name: string; spend: number; adjustedRoas: number | null; estimatedProfit: number | null }[];
}

export interface OrderReceiptProps {
  store: string;
  currency: string;
  order: { id: string; name: string; day: string; cancelled: boolean; test: boolean; gateway: string | null; shippingMethod: string | null };
  receipt: OrderReceiptData;
}

export interface ProfitBridgeProps {
  currency: string;
  from: string;
  to: string;
  previousFrom: string;
  previousTo: string;
  before: number;
  after: number;
  change: { value: number; cents: number };
  steps: (BridgeStep & { previousText: string; currentText: string })[];
}

export interface DigestSlipProps {
  day: string;
  text: string;
}

export interface LossStampProps {
  /** Shown only when this is below zero. */
  amount: number;
  currency: string;
  label?: string;
  className?: string;
}

export interface Slots {
  /** Logo mark beside the product name. */
  Mark: ComponentType<{ className?: string }>;
  /** Overview: the summary of the range (Till: the printing receipt). */
  OverviewHero: ComponentType<OverviewHeroProps>;
  /** Row of headline figures (Till: ticket stubs). */
  KpiGrid: ComponentType<{ items: KpiItem[]; className?: string }>;
  /** /orders/[id]: one order from gross sales to profit. */
  OrderReceipt: ComponentType<OrderReceiptProps>;
  /** /profit-change: what moved net profit. */
  ProfitBridge: ComponentType<ProfitBridgeProps>;
  /** /digest: preview of the daily message. */
  DigestSlip: ComponentType<DigestSlipProps>;
  /** Marks a real loss (Till: red rubber stamp). Renders nothing for zero or profit. */
  LossStamp: ComponentType<LossStampProps>;
  /** /welcome: the opening band, including the page's h1. */
  WelcomeHero: ComponentType<{ title: string; intro: ReactNode }>;
  /** /login: frame around the sign-in form, including the page's h1. */
  LoginFrame: ComponentType<{ title: string; children: ReactNode }>;
  /** Overview: top products by gross profit with their margin (Till: receipt rows; Meter: faders). */
  ProductBars: ComponentType<ProductBarsProps>;
  /** Overview: campaign ROAS against the break-even line (Till: bars; Meter: level meters). */
  CampaignBars: ComponentType<CampaignBarsProps>;
}
