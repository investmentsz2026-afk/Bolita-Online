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
          'flex min-h-[46px] w-full rounded-xl border bg-white px-3.5 py-2.5 text-base font-medium text-petrol placeholder:text-petrol-soft/80 shadow-inner transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-offset-ivory disabled:cursor-not-allowed disabled:opacity-50',
          hasError
            ? 'border-rose-500 focus-visible:ring-rose-500'
            : 'border-ivory-border focus-visible:border-forest focus-visible:ring-forest',
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Input.displayName = 'Input';
