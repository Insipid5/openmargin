import type { Slots } from "@/themes/slot-types";
import { MeterCampaignBars } from "./campaign-bars";
import { MeterDigestSlip } from "./digest-slip";
import { MeterKpiGrid } from "./kpi-grid";
import { MeterLoginFrame } from "./login-frame";
import { MeterLossStamp } from "./loss-stamp";
import { MeterMark } from "./mark";
import { MeterOrderReceipt } from "./order-receipt";
import { MeterOverviewHero } from "./overview-hero";
import { MeterProductBars } from "./product-bars";
import { MeterProfitBridge } from "./profit-bridge";
import { MeterTodayHero } from "./today-hero";
import { MeterWelcomeHero } from "./welcome-hero";

/** Meter draws every slot itself: screens, dials, faders and meters, no receipts. */
export const meterSlots: Slots = {
  Mark: MeterMark,
  OverviewHero: MeterOverviewHero,
  KpiGrid: MeterKpiGrid,
  OrderReceipt: MeterOrderReceipt,
  ProfitBridge: MeterProfitBridge,
  DigestSlip: MeterDigestSlip,
  LossStamp: MeterLossStamp,
  WelcomeHero: MeterWelcomeHero,
  LoginFrame: MeterLoginFrame,
  ProductBars: MeterProductBars,
  CampaignBars: MeterCampaignBars,
  TodayHero: MeterTodayHero,
};
