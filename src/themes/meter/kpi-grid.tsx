import { Delta } from "@/components/delta";
import { Info } from "@/components/ui/info";
import { cn } from "@/lib/utils";
import type { KpiItem } from "@/themes/slot-types";

/** Headline figures as recessed modules: engraved lowercase label, plain figure, change below. */
export function MeterKpiGrid({ items, className }: { items: KpiItem[]; className?: string }) {
  return (
    <div className={cn("grid grid-cols-2 gap-2.5 md:grid-cols-4", className)}>
      {items.map((k) => (
        <div key={k.label} className="meter-module flex min-w-0 flex-col px-3.5 pt-3 pb-3 sm:px-4">
          <div className="meter-mono flex items-start gap-1 leading-snug text-muted">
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
          <div className="mt-1.5 truncate text-[24px] leading-[1.1] font-[620] tracking-[-0.035em] tabular-nums sm:text-[27px]">{k.value}</div>
          <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] leading-snug text-muted">
            {k.delta !== undefined ? <Delta value={k.delta} goodWhen={k.goodWhen} /> : null}
            {k.sub ? <span>{k.sub}</span> : null}
          </div>
        </div>
      ))}
    </div>
  );
}
