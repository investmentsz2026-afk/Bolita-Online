import React from 'react';

/**
 * Ilustración original de Bolita Online:
 * - Rueda de sobremesa vista en perspectiva isométrica suave.
 * - Cuerpo menta (#DDF7EC / #28C77F), sectores marfil (#FAF9F5), canto verde petróleo (#103A38)
 *   y bolita dorada (#F2B44C) que recoge la luz con reflejo especular.
 * - Estática en esta fase con sombra suave sobre el fondo y discreta indicación de que es ilustrativa.
 */
export const RouletteIllustration: React.FC = () => {
  const sectorAngles = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330];
  const sampleLabels = [
    { num: '100', x: 160, y: 66 },
    { num: '14', x: 215, y: 74 },
    { num: '28', x: 244, y: 98 },
    { num: '42', x: 230, y: 125 },
    { num: '56', x: 185, y: 140 },
    { num: '77', x: 135, y: 140 },
    { num: '85', x: 90, y: 125 },
    { num: '93', x: 76, y: 98 },
    { num: '07', x: 105, y: 74 },
  ];

  return (
    <figure
      aria-label="Ilustración de rueda de sobremesa de Bolita Online con bolita dorada"
      className="relative mx-auto flex w-full max-w-[330px] flex-col items-center select-none"
    >
      <div className="relative w-full">
        <svg
          viewBox="0 0 320 206"
          className="h-auto w-full drop-shadow-[0_14px_22px_rgba(16,58,56,0.14)]"
          role="img"
          aria-hidden="true"
        >
          <defs>
            {/* Sombra suave proyectada sobre la mesa marfil */}
            <radialGradient id="tableShadow" cx="50%" cy="52%" r="50%">
              <stop offset="0%" stopColor="#103A38" stopOpacity="0.22" />
              <stop offset="65%" stopColor="#103A38" stopOpacity="0.09" />
              <stop offset="100%" stopColor="#103A38" stopOpacity="0" />
            </radialGradient>

            {/* Canto exterior verde petróleo (#103A38) */}
            <linearGradient id="petrolRim" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#184F4C" />
              <stop offset="50%" stopColor="#103A38" />
              <stop offset="100%" stopColor="#082422" />
            </linearGradient>

            {/* Cuerpo menta tridimensional */}
            <linearGradient id="mintBody" x1="10%" y1="0%" x2="90%" y2="100%">
              <stop offset="0%" stopColor="#E6FBF1" />
              <stop offset="45%" stopColor="#BCEFDB" />
              <stop offset="100%" stopColor="#6AD3A7" />
            </linearGradient>

            {/* Anillo interior menta vibrante */}
            <linearGradient id="mintBowl" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#38D892" />
              <stop offset="60%" stopColor="#1FA96C" />
              <stop offset="100%" stopColor="#076B59" />
            </linearGradient>

            {/* Disco de sectores marfil (#FAF9F5) */}
            <radialGradient id="ivorySectors" cx="48%" cy="42%" r="58%">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="70%" stopColor="#FAF9F5" />
              <stop offset="100%" stopColor="#E8E4D5" />
            </radialGradient>

            {/* Bolita dorada (#F2B44C) que recoge la luz */}
            <radialGradient id="goldenBall" cx="34%" cy="28%" r="68%">
              <stop offset="0%" stopColor="#FFF4D4" />
              <stop offset="28%" stopColor="#F8CA72" />
              <stop offset="68%" stopColor="#F2B44C" />
              <stop offset="100%" stopColor="#B87714" />
            </radialGradient>

            {/* Remate central dorado/bronce */}
            <linearGradient id="turretGold" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#FCE6BD" />
              <stop offset="50%" stopColor="#F2B44C" />
              <stop offset="100%" stopColor="#B87914" />
            </linearGradient>
          </defs>

          {/* Sombra elíptica de apoyo sobre el fondo marfil */}
          <ellipse cx="160" cy="148" rx="146" ry="52" fill="url(#tableShadow)" />

          {/* Base / Canto verde petróleo en perspectiva (espesor 3D inferior) */}
          <path
            d="M 26 112 A 134 62 0 0 0 294 112 L 294 128 A 134 62 0 0 1 26 128 Z"
            fill="#0A2826"
          />

          {/* Borde superior del canto verde petróleo */}
          <ellipse
            cx="160"
            cy="110"
            rx="134"
            ry="62"
            fill="#103A38"
          />

          {/* Cuerpo menta de la rueda de sobremesa */}
          <ellipse
            cx="160"
            cy="107"
            rx="124"
            ry="56"
            fill="#DDF7EC"
            stroke="#A7E6CB"
            strokeWidth="1.5"
          />

          {/* Cavidad interior menta profunda */}
          <ellipse
            cx="160"
            cy="107"
            rx="110"
            ry="49"
            fill="#28C77F"
            stroke="#103A38"
            strokeWidth="1.5"
          />

          {/* Plato de sectores marfil en perspectiva */}
          <ellipse
            cx="160"
            cy="105"
            rx="97"
            ry="42"
            fill="#FAF9F5"
            stroke="#103A38"
            strokeWidth="1.5"
          />

          {/* Líneas radiales de los sectores marfil y menta suave */}
          {sectorAngles.map((deg, idx) => {
            const rad = (deg * Math.PI) / 180;
            const x1 = 160 + 34 * Math.cos(rad);
            const y1 = 105 + 15 * Math.sin(rad);
            const x2 = 160 + 96 * Math.cos(rad);
            const y2 = 105 + 41.5 * Math.sin(rad);
            return (
              <line
                key={deg}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={idx % 2 === 0 ? '#103A38' : '#076B59'}
                strokeOpacity={0.32}
                strokeWidth="1.3"
              />
            );
          })}

          {/* Anillo separador de casillas */}
          <ellipse
            cx="160"
            cy="105"
            rx="68"
            ry="29"
            fill="none"
            stroke="#076B59"
            strokeOpacity="0.3"
            strokeWidth="1.2"
            strokeDasharray="5 4"
          />

          {/* Cifras de ejemplo sobre los sectores marfil */}
          {sampleLabels.map((item) => (
            <text
              key={item.num}
              x={item.x}
              y={item.y}
              textAnchor="middle"
              dominantBaseline="central"
              fill={item.num === '77' ? '#076B59' : '#103A38'}
              fontSize={item.num === '77' ? '11.5' : '9.5'}
              fontWeight="800"
              fontFamily="Manrope, sans-serif"
            >
              {item.num}
            </text>
          ))}

          {/* Casilla destacada donde reposa la bolita dorada */}
          <ellipse
            cx="134"
            cy="132"
            rx="18"
            ry="8.5"
            fill="#DDF7EC"
            stroke="#076B59"
            strokeWidth="1.5"
          />

          {/* Núcleo central verde petróleo y torreta dorada */}
          <ellipse
            cx="160"
            cy="104"
            rx="34"
            ry="15"
            fill="#103A38"
            stroke="#F2B44C"
            strokeWidth="1.8"
          />
          <ellipse cx="160" cy="101" rx="22" ry="9.5" fill="#F2B44C" />
          <ellipse cx="156" cy="99" rx="8" ry="3" fill="#FFF7DF" opacity="0.65" />

          {/* Sombra de contacto de la bolita dorada sobre el plato */}
          <ellipse
            cx="137"
            cy="132"
            rx="15"
            ry="6.5"
            fill="#103A38"
            opacity="0.28"
          />

          {/* La Bolita Dorada 3D que recoge la luz */}
          <circle
            cx="134"
            cy="121"
            r="15.5"
            fill="#F2B44C"
            stroke="#B87714"
            strokeWidth="1"
          />
          <circle
            cx="132"
            cy="119"
            r="11.5"
            fill="#F8CA72"
          />
          {/* Brillo especular sobre la bolita dorada */}
          <ellipse
            cx="129"
            cy="115"
            rx="5.2"
            ry="3.2"
            transform="rotate(-22 129 115)"
            fill="#FFFFFF"
            opacity="0.88"
          />
        </svg>
      </div>

      {/* Indicación discreta de que la pieza es ilustrativa */}
      <figcaption className="-mt-2 text-center text-[11px] font-semibold text-petrol-soft">
        Vista ilustrativa de la mesa · Sorteo por rondas de 1 a 100
      </figcaption>
    </figure>
  );
};
