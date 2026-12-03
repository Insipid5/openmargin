import { describeConversion, spendConversions } from "@/lib/data";

/** Says which ad spend in the range was converted from another currency, and at which rates. */
export async function ConversionNotice({ from, to, className }: { from: string; to: string; className?: string }) {
  const conversions = await spendConversions({ from, to });
  if (!conversions.length) return null;
  return (
    <p role="note" data-fx-notice className={`mb-4 rounded-xl border border-border bg-surface-2 px-4 py-2.5 text-[13px] text-fg-2 ${className ?? ""}`}>
      {conversions.map(describeConversion).join(" ")} The original amounts are kept on each day; see Other ad spend and the API.
    </p>
  );
}
