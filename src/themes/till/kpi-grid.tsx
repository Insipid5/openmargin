import { Delta } from "@/components/delta";
import { Info } from "@/components/ui/info";
import { cn } from "@/lib/utils";
import type { KpiItem } from "@/themes/slot-types";

/** Headline figures as torn-off ticket stubs: mono label, condensed figure, change below. */
export function TillKpiGrid({ items, className }: { items: KpiItem[]; className?: string }) {
  return (
    <div className={cn("grid grid-cols-2 gap-2.5 sm:gap-3 md:grid-cols-4", className)}>
      {items.map((k) => (
        <div key={k.label} className="ticket flex min-w-0 flex-col px-4 pt-3 pb-3 sm:px-5">
          <div className="flex items-start gap-1 font-mono text-[10.5px] leading-snug tracking-[0.03em] text-paper-muted uppercase">
            {k.short ? (
              <>
                <span className="sm:hidden">{k.short}</span>
                <span className="hidden sm:inline">{k.label}</span>
              </>
            ) : (
              <span>{k.label}</span>
            )}
            {k.hint ? <Info className="-mt-px normal-case">{k.hint}</Info> : null}
          </div>
          <div className="mt-1 truncate text-[26px] leading-[1.1] display sm:text-[30px]">{k.value}</div>
          <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] leading-snug text-paper-muted">
            {k.delta !== undefined ? <Delta value={k.delta} goodWhen={k.goodWhen} /> : null}
            {k.sub ? <span>{k.sub}</span> : null}
          </div>
        </div>
      ))}
    </div>
  );
}
