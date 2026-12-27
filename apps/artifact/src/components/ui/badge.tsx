import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold tracking-tight transition-colors select-none whitespace-nowrap',
  {
    variants: {
      variant: {
        default: 'border-border bg-secondary text-secondary-foreground',
        secondary: 'border-border/70 bg-muted text-muted-foreground',
        info: 'border-sky-500/35 bg-sky-500/12 text-sky-300',
        success: 'border-emerald-500/35 bg-emerald-500/12 text-emerald-300',
        warning: 'border-amber-500/35 bg-amber-500/12 text-amber-300',
        destructive: 'border-red-500/40 bg-red-500/12 text-red-300',
        purple: 'border-violet-500/35 bg-violet-500/12 text-violet-300',
        outline: 'border-border text-foreground bg-transparent'
      }
    },
    defaultVariants: {
      variant: 'default'
    }
  }
);

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
