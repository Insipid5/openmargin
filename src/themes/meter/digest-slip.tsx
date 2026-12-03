import type { DigestSlipProps } from "@/themes/slot-types";

/** The digest preview on the instrument's screen: the exact plain text, in mono LEDs. */
export function MeterDigestSlip({ day, text }: DigestSlipProps) {
  return (
    <div className="meter-screen mx-auto w-full max-w-[440px] px-5 pt-4 pb-5">
      <p className="meter-mono meter-dim mb-3 flex justify-between gap-4">
        <span>daily digest</span>
        <span>{day}</span>
      </p>
      <pre data-testid="digest-preview" className="font-[family-name:var(--font-num)] text-[12px] leading-[1.7] break-words whitespace-pre-wrap text-[var(--led)]">
        {text}
      </pre>
    </div>
  );
}
