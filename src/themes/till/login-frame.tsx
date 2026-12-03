import type { ReactNode } from "react";
import { brand } from "@/config/brand";
import { TillMark } from "./mark";
import { Barcode, Paper } from "./paper";

/** Sign-in as a slip on the blue desk. */
export function TillLoginFrame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-[var(--nav-bg)] px-5 py-10">
      <div className="mb-6 flex items-center gap-2 text-[var(--nav-fg)]">
        <TillMark />
        <span className="text-[19px] font-bold tracking-[-0.01em] [font-stretch:85%]">{brand.name}</span>
      </div>
      <Paper className="w-full max-w-[380px] px-6 pt-6 pb-5">
        <h1 className="rc-big text-[34px]">{title}</h1>
        <hr className="rc-rule" />
        <div className="font-[family-name:var(--font-ui)] text-[13px]">{children}</div>
        <Barcode seed="login" bars={30} className="h-8" />
      </Paper>
    </div>
  );
}
