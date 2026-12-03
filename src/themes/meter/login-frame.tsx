import type { ReactNode } from "react";
import { brand } from "@/config/brand";
import { MeterMark } from "./mark";

/** Sign-in as a small device: the name on the dot-matrix screen, the form on the aluminium below. */
export function MeterLoginFrame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-5 py-10">
      <div className="meter-device w-full max-w-[400px] px-4 pt-3.5 pb-6">
        <div className="meter-mono flex items-center gap-3 px-1 text-muted">
          <MeterMark className="size-5" />
          <span>om-1 profit meter</span>
          <i className="ml-auto size-2 rounded-full bg-[var(--fg)]" />
        </div>
        <div className="meter-screen mt-2 px-5 pt-4 pb-4">
          <p className="meter-mono meter-dim">locked</p>
          <p className="meter-dot mt-1 text-[38px]" aria-hidden>
            {brand.name.toLowerCase()}
          </p>
        </div>
        <div className="mt-5 px-2">
          <h1 className="text-[24px] leading-[1.1] display">{title}</h1>
          <div className="mt-3 text-[13px]">{children}</div>
        </div>
      </div>
    </div>
  );
}
