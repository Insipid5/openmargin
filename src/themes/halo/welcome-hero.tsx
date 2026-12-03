import type { ReactNode } from "react";
import { HaloRing } from "./ring";

/** Headline and the ring with round example numbers. */
export function HaloWelcomeHero({ title, intro }: { title: string; intro: ReactNode }) {
  return (
    <section className="overflow-hidden">
      <div className="mx-auto grid max-w-[1120px] items-center gap-8 px-6 pt-10 pb-12 lg:grid-cols-[1fr_360px] lg:pt-14 lg:pb-16">
        <div>
          <h1 className="max-w-[16ch] text-[44px] leading-[0.98] text-balance display sm:text-[68px]">{title}</h1>
          <div className="mt-5 max-w-[52ch] text-[15.5px] leading-relaxed text-fg-2">{intro}</div>
        </div>
        <div className="mx-auto" aria-hidden>
          <HaloRing
            size={320}
            width={30}
            revenue={165000}
            costs={[64000, 16500, 6500, 51000, 11500]}
            currency="USD"
            label="Net profit, example store"
            centerClass="text-[46px]"
            sub={<span className="text-profit">9.4% of revenue kept</span>}
            ariaLabel="Example: net profit 15,500 from 165,000 revenue"
          />
        </div>
      </div>
    </section>
  );
}
