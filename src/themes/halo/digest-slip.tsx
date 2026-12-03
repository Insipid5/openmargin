import { brand } from "@/config/brand";
import type { DigestSlipProps } from "@/themes/slot-types";
import { HaloMark } from "./mark";

/** The digest preview as it lands: a frosted notification card holding the exact plain text. */
export function HaloDigestSlip({ day, text }: DigestSlipProps) {
  return (
    <div className="halo-note mx-auto w-full max-w-[440px] px-5 pt-4 pb-5">
      <div className="mb-3 flex items-center gap-2.5 text-[13px]">
        <span className="grid size-8 place-items-center rounded-[9px] bg-[var(--surface)] shadow-[var(--rim)]">
          <HaloMark className="size-5" />
        </span>
        <span className="font-semibold">{brand.name}</span>
        <span className="ml-auto text-muted">{day}</span>
      </div>
      <pre data-testid="digest-preview" className="font-[inherit] text-[13px] leading-[1.65] break-words whitespace-pre-wrap text-fg">
        {text}
      </pre>
    </div>
  );
}
