import * as React from 'react';
import { cn } from '../../lib/utils';

export interface InputProps
  extends React.InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, hasError, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          'flex min-h-[46px] w-full rounded-xl border bg-[#071226]/95 px-3.5 py-2.5 text-base font-bold text-white placeholder:text-slate-400/80 shadow-inner transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-offset-[#040A17] disabled:cursor-not-allowed disabled:opacity-50',
          hasError
            ? 'border-rose-500 focus-visible:ring-rose-500'
            : 'border-slate-500/40 focus-visible:border-amber-400 focus-visible:ring-amber-400/50',
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Input.displayName = 'Input';
