import type { ReactNode } from "react";
import { brand } from "@/config/brand";
import { HaloMark } from "./mark";

/** Sign-in: one glass card floating on the bloom. */
export function HaloLoginFrame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-5 py-10">
      <div className="mb-6 flex items-center gap-2.5">
        <HaloMark className="size-7" />
        <span className="text-[19px] font-semibold tracking-[-0.02em]">{brand.name}</span>
      </div>
      <div className="panel w-full max-w-[400px] px-7 pt-7 pb-6">
        <h1 className="text-[28px] leading-[1.05] display">{title}</h1>
        <div className="mt-4 text-[13px]">{children}</div>
      </div>
    </div>
  );
}
