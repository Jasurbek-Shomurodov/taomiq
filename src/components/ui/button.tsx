// shadcn/ui button (base-nova, Base UI), restyled with the brand's .btn shapes from globals.css and the back-office
// kit colours (--adm-*, light and dark).
// Admin only: the public site keeps its own hand-written buttons (eslint.config.mjs enforces it).
import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  // .btn: control radius, padding, weight and press feedback. 44 px is the minimum touch height.
  "btn min-h-11 select-none disabled:pointer-events-none disabled:opacity-60",
  {
    variants: {
      variant: {
        default: "bg-adm-accent text-adm-on-accent hover:bg-(--adm-accent-hover)",
        outline: "btn-outline text-adm-accent-ink",
        destructive: "bg-adm-negative text-adm-on-accent hover:bg-adm-negative/90",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

function Button({
  className,
  variant = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return <ButtonPrimitive data-slot="button" className={cn(buttonVariants({ variant, className }))} {...props} />;
}

export { Button, buttonVariants };
