"use client";

import { ButtonHTMLAttributes } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const filledShadow = "shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]";

/* Pill-shaped by default — the app's core button style.
 * Explicit transition properties only (never `transition-all`), strong ease-out curve,
 * instant tactile press scale(0.97) on :active, and touch-action: manipulation. */
export const buttonVariants = cva(
  `inline-flex items-center justify-center font-medium select-none touch-manipulation
   transition-[transform,scale,background-color,color,opacity,box-shadow] duration-[160ms]
   ease-[cubic-bezier(0.23,1,0.32,1)]
   active:scale-[0.97] disabled:opacity-45 disabled:pointer-events-none`,
  {
    variants: {
      variant: {
        primary: `bg-ink text-canvas hover:opacity-90 dark:bg-ink dark:text-canvas ${filledShadow}`,
        secondary:
          "bg-surface text-ink shadow-btn hover:bg-inset aria-expanded:bg-hover aria-pressed:bg-hover",
        ghost: "bg-hover-2 text-ink hover:bg-line-strong",
        accent: `bg-accent text-white hover:bg-accent-ink ${filledShadow}`,
        success: `bg-green text-white hover:brightness-95 ${filledShadow}`,
        /* transparent until hovered — for dense toolbars/action rows */
        quiet: "text-ink-2 hover:bg-hover hover:text-ink aria-pressed:bg-hover aria-pressed:text-ink",
      },
      size: {
        /* compact toolbar pill — fixed height, lighter weight */
        xs: "h-7 rounded-full px-2.5 text-[12px] font-medium leading-none gap-1.5",
        /* canonical action pill — 28px tall, roomy sides */
        sm: "h-7 px-3 text-[12.5px] leading-none rounded-full gap-1.5",
        md: "h-9 px-4 text-[13.5px] leading-none rounded-full gap-2",
      },
    },
    defaultVariants: { variant: "secondary", size: "md" },
  }
);

export type ButtonVariant = NonNullable<VariantProps<typeof buttonVariants>["variant"]>;

export function Button({
  variant,
  size,
  type = "button",
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonVariants>) {
  return <button type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
