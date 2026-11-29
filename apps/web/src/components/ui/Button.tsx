import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-extrabold transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFC83D] focus-visible:ring-offset-2 focus-visible:ring-offset-[#030B1B] disabled:pointer-events-none disabled:opacity-50 min-h-[46px] px-4 py-2.5 select-none cursor-pointer',
  {
    variants: {
      variant: {
        default:
          'btn-emerald-3d font-black hover:brightness-105',
        secondary:
          'bg-gradient-to-b from-[#112F68]/95 to-[#081A3D]/95 text-slate-100 border border-[#FFC83D]/40 border-b-[2.5px] border-b-[#020817] shadow-[0_4px_14px_rgba(0,0,0,0.45)] hover:border-[#FFC83D]/70 active:translate-y-[2px]',
        gold:
          'btn-gold-polished font-black',
        outline:
          'border-[1.5px] border-[#16E69A]/75 bg-[#16E69A]/10 text-[#6EE7B7] shadow-[0_0_16px_rgba(22,230,154,0.2)] hover:bg-[#16E69A]/20 active:translate-y-[2px]',
        ghost:
          'bg-transparent text-slate-200 hover:bg-white/10 hover:text-[#FFC83D]',
        danger:
          'bg-gradient-to-b from-rose-500 via-red-600 to-red-700 text-white border border-rose-300/55 border-b-[3px] border-b-red-950 shadow-[0_6px_18px_rgba(225,29,72,0.34)] hover:brightness-110 active:translate-y-[2px] active:border-b-[1px]',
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
