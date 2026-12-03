import { brand } from "@/config/brand";
import { cn } from "@/lib/utils";

export function DemoNotice({ className }: { className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-2 px-4 py-3 text-[13px]", className)}>
      <p className="text-fg-2">
        You are looking at a read-only demo store with generated data. Changes are switched off.
      </p>
      <a href={brand.urls.repo} target="_blank" rel="noreferrer" className="rounded font-medium text-profit hover:underline">
        Deploy your own copy
      </a>
    </div>
  );
}

/** The demo notice in the demo; for an Analyst, a note that their role can only view. */
export function ReadOnlyNotice({ demo, readOnly, className }: { demo: boolean; readOnly: boolean; className?: string }) {
  if (demo) return <DemoNotice className={className} />;
  if (!readOnly) return null;
  return (
    <p role="note" className={cn("rounded-xl border border-border bg-surface-2 px-4 py-3 text-[13px] text-fg-2", className)}>
      Your role is Analyst: you can see everything here but not change it. Ask an owner or admin to make changes.
    </p>
  );
}
