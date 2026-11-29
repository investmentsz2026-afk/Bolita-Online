import React from 'react';

/**
 * Fondo dinámico de lujo nocturno con colores degradados en movimiento continuo (GPU-only):
 * - Auroras en movimiento fluido azul cobalto, esmeralda neón, oro brillante y ondas rojo/ámbar.
 * - Peso 0 KB en imágenes externas, 60fps fluidos para móvil con internet limitado.
 */
export const AmbientCasinoBackground: React.FC = () => {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-[#030919]"
    >
      {/* Degradado base profundo con luz azul zafiro en el centro */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 90% 60% at 50% 20%, rgba(16, 62, 140, 0.42) 0%, rgba(4, 12, 32, 0.92) 70%, #020612 100%)',
        }}
      />

      {/* Aurora 1: Esmeralda neón brillante en movimiento */}
      <div
        className="animate-aurora-1 absolute -left-24 -top-20 h-[420px] w-[420px] rounded-full opacity-55 blur-[90px]"
        style={{
          background:
            'radial-gradient(circle, rgba(16, 185, 129, 0.55) 0%, rgba(6, 182, 212, 0.25) 45%, transparent 72%)',
        }}
      />

      {/* Aurora 2: Oro líquido radiante en movimiento */}
      <div
        className="animate-aurora-2 absolute -right-24 top-1/4 h-[440px] w-[440px] rounded-full opacity-55 blur-[95px]"
        style={{
          background:
            'radial-gradient(circle, rgba(251, 191, 36, 0.52) 0%, rgba(245, 158, 11, 0.22) 50%, transparent 74%)',
        }}
      />

      {/* Aurora 3: Azul eléctrico + destello rubí/dorado inferior (como en las capturas) */}
      <div
        className="animate-aurora-3 absolute -bottom-28 left-1/4 h-[460px] w-[520px] rounded-full opacity-60 blur-[100px]"
        style={{
          background:
            'radial-gradient(circle, rgba(37, 99, 235, 0.45) 0%, rgba(244, 63, 94, 0.26) 45%, rgba(251, 191, 36, 0.22) 70%, transparent 80%)',
        }}
      />

      {/* Haces luminosos curvos decorativos sutiles (CSS puro) */}
      <div
        className="absolute bottom-16 -left-1/4 h-44 w-[150%] rotate-[-8deg] opacity-35 blur-2xl"
        style={{
          background:
            'linear-gradient(90deg, transparent 5%, rgba(244, 63, 94, 0.45) 30%, rgba(251, 191, 36, 0.65) 65%, rgba(16, 185, 129, 0.4) 85%, transparent 98%)',
        }}
      />
    </div>
  );
};
