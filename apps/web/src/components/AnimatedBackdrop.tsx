import React from 'react';

/**
 * Fondo animado reutilizable de Bolita Online (montado una sola vez en PlayerLayout).
 * Paleta:
 * - Base azul noche: #030B1B
 * - Profundidad azul zafiro: #103C80
 * - Oro vivo: #FFC83D
 * - Esmeralda luminosa: #16E69A
 *
 * Cintas de luz SVG con trazo ancho translúcido (halo) + trazo fino brillante (núcleo),
 * animadas en recorrido (stroke-dashoffset) y posición en ciclos suaves de 12-20s con fases distintas.
 * El centro permanece oscuro para máxima legibilidad de cifras y controles.
 */
export const AnimatedBackdrop: React.FC = () => {
  return (
    <div
      data-testid="animated-backdrop"
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none bg-[#030B1B]"
    >
      {/* 1. Profundidad azul zafiro en bordes + centro oscuro para legibilidad */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 85% 65% at 15% 12%, rgba(16, 60, 128, 0.72) 0%, transparent 58%), radial-gradient(ellipse 80% 60% at 88% 82%, rgba(16, 60, 128, 0.68) 0%, transparent 58%), radial-gradient(circle at 50% 48%, rgba(3, 11, 27, 0.92) 0%, rgba(3, 11, 27, 0.35) 68%, transparent 100%)',
        }}
      />

      {/* 2. Brillos atmosféricos lentos en esquinas opuestas (sin destellos rápidos) */}
      <div
        className="backdrop-orb-gold absolute -bottom-24 -left-24 h-[340px] w-[340px] rounded-full opacity-55 blur-[70px]"
        style={{
          background:
            'radial-gradient(circle, rgba(255, 200, 61, 0.55) 0%, rgba(217, 130, 11, 0.22) 50%, transparent 74%)',
        }}
      />
      <div
        className="backdrop-orb-emerald absolute -right-24 -top-20 h-[360px] w-[360px] rounded-full opacity-55 blur-[72px]"
        style={{
          background:
            'radial-gradient(circle, rgba(22, 230, 154, 0.52) 0%, rgba(29, 108, 255, 0.35) 52%, transparent 76%)',
        }}
      />

      {/* 3. Cintas de luz SVG en movimiento continuo (recorrido + desplazamiento suave) */}
      <svg
        viewBox="0 0 430 900"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 h-full w-full"
      >
        <defs>
          <filter id="ribbonHaloBlur" x="-25%" y="-25%" width="150%" height="150%">
            <feGaussianBlur stdDeviation="10" />
          </filter>
          <filter id="ribbonCoreGlow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="2.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>

          {/* Gradientes de la cinta dorada (inferior izquierda -> arco hacia derecha) */}
          <linearGradient id="goldRibbonHaloGrad" x1="0%" y1="100%" x2="100%" y2="20%">
            <stop offset="0%" stopColor="#D97706" stopOpacity="0.15" />
            <stop offset="35%" stopColor="#FFC83D" stopOpacity="0.85" />
            <stop offset="70%" stopColor="#FFF0B8" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#FFC83D" stopOpacity="0.2" />
          </linearGradient>
          <linearGradient id="goldRibbonCoreGrad" x1="0%" y1="100%" x2="100%" y2="20%">
            <stop offset="0%" stopColor="#FFC83D" stopOpacity="0.4" />
            <stop offset="45%" stopColor="#FFFBEB" stopOpacity="1" />
            <stop offset="100%" stopColor="#FFC83D" stopOpacity="0.5" />
          </linearGradient>

          {/* Gradientes de la cinta esmeralda + reflejo azul eléctrico (opuesta) */}
          <linearGradient id="emeraldRibbonHaloGrad" x1="100%" y1="0%" x2="0%" y2="80%">
            <stop offset="0%" stopColor="#1D6CFF" stopOpacity="0.25" />
            <stop offset="38%" stopColor="#16E69A" stopOpacity="0.88" />
            <stop offset="72%" stopColor="#38BDF8" stopOpacity="0.75" />
            <stop offset="100%" stopColor="#16E69A" stopOpacity="0.18" />
          </linearGradient>
          <linearGradient id="emeraldRibbonCoreGrad" x1="100%" y1="0%" x2="0%" y2="80%">
            <stop offset="0%" stopColor="#60A5FA" stopOpacity="0.4" />
            <stop offset="50%" stopColor="#D1FAE5" stopOpacity="1" />
            <stop offset="100%" stopColor="#16E69A" stopOpacity="0.45" />
          </linearGradient>

          {/* Gradiente de la cinta inferior externa (visible especialmente en Perfil e Inicio) */}
          <linearGradient id="bottomArcGrad" x1="0%" y1="50%" x2="100%" y2="50%">
            <stop offset="0%" stopColor="#E11D48" stopOpacity="0.75" />
            <stop offset="45%" stopColor="#FFC83D" stopOpacity="0.9" />
            <stop offset="80%" stopColor="#FFF3C4" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#16E69A" stopOpacity="0.5" />
          </linearGradient>
        </defs>

        {/* === CINTA 1: DORADA (entra por esquina inferior izquierda, arco hacia la derecha) === */}
        <g className="backdrop-ribbon-gold-group">
          {/* Halo ancho translúcido */}
          <path
            d="M -60 820 C 40 690, 140 580, 290 520 C 370 488, 440 445, 510 385"
            fill="none"
            stroke="url(#goldRibbonHaloGrad)"
            strokeWidth="34"
            strokeLinecap="round"
            filter="url(#ribbonHaloBlur)"
            className="backdrop-stroke-gold"
          />
          {/* Núcleo fino y brillante */}
          <path
            d="M -60 820 C 40 690, 140 580, 290 520 C 370 488, 440 445, 510 385"
            fill="none"
            stroke="url(#goldRibbonCoreGrad)"
            strokeWidth="4.5"
            strokeLinecap="round"
            filter="url(#ribbonCoreGlow)"
            className="backdrop-stroke-gold"
          />
        </g>

        {/* === CINTA 2: ESMERALDA + AZUL ELÉCTRICO (cruza en lado opuesto, superior derecha -> izquierda) === */}
        <g className="backdrop-ribbon-emerald-group">
          {/* Reflejo paralelo azul eléctrico */}
          <path
            d="M 500 95 C 370 155, 250 235, 115 265 C 40 282, -15 320, -70 375"
            fill="none"
            stroke="#1D6CFF"
            strokeWidth="42"
            strokeOpacity="0.34"
            strokeLinecap="round"
            filter="url(#ribbonHaloBlur)"
            className="backdrop-stroke-emerald"
          />
          {/* Halo ancho esmeralda */}
          <path
            d="M 495 110 C 365 170, 245 250, 110 280 C 35 297, -20 335, -75 390"
            fill="none"
            stroke="url(#emeraldRibbonHaloGrad)"
            strokeWidth="28"
            strokeLinecap="round"
            filter="url(#ribbonHaloBlur)"
            className="backdrop-stroke-emerald"
          />
          {/* Núcleo fino brillante esmeralda */}
          <path
            d="M 495 110 C 365 170, 245 250, 110 280 C 35 297, -20 335, -75 390"
            fill="none"
            stroke="url(#emeraldRibbonCoreGrad)"
            strokeWidth="4"
            strokeLinecap="round"
            filter="url(#ribbonCoreGlow)"
            className="backdrop-stroke-emerald"
          />
        </g>

        {/* === CINTA 3: ARCO EXTERIOR INFERIOR (recorre la zona baja y costados, muy visible en Perfil) === */}
        <g className="backdrop-ribbon-bottom-group">
          <path
            d="M -55 715 C 85 785, 240 800, 495 660"
            fill="none"
            stroke="url(#bottomArcGrad)"
            strokeWidth="26"
            strokeLinecap="round"
            filter="url(#ribbonHaloBlur)"
            className="backdrop-stroke-bottom"
          />
          <path
            d="M -55 715 C 85 785, 240 800, 495 660"
            fill="none"
            stroke="#FFF4CC"
            strokeWidth="3.5"
            strokeLinecap="round"
            filter="url(#ribbonCoreGlow)"
            className="backdrop-stroke-bottom"
          />
        </g>
      </svg>

      {/* 4. Viñeta central sutil para mantener legibilidad total de números */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 68% 52% at 50% 48%, rgba(3, 11, 27, 0.42) 0%, transparent 100%)',
        }}
      />
    </div>
  );
};
