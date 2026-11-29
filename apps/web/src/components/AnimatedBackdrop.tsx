import React from 'react';

/**
 * Fondo animado sedoso y elegante de Bolita Online:
 * - Cero tubos gruesos ni formas toscas: solo auroras sedosas ultra-difuminadas
 *   (azul noche #030B1B, azul zafiro #103C80, reflejo dorado #FFC83D y esmeralda #16E69A)
 *   y dos destellos curvos finísimos tipo hilo de luz en las esquinas.
 * - Centro oscuro y limpio para máxima legibilidad de cada texto, número y modal.
 */
export const AnimatedBackdrop: React.FC = () => {
  return (
    <div
      data-testid="animated-backdrop"
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none bg-[#030B1B]"
    >
      {/* 1. Degradado base profundo azul noche -> zafiro en movimiento suave */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 90% 65% at 18% 10%, rgba(16, 60, 128, 0.65) 0%, transparent 60%), radial-gradient(ellipse 85% 60% at 85% 88%, rgba(16, 60, 128, 0.6) 0%, transparent 60%), linear-gradient(180deg, #061430 0%, #030B1B 52%, #040D22 100%)',
        }}
      />

      {/* 2. Auroras sedosas difuminadas (sin bordes duros ni tubos) */}
      <div
        className="backdrop-orb-gold absolute -bottom-32 -left-24 h-[440px] w-[440px] rounded-full opacity-55 blur-[110px]"
        style={{
          background:
            'radial-gradient(circle, rgba(255, 200, 61, 0.42) 0%, rgba(217, 130, 11, 0.16) 48%, transparent 72%)',
        }}
      />

      <div
        className="backdrop-orb-emerald absolute -right-28 -top-28 h-[460px] w-[460px] rounded-full opacity-55 blur-[115px]"
        style={{
          background:
            'radial-gradient(circle, rgba(22, 230, 154, 0.36) 0%, rgba(37, 99, 235, 0.32) 48%, transparent 74%)',
        }}
      />

      <div
        className="backdrop-ribbon-bottom-group absolute bottom-[12%] right-[-10%] h-[340px] w-[340px] rounded-full opacity-40 blur-[105px]"
        style={{
          background:
            'radial-gradient(circle, rgba(37, 99, 235, 0.45) 0%, rgba(255, 200, 61, 0.22) 52%, transparent 75%)',
        }}
      />

      {/* 3. Hilos finísimos de luz (delicados reflejos curvos en bordes, NUNCA tubos gruesos) */}
      <svg
        viewBox="0 0 1200 900"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 h-full w-full opacity-70"
      >
        <defs>
          <filter id="silkGlow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="4" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <linearGradient id="silkGoldLine" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#FFC83D" stopOpacity="0" />
            <stop offset="35%" stopColor="#FFC83D" stopOpacity="0.55" />
            <stop offset="55%" stopColor="#FFF5CC" stopOpacity="0.85" />
            <stop offset="75%" stopColor="#FFC83D" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#FFC83D" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="silkEmeraldLine" x1="100%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#16E69A" stopOpacity="0" />
            <stop offset="35%" stopColor="#38BDF8" stopOpacity="0.45" />
            <stop offset="55%" stopColor="#16E69A" stopOpacity="0.75" />
            <stop offset="75%" stopColor="#38BDF8" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#16E69A" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Hilo fino dorado en arco inferior */}
        <g className="backdrop-ribbon-gold-group">
          <path
            d="M -100 840 Q 380 680, 1300 540"
            fill="none"
            stroke="url(#silkGoldLine)"
            strokeWidth="2.5"
            strokeLinecap="round"
            filter="url(#silkGlow)"
            className="backdrop-stroke-gold"
          />
        </g>

        {/* Hilo fino esmeralda/azul en arco superior */}
        <g className="backdrop-ribbon-emerald-group">
          <path
            d="M 1300 90 Q 720 240, -100 320"
            fill="none"
            stroke="url(#silkEmeraldLine)"
            strokeWidth="2.5"
            strokeLinecap="round"
            filter="url(#silkGlow)"
            className="backdrop-stroke-emerald"
          />
        </g>
      </svg>

      {/* 4. Oscurecimiento central sutil para contraste perfecto de texto */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 75% 60% at 50% 48%, rgba(3, 11, 27, 0.36) 0%, transparent 100%)',
        }}
      />
    </div>
  );
};
