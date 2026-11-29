import React from 'react';

/**
 * Fondo Extraordinario 3D en Movimiento Continuo:
 * - Degradado vivo Azul Real Eléctrico + Zafiro + Esmeralda Neón + Oro Solar en movimiento constante.
 * - Cintas/Ondas de luz SVG brillantes (rojo rubí, oro líquido y esmeralda) que ondulan suavemente.
 * - Monedas y Esferas 3D doradas flotando en los bordes como en las imágenes de referencia.
 * - Destellos de luz (sparkles) animados 100% GPU (0 KB de consumo extra de red).
 */
export const AmbientCasinoBackground: React.FC = () => {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
    >
      {/* 1. Capa base de degradado líquido vivo en movimiento continuo */}
      <div className="animate-vivid-gradient absolute inset-0" />

      {/* 2. Grandes masas de luz viva que se desplazan continuamente */}
      <div
        className="animate-aurora-1 absolute -left-24 -top-20 h-[440px] w-[440px] rounded-full opacity-80 blur-[75px]"
        style={{
          background:
            'radial-gradient(circle, rgba(0, 245, 160, 0.55) 0%, rgba(14, 165, 233, 0.42) 48%, transparent 74%)',
        }}
      />

      <div
        className="animate-aurora-2 absolute -right-24 top-[14%] h-[460px] w-[460px] rounded-full opacity-85 blur-[80px]"
        style={{
          background:
            'radial-gradient(circle, rgba(255, 200, 0, 0.62) 0%, rgba(37, 99, 235, 0.48) 52%, transparent 76%)',
        }}
      />

      <div
        className="animate-aurora-3 absolute bottom-[-10%] left-[8%] h-[480px] w-[520px] rounded-full opacity-85 blur-[80px]"
        style={{
          background:
            'radial-gradient(circle, rgba(29, 108, 255, 0.68) 0%, rgba(244, 63, 94, 0.42) 48%, rgba(251, 191, 36, 0.4) 75%, transparent 88%)',
        }}
      />

      {/* 3. Cintas y Ondas de luz brillante (SVG GPU-accelerated como en las capturas) */}
      <svg
        viewBox="0 0 1200 800"
        preserveAspectRatio="none"
        className="animate-ribbon-wave absolute inset-0 h-full w-full opacity-75"
      >
        <defs>
          <linearGradient id="goldRibbon" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="rgba(251,191,36,0)" />
            <stop offset="30%" stopColor="rgba(255,215,0,0.65)" />
            <stop offset="65%" stopColor="rgba(253,224,71,0.9)" />
            <stop offset="100%" stopColor="rgba(251,191,36,0)" />
          </linearGradient>
          <linearGradient id="rubyRibbon" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="rgba(244,63,94,0)" />
            <stop offset="35%" stopColor="rgba(225,29,72,0.75)" />
            <stop offset="70%" stopColor="rgba(251,146,60,0.55)" />
            <stop offset="100%" stopColor="rgba(244,63,94,0)" />
          </linearGradient>
          <linearGradient id="emeraldRibbon" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="rgba(16,185,129,0)" />
            <stop offset="45%" stopColor="rgba(0,245,160,0.65)" />
            <stop offset="80%" stopColor="rgba(56,189,248,0.55)" />
            <stop offset="100%" stopColor="rgba(16,185,129,0)" />
          </linearGradient>
        </defs>

        {/* Onda Esmeralda/Cian superior */}
        <path
          d="M-100,180 C280,60 720,310 1300,110 L1300,155 C720,350 280,105 -100,220 Z"
          fill="url(#emeraldRibbon)"
        />

        {/* Onda Roja Rubí inferior izquierda (exacta a Imagen 1) */}
        <path
          d="M-120,540 C240,670 620,760 1280,680 L1280,740 C580,810 220,720 -120,610 Z"
          fill="url(#rubyRibbon)"
        />

        {/* Onda Dorada Brillante inferior derecha (exacta a Imagen 1 y 2) */}
        <path
          d="M-100,740 C380,690 790,620 1300,480 L1300,535 C790,670 380,735 -100,775 Z"
          fill="url(#goldRibbon)"
        />
      </svg>

      {/* 4. Monedas 3D y Bolitas 3D flotando en los bordes de la pantalla (como en Imágenes 2, 3 y 4) */}
      <div className="sphere-3d-gold animate-float-coin-1 absolute -left-5 top-20 flex h-14 w-14 items-center justify-center rounded-full border-2 border-yellow-200/80 opacity-75">
        <span className="text-xs font-black text-amber-950">$</span>
      </div>

      <div className="sphere-3d-gold animate-float-coin-2 absolute -right-5 top-28 flex h-16 w-16 items-center justify-center rounded-full border-2 border-yellow-200/80 opacity-75">
        <span className="text-sm font-black text-amber-950">50</span>
      </div>

      <div className="sphere-3d-mini animate-float-coin-1 absolute left-[12%] top-6 h-5 w-5 rounded-full opacity-70" />
      <div className="sphere-3d-mini animate-float-coin-2 absolute right-[15%] bottom-24 h-6 w-6 rounded-full opacity-70" />
    </div>
  );
};
