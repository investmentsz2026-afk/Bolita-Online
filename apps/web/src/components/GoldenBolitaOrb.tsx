import React from 'react';
import { cn } from '../lib/utils';

interface GoldenBolitaOrbProps {
  number: number;
  size?: 'md' | 'lg';
  className?: string;
}

/**
 * Bolita dorada 3D original de Bolita Online:
 * - Volumen esférico metálico con luz de estudio, reflejo especular y rim-light inferior.
 * - Sombra de contacto realista debajo de la esfera.
 * - Número dinámico de React superpuesto con legibilidad impecable.
 */
export const GoldenBolitaOrb: React.FC<GoldenBolitaOrbProps> = ({
  number,
  size = 'lg',
  className,
}) => {
  const isLarge = size === 'lg';

  return (
    <div
      className={cn(
        'relative inline-flex shrink-0 flex-col items-center justify-center select-none',
        isLarge ? 'h-24 w-24 sm:h-28 sm:w-28' : 'h-16 w-16',
        className,
      )}
    >
      {/* Halo dorado radial detrás de la bolita */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-1 rounded-full bg-[#FFC83D]/35 blur-xl"
      />

      {/* Dos micro-esferas de profundidad (sin tapar textos) */}
      {isLarge && (
        <>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -left-1 top-1 h-4 w-4 rounded-full border border-yellow-100/70"
            style={{
              background:
                'radial-gradient(circle at 30% 28%, #FFFBEB 0%, #FFC83D 45%, #92400E 100%)',
              boxShadow: '0 0 10px rgba(255, 200, 61, 0.55)',
            }}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-3 -right-1 h-5 w-5 rounded-full border border-yellow-100/70"
            style={{
              background:
                'radial-gradient(circle at 30% 28%, #FFFBEB 0%, #FFC83D 45%, #92400E 100%)',
              boxShadow: '0 0 12px rgba(255, 200, 61, 0.55)',
            }}
          />
        </>
      )}

      {/* Cuerpo esférico 3D de la bolita dorada */}
      <div
        className={cn(
          'relative flex items-center justify-center rounded-full border border-yellow-100/80',
          isLarge ? 'h-20 w-20 sm:h-24 sm:w-24' : 'h-14 w-14',
        )}
        style={{
          background:
            'radial-gradient(circle at 28% 24%, #FFFDF5 0%, #FEF08A 16%, #FFC83D 44%, #D97706 76%, #7C2D12 100%)',
          boxShadow:
            'inset -6px -10px 16px rgba(100, 38, 6, 0.78), inset 4px 5px 10px rgba(255, 255, 255, 0.8), 0 0 26px rgba(255, 200, 61, 0.52)',
        }}
      >
        {/* Reflejo de estudio superior izquierdo */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-2.5 top-2 h-4 w-7 -rotate-24 rounded-full bg-white/65 blur-[2px]"
        />
        {/* Rim light cálido inferior derecho */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-1.5 right-3 h-2.5 w-6 rotate-[-18deg] rounded-full bg-[#FEF08A]/55 blur-[2px]"
        />

        {/* Medallón crema central de bola de sorteo con número dinámico */}
        <div
          className={cn(
            'relative flex items-center justify-center rounded-full border border-amber-300/80 shadow-inner',
            isLarge ? 'h-12 w-12 sm:h-14 sm:w-14' : 'h-9 w-9',
          )}
          style={{
            background:
              'radial-gradient(circle at 35% 30%, #FFFFFF 0%, #FFF8E1 68%, #FDE68A 100%)',
          }}
        >
          <span
            data-testid="home-bolita-number"
            className={cn(
              'font-black tabular-nums tracking-tight text-[#030B1B] leading-none',
              isLarge ? 'text-2xl sm:text-3xl' : 'text-base',
            )}
          >
            {number}
          </span>
        </div>
      </div>

      {/* Sombra de contacto realista */}
      <div
        aria-hidden="true"
        className={cn(
          'mt-1 rounded-full blur-[3px]',
          isLarge ? 'h-2.5 w-16' : 'h-1.5 w-11',
        )}
        style={{
          background:
            'radial-gradient(ellipse at center, rgba(0, 0, 0, 0.78) 0%, rgba(0, 0, 0, 0.25) 55%, transparent 80%)',
        }}
      />
    </div>
  );
};
