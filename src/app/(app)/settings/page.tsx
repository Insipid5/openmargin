import Link from "next/link";
import { ReadOnlyNotice } from "@/components/demo-notice";
import { DeleteDataForm, EraseCustomerForm } from "@/components/privacy-forms";
import { SettingsForm } from "@/components/settings-form";
import { PageHeader } from "@/components/shell/page-header";
import { ThemePicker } from "@/components/theme/theme-picker";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { isDemo, requireViewer } from "@/lib/auth";
import { getSettings, listCostKeys } from "@/lib/data";

export const metadata = { title: "Costs & settings" };

const COMMON_GATEWAYS = ["shopify_payments", "paypal"];

export default async function SettingsPage() {
  const viewer = await requireViewer();
  const demo = isDemo();
  const readOnly = !viewer.canEdit;
  const [s, keys] = await Promise.all([getSettings(), listCostKeys()]);
  const gateways = [...new Set([...COMMON_GATEWAYS, ...keys.gateways, ...Object.keys(s.gatewayFees)])];
  const shippingMethods = [...new Set([...keys.shippingMethods, ...Object.keys(s.shippingRates)])];

  return (
    <>
      <PageHeader
        title="Costs & settings"
        description={
          <>
            The costs Shopify does not know about. Every report recalculates from these the moment you save. For shipping by country, weight and carrier, pick fees, channel
            fees and dated expenses, use{" "}
            <Link href="/costs" className="font-medium text-profit hover:underline">
              Cost rules
            </Link>
            : a matching rule wins over these.
          </>
        }
      />
      <ReadOnlyNotice demo={demo} readOnly={readOnly} className="mb-4" />
      <Panel className="mb-4" aria-labelledby="appearance-title">
        <PanelHeader title={<span id="appearance-title">Appearance</span>} description="How the dashboard looks in this browser. Numbers and reports are the same in every theme." />
        <ThemePicker canSetDefault={!readOnly} />
      </Panel>
      <SettingsForm
        disabled={readOnly}
        gateways={gateways}
        shippingMethods={shippingMethods}
        values={{
          currency: s.currency,
          timezone: s.timezone,
          paymentFeePercent: s.paymentFeePercent,
          paymentFeeFixed: s.paymentFeeFixed,
          gatewayFees: s.gatewayFees,
          fulfilmentCostPerOrder: s.fulfilmentCostPerOrder,
          shippingRates: s.shippingRates,
          shippingCostFromCharged: s.shippingCostFromCharged,
          monthlyFixedCosts: s.monthlyFixedCosts,
          defaultCogsPercent: s.defaultCogsPercent,
        }}
      />
      <Panel className="mt-4" aria-labelledby="privacy-title">
        <PanelHeader
          title={<span id="privacy-title">Data &amp; privacy</span>}
          description="No customer names, emails or addresses are fetched from Shopify; customers are stored as keyed hashes of their Shopify ID. Use these when a customer asks to be erased, or to remove what has been synced."
        />
        <EraseCustomerForm disabled={readOnly} />
        <div className="rule-t">
          <DeleteDataForm disabled={readOnly} />
        </div>
      </Panel>
    </>
  );
}
