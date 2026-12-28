import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 cursor-pointer select-none',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground shadow-xs hover:bg-primary/90',
        destructive: 'bg-destructive/15 text-red-300 border border-red-500/40 hover:bg-destructive/25',
        outline: 'border border-border bg-secondary/45 text-foreground hover:bg-accent hover:text-accent-foreground',
        secondary: 'bg-secondary text-secondary-foreground border border-border/80 hover:bg-secondary/80',
        ghost: 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
        success: 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/25',
        active: 'bg-sky-500/18 text-sky-200 border border-sky-400/55 hover:bg-sky-500/24',
        link: 'text-primary underline-offset-4 hover:underline'
      },
      size: {
        default: 'min-h-10 h-10 px-4 py-2 text-[13.5px] font-semibold',
        sm: 'min-h-9 h-9 px-3.5 py-1.5 text-[13px]',
        xs: 'min-h-9 h-9 px-3 py-1.5 text-[12.5px] rounded-md',
        lg: 'min-h-11 h-11 px-5 py-2.5 text-[14px] font-semibold',
        icon: 'h-9 w-9 p-0',
        iconXs: 'h-9 w-9 p-0 rounded-md'
      }
    },
    defaultVariants: {
      variant: 'outline',
      size: 'sm'
    }
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, type = 'button', ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        type={asChild ? undefined : type}
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = 'Button';

export { Button, buttonVariants };
