import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Panel({ className, ...props }: ComponentProps<"section">) {
  return <section className={cn("panel min-w-0", className)} {...props} />;
}

export function PanelHeader({
  title,
  description,
  actions,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-5 pt-[18px] pb-3 sm:flex-nowrap", className)}>
      <div className="min-w-[min(100%,15rem)] flex-1">
        <h2 className="text-[16px] leading-snug font-semibold tracking-[-0.005em] text-fg">{title}</h2>
        {description ? <p className="mt-0.5 max-w-[80ch] text-[13px] leading-snug text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">{actions}</div> : null}
    </header>
  );
}
