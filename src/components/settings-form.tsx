"use client";

import { useActionState, type ReactNode } from "react";
import { saveSettingsAction } from "@/app/actions";
import { FormMessage } from "@/components/connect-forms";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";

export interface SettingsValues {
  currency: string;
  timezone: string;
  paymentFeePercent: number;
  paymentFeeFixed: number;
  gatewayFees: Record<string, { percent: number; fixed: number }>;
  fulfilmentCostPerOrder: number;
  shippingRates: Record<string, number>;
  shippingCostFromCharged: boolean;
  monthlyFixedCosts: number;
  defaultCogsPercent: number;
}

function Section({ title, description, children }: { title: string; description: ReactNode; children: ReactNode }) {
  return (
    <div className="grid gap-4 border-t border-border px-5 py-5 first:border-t-0 md:grid-cols-[260px_1fr] md:gap-10">
      <div>
        <h2 className="text-[14px] font-semibold tracking-[-0.01em]">{title}</h2>
        <p className="mt-1 text-[13px] leading-relaxed text-muted">{description}</p>
      </div>
      <div className="grid max-w-[560px] gap-4">{children}</div>
    </div>
  );
}

const GATEWAY_NAMES: Record<string, string> = { shopify_payments: "Shopify Payments", paypal: "PayPal", klarna: "Klarna", stripe: "Stripe" };
const prettyGateway = (g: string) => GATEWAY_NAMES[g] ?? g.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

export function SettingsForm({
  values,
  gateways,
  shippingMethods,
  disabled,
}: {
  values: SettingsValues;
  gateways: string[];
  shippingMethods: string[];
  disabled?: boolean;
}) {
  const [state, action, pending] = useActionState(saveSettingsAction, {});
  const c = values.currency;

  return (
    <form action={action}>
      <Panel>
        <Section title="Store" description="Reports use this currency and count days in this timezone. Both are copied from Shopify when you connect.">
          <div className="grid gap-4 sm:grid-cols-[120px_1fr]">
            <Field label="Currency" htmlFor="currency">
              <Input id="currency" name="currency" defaultValue={values.currency} maxLength={3} required disabled={disabled} className="uppercase" />
            </Field>
            <Field label="Timezone" htmlFor="timezone" hint="IANA name, e.g. Europe/Zurich">
              <Input id="timezone" name="timezone" defaultValue={values.timezone} required disabled={disabled} />
            </Field>
          </div>
        </Section>

        <Section
          title="Payment fees"
          description="Charged on the order total including tax and shipping. The default matches Shopify Payments (2.9% + 0.30); override any gateway that costs more."
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Default fee %" htmlFor="paymentFeePercent">
              <Input id="paymentFeePercent" name="paymentFeePercent" type="number" step="0.01" min="0" defaultValue={values.paymentFeePercent} disabled={disabled} />
            </Field>
            <Field label={`Default fixed fee (${c})`} htmlFor="paymentFeeFixed">
              <Input id="paymentFeeFixed" name="paymentFeeFixed" type="number" step="0.01" min="0" defaultValue={values.paymentFeeFixed} disabled={disabled} />
            </Field>
          </div>
          {gateways.length ? (
            <div className="overflow-hidden rounded-lg border border-border">
              <table className="w-full text-[13px]">
                <caption className="sr-only">Fee per payment gateway</caption>
                <thead className="bg-surface-2 text-muted label">
                  <tr>
                    <th scope="col" className="px-3 py-2 text-left font-medium">
                      Gateway
                    </th>
                    <th scope="col" className="px-3 py-2 text-left font-medium">
                      Fee %
                    </th>
                    <th scope="col" className="px-3 py-2 text-left font-medium">
                      Fixed ({c})
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {gateways.map((g) => (
                    <tr key={g} className="rule-t">
                      <th scope="row" className="px-3 py-2 text-left font-medium">
                        {prettyGateway(g)}
                      </th>
                      <td className="px-3 py-1.5">
                        <Input
                          aria-label={`${prettyGateway(g)} fee percent`}
                          name={`gateway[${g}][percent]`}
                          type="number"
                          step="0.01"
                          min="0"
                          placeholder={String(values.paymentFeePercent)}
                          defaultValue={values.gatewayFees[g]?.percent}
                          disabled={disabled}
                          className="h-8"
                        />
                      </td>
                      <td className="px-3 py-1.5">
                        <Input
                          aria-label={`${prettyGateway(g)} fixed fee`}
                          name={`gateway[${g}][fixed]`}
                          type="number"
                          step="0.01"
                          min="0"
                          placeholder={String(values.paymentFeeFixed)}
                          defaultValue={values.gatewayFees[g]?.fixed}
                          disabled={disabled}
                          className="h-8"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-muted">Gateways appear here after the first Shopify sync. Leave a row empty to use the default.</p>
          )}
        </Section>

        <Section
          title="Shipping and fulfilment"
          description="What it costs you to get an order out of the door. Set a carrier cost per Shopify shipping method; methods without one use what the customer paid for shipping."
        >
          <Field label={`Fulfilment cost per order (${c})`} htmlFor="fulfilmentCostPerOrder" hint="Picking, packing and packaging. Added to every order.">
            <Input id="fulfilmentCostPerOrder" name="fulfilmentCostPerOrder" type="number" step="0.01" min="0" defaultValue={values.fulfilmentCostPerOrder} disabled={disabled} />
          </Field>
          {shippingMethods.length ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {shippingMethods.map((m) => (
                <Field key={m} label={`${m} carrier cost (${c})`} htmlFor={`ship-${m}`}>
                  <Input
                    id={`ship-${m}`}
                    name={`shipping[${m}]`}
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="Shipping charged"
                    defaultValue={values.shippingRates[m]}
                    disabled={disabled}
                  />
                </Field>
              ))}
            </div>
          ) : null}
          <label className="flex items-start gap-2.5 text-[13px]">
            <input
              type="checkbox"
              name="shippingCostFromCharged"
              defaultChecked={values.shippingCostFromCharged}
              disabled={disabled}
              className="mt-0.5 size-4 rounded accent-[var(--profit)]"
            />
            <span>
              <span className="font-medium">Use shipping charged as the carrier cost</span>
              <span className="block text-xs text-muted">For methods without a rate above. Turn off to count those as free to ship.</span>
            </span>
          </label>
        </Section>

        <Section title="Product costs" description="Used for variants that have no unit cost in Shopify (Products › variant › Cost per item).">
          <Field label="Default COGS, % of selling price" htmlFor="defaultCogsPercent">
            <Input id="defaultCogsPercent" name="defaultCogsPercent" type="number" step="0.1" min="0" max="100" defaultValue={values.defaultCogsPercent} disabled={disabled} className="max-w-40" />
          </Field>
        </Section>

        <Section title="Fixed costs" description="Apps, salaries, rent, software. Spread evenly across days, so a 7-day range carries 7 days of costs.">
          <Field label={`Monthly fixed costs (${c})`} htmlFor="monthlyFixedCosts">
            <Input id="monthlyFixedCosts" name="monthlyFixedCosts" type="number" step="1" min="0" defaultValue={values.monthlyFixedCosts} disabled={disabled} className="max-w-52" />
          </Field>
        </Section>

        <div className="flex items-center justify-end gap-4 border-t border-border bg-surface-2/50 px-5 py-3">
          <FormMessage state={state} />
          <Button type="submit" variant="primary" disabled={disabled || pending}>
            {pending ? "Saving…" : "Save settings"}
          </Button>
        </div>
      </Panel>
    </form>
  );
}
