import type { Slots } from "@/themes/slot-types";
import { TillCampaignBars } from "./campaign-bars";
import { TillDigestSlip } from "./digest-slip";
import { TillKpiGrid } from "./kpi-grid";
import { TillLoginFrame } from "./login-frame";
import { TillLossStamp } from "./loss-stamp";
import { TillMark } from "./mark";
import { TillOrderReceipt } from "./order-receipt";
import { TillOverviewHero } from "./overview-hero";
import { TillProductBars } from "./product-bars";
import { TillProfitBridge } from "./profit-bridge";
import { TillTodayHero } from "./today-hero";
import { TillWelcomeHero } from "./welcome-hero";

/** Till implements every slot; it is the fallback for themes that do not (yet). */
export const tillSlots: Slots = {
  Mark: TillMark,
  OverviewHero: TillOverviewHero,
  KpiGrid: TillKpiGrid,
  OrderReceipt: TillOrderReceipt,
  ProfitBridge: TillProfitBridge,
  DigestSlip: TillDigestSlip,
  LossStamp: TillLossStamp,
  WelcomeHero: TillWelcomeHero,
  LoginFrame: TillLoginFrame,
  ProductBars: TillProductBars,
  CampaignBars: TillCampaignBars,
  TodayHero: TillTodayHero,
};
