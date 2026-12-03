import { brand } from "@/config/brand";
import { cn } from "@/lib/utils";
import { themeSlots } from "@/themes/slots";

/** The theme's mark (a slot) beside the product name. Colours from --mark-* tokens. */
export async function LogoMark({ className }: { className?: string }) {
  const { Mark } = await themeSlots();
  return <Mark className={className} />;
}

/** Lockup: mark + wordmark, in the sidebar's colours. */
export async function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className="text-[18px] font-bold tracking-[-0.01em] [font-stretch:85%]">{brand.name}</span>
    </span>
  );
}
