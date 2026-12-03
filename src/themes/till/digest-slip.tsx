import type { DigestSlipProps } from "@/themes/slot-types";
import { Barcode, Paper } from "./paper";

/** The digest preview as the slip that lands in the inbox: the exact plain text, on paper. */
export function TillDigestSlip({ day, text }: DigestSlipProps) {
  return (
    <Paper className="mx-auto w-full max-w-[440px] px-5 pt-5 pb-4 sm:px-6">
      <pre data-testid="digest-preview" className="font-[inherit] text-[12px] leading-[1.7] break-words whitespace-pre-wrap">
        {text}
      </pre>
      <Barcode seed={day} bars={38} />
    </Paper>
  );
}
