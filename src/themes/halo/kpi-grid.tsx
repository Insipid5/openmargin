import { Delta } from "@/components/delta";
import { Info } from "@/components/ui/info";
import { cn } from "@/lib/utils";
import type { KpiItem } from "@/themes/slot-types";

/** Headline figures on one glass sheet, divided by hairlines: quiet label, big light figure, change below. */
export function HaloKpiGrid({ items, className }: { items: KpiItem[]; className?: string }) {
  return (
    <div className={cn("panel", className)}>
      <div className="halo-kpis grid grid-cols-2 md:grid-cols-4">
        {items.map((k) => (
          <div key={k.label} className="flex min-w-0 flex-col px-4 pt-3.5 pb-3.5 sm:px-5">
            <div className="flex items-start gap-1 text-[13px] leading-snug text-muted">
              {k.short ? (
                <>
                  <span className="sm:hidden">{k.short}</span>
                  <span className="hidden sm:inline">{k.label}</span>
                </>
              ) : (
                <span>{k.label}</span>
              )}
              {k.hint ? <Info className="mt-px">{k.hint}</Info> : null}
            </div>
            <div className="mt-1 truncate text-[25px] leading-[1.15] font-[620] tracking-[-0.035em] tabular-nums sm:text-[28px]">{k.value}</div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12.5px] leading-snug text-muted">
              {k.delta !== undefined ? <Delta value={k.delta} goodWhen={k.goodWhen} className="text-[12.5px]" /> : null}
              {k.sub ? <span>{k.sub}</span> : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
