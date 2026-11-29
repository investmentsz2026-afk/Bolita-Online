import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-extrabold transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#040A17] disabled:pointer-events-none disabled:opacity-50 min-h-[46px] px-4 py-2.5 select-none cursor-pointer',
  {
    variants: {
      variant: {
        default:
          'btn-shimmer bg-gradient-to-b from-emerald-300 via-emerald-500 to-teal-600 text-[#031A14] border border-emerald-200/80 border-b-[3px] border-b-emerald-800 shadow-[0_0_20px_rgba(16,185,129,0.38)] hover:brightness-105 active:translate-y-[1.5px] active:border-b-[1.5px]',
        secondary:
          'bg-gradient-to-b from-[#132952] to-[#0B1936] text-slate-100 border border-amber-400/45 border-b-[2.5px] border-b-black/60 shadow-[0_4px_16px_rgba(0,0,0,0.45)] hover:border-amber-300/75 active:translate-y-[1px]',
        gold:
          'btn-shimmer bg-gradient-to-b from-yellow-300 via-amber-400 to-amber-500 text-[#050C1B] border border-yellow-200 border-b-[3px] border-b-amber-700 shadow-[0_0_22px_rgba(251,191,36,0.44)] hover:brightness-105 active:translate-y-[1.5px] active:border-b-[1.5px] font-black',
        outline:
          'border-2 border-emerald-400/80 bg-emerald-500/15 text-emerald-300 shadow-[0_0_18px_rgba(16,185,129,0.28)] hover:bg-emerald-500/25 active:translate-y-[1px]',
        ghost:
          'bg-transparent text-slate-200 hover:bg-white/10 hover:text-amber-300',
        danger:
          'btn-shimmer bg-gradient-to-b from-rose-500 via-red-600 to-red-700 text-white border border-rose-300/60 border-b-[3px] border-b-red-900 shadow-[0_0_20px_rgba(225,29,72,0.36)] hover:brightness-110 active:translate-y-[1.5px] active:border-b-[1.5px]',
      },
      size: {
        default: 'min-h-[48px] px-5 py-2.5 text-base',
        sm: 'min-h-[42px] px-3.5 py-2 text-xs rounded-xl',
        lg: 'min-h-[50px] px-6 py-3 text-base',
        full: 'w-full min-h-[48px] px-5 py-3 text-base',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  },
);
Button.displayName = 'Button';
