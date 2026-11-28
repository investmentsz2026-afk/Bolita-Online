import React from 'react';
import { cn } from '../lib/utils';

interface BrandLogoProps {
  variant?: 'full' | 'symbol';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

/**
 * Componente de identidad de marca oficial de Bolita Online:
 * Muestra el logo oficial con corona dorada, orbe central y anillo cósmico.
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({
  variant = 'full',
  size = 'md',
  className,
}) => {
  if (variant === 'symbol') {
    const dimClass =
      size === 'sm'
        ? 'h-8 w-8'
        : size === 'lg'
          ? 'h-11 w-11'
          : 'h-9 w-9';

    return (
      <span
        className={cn(
          'inline-flex shrink-0 items-center justify-center rounded-xl overflow-hidden shadow-xs border border-gold-edge/50 bg-[#071329]',
          dimClass,
          className,
        )}
        aria-hidden="true"
      >
        <img
          src="/brand/logo-official.png"
          alt="Bolita Online"
          className="h-full w-full object-cover select-none"
        />
      </span>
    );
  }

  const badgeDim =
    size === 'sm' ? 'h-8 w-8' : size === 'lg' ? 'h-12 w-12 sm:h-14 sm:w-14' : 'h-10 w-10';

  return (
    <div className={cn('inline-flex items-center gap-2.5', className)}>
      <span
        className={cn(
          'inline-flex shrink-0 items-center justify-center rounded-xl overflow-hidden shadow-sm border border-gold-edge/50 bg-[#071329]',
          badgeDim,
        )}
        aria-hidden="true"
      >
        <img
          src="/brand/logo-official.png"
          alt="Bolita Online"
          className="h-full w-full object-cover select-none"
        />
      </span>
      <span className="flex flex-col text-left leading-tight">
        <span className="font-black text-petrol tracking-tight text-base sm:text-lg">
          Bolita <span className="text-forest">Online</span>
        </span>
        <span className="text-[9px] font-extrabold uppercase tracking-widest text-gold-dark">
          Sorteos Criptográficos
        </span>
      </span>
    </div>
  );
};
