import React from 'react';
import { cn } from '../lib/utils';

interface BrandLogoProps {
  variant?: 'full' | 'symbol';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

/**
 * Componente de identidad de marca oficial de Bolita Online:
 * Logo oficial con corona dorada, orbe central y anillo cósmico sobre fondo oscuro de lujo.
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
          'inline-flex shrink-0 items-center justify-center rounded-xl overflow-hidden shadow-[0_0_14px_rgba(251,191,36,0.35)] border border-amber-400/60 bg-[#071329]',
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
          'inline-flex shrink-0 items-center justify-center rounded-xl overflow-hidden shadow-[0_0_16px_rgba(251,191,36,0.38)] border border-amber-400/65 bg-[#071329]',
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
        <span className="font-black text-white tracking-tight text-base sm:text-lg">
          Bolita <span className="text-amber-400 drop-shadow-[0_0_8px_rgba(251,191,36,0.4)]">Online</span>
        </span>
        <span className="text-[9px] font-extrabold uppercase tracking-widest text-emerald-400">
          Sorteos Criptográficos
        </span>
      </span>
    </div>
  );
};
