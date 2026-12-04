import type { Slots } from "@/themes/slot-types";
import { HaloCampaignBars } from "./campaign-bars";
import { HaloDigestSlip } from "./digest-slip";
import { HaloKpiGrid } from "./kpi-grid";
import { HaloLoginFrame } from "./login-frame";
import { HaloLossStamp } from "./loss-stamp";
import { HaloMark } from "./mark";
import { HaloOrderReceipt } from "./order-receipt";
import { HaloOverviewHero } from "./overview-hero";
import { HaloProductBars } from "./product-bars";
import { HaloProfitBridge } from "./profit-bridge";
import { HaloTodayHero } from "./today-hero";
import { HaloWelcomeHero } from "./welcome-hero";

/** Halo draws every slot itself: no receipts in the glass. */
export const haloSlots: Slots = {
  Mark: HaloMark,
  OverviewHero: HaloOverviewHero,
  KpiGrid: HaloKpiGrid,
  OrderReceipt: HaloOrderReceipt,
  ProfitBridge: HaloProfitBridge,
  DigestSlip: HaloDigestSlip,
  LossStamp: HaloLossStamp,
  WelcomeHero: HaloWelcomeHero,
  LoginFrame: HaloLoginFrame,
  ProductBars: HaloProductBars,
  CampaignBars: HaloCampaignBars,
  TodayHero: HaloTodayHero,
};
