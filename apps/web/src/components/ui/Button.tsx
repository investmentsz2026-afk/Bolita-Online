import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-bold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest focus-visible:ring-offset-2 focus-visible:ring-offset-ivory disabled:pointer-events-none disabled:opacity-50 min-h-[46px] px-4 py-2.5 select-none',
  {
    variants: {
      variant: {
        default:
          'bg-forest text-white border-b-[3px] border-forest-edge shadow-sm hover:bg-forest-hover active:translate-y-[1.5px] active:border-b-[1.5px]',
        secondary:
          'bg-white text-petrol border border-ivory-border border-b-[2.5px] border-b-[#CBD2CE] shadow-sm hover:bg-ivory-warm/70 active:translate-y-[1px]',
        gold:
          'bg-gold text-petrol-deep border-b-[3px] border-gold-edge shadow-sm hover:brightness-95 active:translate-y-[1.5px] active:border-b-[1.5px] font-extrabold',
        outline:
          'border-2 border-forest bg-white/80 text-forest hover:bg-mint-soft active:translate-y-[1px]',
        ghost:
          'bg-transparent text-petrol hover:bg-ivory-warm hover:text-petrol-deep',
        danger:
          'bg-rose-50 text-rose-800 border border-rose-200 border-b-[2.5px] border-b-rose-300 hover:bg-rose-100 active:translate-y-[1px]',
      },
      size: {
        default: 'min-h-[48px] px-5 py-2.5 text-base',
        sm: 'min-h-[44px] px-3.5 py-2 text-xs rounded-xl',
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
