import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[var(--radius-control)] text-[13px] font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary: "bg-primary text-on-primary hover:bg-primary/88",
        accent: "bg-primary text-on-primary hover:bg-primary/88",
        outline: "border-[1.5px] border-fg/80 bg-transparent text-fg hover:bg-fg hover:text-bg",
        ghost: "text-fg-2 hover:bg-surface-2 hover:text-fg",
        danger: "border-[1.5px] border-loss/60 bg-transparent text-loss hover:bg-loss-soft",
        nav: "border-[1.5px] border-[var(--nav-muted)] bg-transparent text-[var(--nav-fg)] hover:bg-[var(--nav-hover)]",
      },
      size: {
        sm: "h-8 px-3",
        md: "h-9 px-4",
        lg: "h-11 px-5 text-sm",
        icon: "size-8",
      },
    },
    defaultVariants: { variant: "outline", size: "md" },
  },
);

export function Button({
  className,
  variant,
  size,
  asChild,
  ...props
}: ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : "button";
  return <Comp data-variant={variant ?? "outline"} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

export { buttonVariants };
