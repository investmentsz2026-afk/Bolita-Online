import React from 'react';
import { cn } from '../lib/utils';

interface BrandLogoProps {
  variant?: 'full' | 'symbol';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

/**
 * Componente de identidad de marca de Bolita Online:
 * - variant="full": Muestra el logo completo adjunto (/brand/logo-full.png) en portada y pantallas de acceso.
 * - variant="symbol": Muestra únicamente el símbolo de la "b" con la bolita dorada donde el espacio es reducido.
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
          'inline-flex shrink-0 items-center justify-center rounded-xl border border-mint-border/70 bg-white shadow-sm',
          dimClass,
          className,
        )}
        aria-hidden="true"
      >
        <svg viewBox="0 0 64 64" className="h-[78%] w-[78%]">
          <defs>
            <linearGradient id="symGreen" x1="15%" y1="10%" x2="85%" y2="90%">
              <stop offset="0%" stop-color="#3FE096" />
              <stop offset="55%" stop-color="#26C47B" />
              <stop offset="100%" stop-color="#14965A" />
            </linearGradient>
            <radialGradient id="symGold" cx="35%" cy="32%" r="65%">
              <stop offset="0%" stop-color="#FFE39F" />
              <stop offset="45%" stop-color="#F2B44C" />
              <stop offset="100%" stop-color="#D2881C" />
            </radialGradient>
          </defs>
          <rect x="13" y="7" width="10" height="34" rx="5" fill="url(#symGreen)" />
          <circle cx="34" cy="37" r="19" fill="url(#symGreen)" />
          <circle cx="34" cy="37" r="10.5" fill="#FAF9F5" />
          <circle cx="34" cy="37" r="9.2" fill="url(#symGold)" />
        </svg>
      </span>
    );
  }

  const heightClass =
    size === 'sm' ? 'h-8' : size === 'lg' ? 'h-12 sm:h-14' : 'h-10';

  return (
    <img
      src="/brand/logo-full.png"
      alt="Bolita Online"
      className={cn('w-auto object-contain select-none', heightClass, className)}
    />
  );
};
