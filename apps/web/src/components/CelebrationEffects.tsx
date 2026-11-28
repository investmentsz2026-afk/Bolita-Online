import React, { useEffect } from 'react';

export const triggerFlyingCoins = (startElement?: HTMLElement | null) => {
  const target = document.getElementById('header-coins-badge');
  const targetRect = target?.getBoundingClientRect() ?? {
    left: window.innerWidth - 120,
    top: 20,
    width: 60,
    height: 36,
  };

  const endX = targetRect.left + targetRect.width / 2;
  const endY = targetRect.top + targetRect.height / 2;

  let startX = window.innerWidth / 2;
  let startY = window.innerHeight / 2;

  if (startElement) {
    const startRect = startElement.getBoundingClientRect();
    startX = startRect.left + startRect.width / 2;
    startY = startRect.top + startRect.height / 2;
  }

  const coinCount = 14;
  const container = document.createElement('div');
  container.style.position = 'fixed';
  container.style.inset = '0';
  container.style.pointerEvents = 'none';
  container.style.zIndex = '99999';
  document.body.appendChild(container);

  for (let i = 0; i < coinCount; i++) {
    const coin = document.createElement('div');
    coin.innerHTML = `
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" style="filter: drop-shadow(0 2px 4px rgba(0,0,0,0.25));">
        <circle cx="12" cy="12" r="10" fill="#F2B44C" stroke="#B8860B" stroke-width="1.5"/>
        <circle cx="12" cy="12" r="7.5" fill="#FFD700" stroke="#DAA520" stroke-width="1"/>
        <text x="12" y="15" text-anchor="middle" font-size="10" font-weight="900" fill="#0A2826" font-family="sans-serif">b</text>
      </svg>
    `;
    coin.style.position = 'absolute';
    coin.style.left = `${startX}px`;
    coin.style.top = `${startY}px`;
    coin.style.transform = 'translate(-50%, -50%) scale(0.6)';
    coin.style.opacity = '1';
    coin.style.transition = 'none';
    container.appendChild(coin);

    // Variación aleatoria para que cada moneda tome una trayectoria única
    const arcX = (Math.random() - 0.5) * 260;
    const arcY = (Math.random() - 0.5) * 180;
    const delay = i * 45; // Milisegundos entre cada moneda
    const duration = 650 + Math.random() * 150;

    setTimeout(() => {
      // 1. Fase de explosión hacia afuera
      coin.style.transition = `all 220ms cubic-bezier(0.18, 0.89, 0.32, 1.28)`;
      coin.style.left = `${startX + arcX}px`;
      coin.style.top = `${startY + arcY}px`;
      coin.style.transform = `translate(-50%, -50%) scale(1.2) rotate(${Math.random() * 360}deg)`;

      // 2. Fase de vuelo hacia el botón de monedas en el header
      setTimeout(() => {
        coin.style.transition = `all ${duration}ms cubic-bezier(0.55, 0.055, 0.675, 0.19)`;
        coin.style.left = `${endX}px`;
        coin.style.top = `${endY}px`;
        coin.style.transform = 'translate(-50%, -50%) scale(0.4) rotate(720deg)';
        coin.style.opacity = '0.9';

        setTimeout(() => {
          coin.remove();
          // Notificar llegada de moneda al header para que haga el rebote
          window.dispatchEvent(new CustomEvent('bolita:coins-arrived'));
        }, duration);
      }, 200);
    }, delay);
  }

  // Limpiar el contenedor cuando todas las monedas hayan terminado
  setTimeout(() => {
    container.remove();
  }, 2200);
};

export const FireworksOverlay: React.FC = () => {
  return (
    <div className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
      <style>{`
        @keyframes burst-particle {
          0% {
            transform: translate(0, 0) scale(0.5);
            opacity: 1;
          }
          100% {
            transform: translate(var(--tx), var(--ty)) scale(1.2);
            opacity: 0;
          }
        }
        @keyframes shockwave {
          0% {
            transform: scale(0.2);
            opacity: 0.9;
          }
          100% {
            transform: scale(2.4);
            opacity: 0;
          }
        }
        @keyframes sparkle-spin {
          0% {
            transform: scale(0) rotate(0deg);
            opacity: 0;
          }
          50% {
            transform: scale(1.4) rotate(180deg);
            opacity: 1;
          }
          100% {
            transform: scale(0) rotate(360deg);
            opacity: 0;
          }
        }
        .firework-center {
          position: absolute;
          width: 8px;
          height: 8px;
        }
        .particle {
          position: absolute;
          width: 8px;
          height: 8px;
          border-radius: 50%;
          animation: burst-particle 1.2s cubic-bezier(0.25, 1, 0.5, 1) infinite;
        }
        .shockwave-ring {
          position: absolute;
          width: 80px;
          height: 80px;
          margin-left: -40px;
          margin-top: -40px;
          border-radius: 50%;
          border: 3px solid #F2B44C;
          animation: shockwave 1.4s ease-out infinite;
        }
        .sparkle-star {
          position: absolute;
          animation: sparkle-spin 1.5s ease-in-out infinite;
        }
      `}</style>

      {/* Explosión Izquierda Superior */}
      <div className="firework-center" style={{ left: '20%', top: '22%' }}>
        <div className="shockwave-ring" style={{ borderColor: '#FFD700', animationDelay: '0s' }} />
        {Array.from({ length: 16 }).map((_, i) => {
          const angle = (i * 360) / 16;
          const dist = 90 + (i % 3) * 30;
          const tx = Math.cos((angle * Math.PI) / 180) * dist;
          const ty = Math.sin((angle * Math.PI) / 180) * dist;
          const colors = ['#FFD700', '#F2B44C', '#076B59', '#34D399', '#FB7185', '#F59E0B'];
          return (
            <div
              key={i}
              className="particle"
              style={
                {
                  '--tx': `${tx}px`,
                  '--ty': `${ty}px`,
                  backgroundColor: colors[i % colors.length],
                  animationDelay: `${(i % 4) * 0.1}s`,
                } as React.CSSProperties
              }
            />
          );
        })}
      </div>

      {/* Explosión Derecha Superior */}
      <div className="firework-center" style={{ right: '22%', top: '18%' }}>
        <div className="shockwave-ring" style={{ borderColor: '#34D399', animationDelay: '0.3s' }} />
        {Array.from({ length: 16 }).map((_, i) => {
          const angle = (i * 360) / 16;
          const dist = 85 + (i % 3) * 35;
          const tx = Math.cos((angle * Math.PI) / 180) * dist;
          const ty = Math.sin((angle * Math.PI) / 180) * dist;
          const colors = ['#F2B44C', '#10B981', '#F43F5E', '#FBBF24', '#6EE7B7'];
          return (
            <div
              key={i}
              className="particle"
              style={
                {
                  '--tx': `${tx}px`,
                  '--ty': `${ty}px`,
                  backgroundColor: colors[i % colors.length],
                  animationDelay: `${0.2 + (i % 4) * 0.1}s`,
                } as React.CSSProperties
              }
            />
          );
        })}
      </div>

      {/* Explosión Central / Inferior */}
      <div className="firework-center" style={{ left: '50%', top: '35%' }}>
        <div className="shockwave-ring" style={{ borderColor: '#F59E0B', animationDelay: '0.6s' }} />
        {Array.from({ length: 20 }).map((_, i) => {
          const angle = (i * 360) / 20;
          const dist = 110 + (i % 4) * 25;
          const tx = Math.cos((angle * Math.PI) / 180) * dist;
          const ty = Math.sin((angle * Math.PI) / 180) * dist;
          const colors = ['#FFD700', '#F2B44C', '#076B59', '#10B981', '#F43F5E', '#A78BFA'];
          return (
            <div
              key={i}
              className="particle"
              style={
                {
                  '--tx': `${tx}px`,
                  '--ty': `${ty}px`,
                  backgroundColor: colors[i % colors.length],
                  animationDelay: `${0.4 + (i % 4) * 0.08}s`,
                } as React.CSSProperties
              }
            />
          );
        })}
      </div>

      {/* Destellos y estrellas giratorias */}
      {[
        { x: '15%', y: '40%', d: '0.2s', size: 24, color: '#FFD700' },
        { x: '82%', y: '38%', d: '0.5s', size: 28, color: '#34D399' },
        { x: '48%', y: '15%', d: '0.8s', size: 32, color: '#F2B44C' },
        { x: '30%', y: '50%', d: '1.1s', size: 20, color: '#FB7185' },
        { x: '70%', y: '55%', d: '0.3s', size: 22, color: '#FBBF24' },
      ].map((star, idx) => (
        <div
          key={idx}
          className="sparkle-star"
          style={{
            left: star.x,
            top: star.y,
            animationDelay: star.d,
          }}
        >
          <svg width={star.size} height={star.size} viewBox="0 0 24 24" fill={star.color}>
            <polygon points="12,0 15,9 24,12 15,15 12,24 9,15 0,12 9,9" />
          </svg>
        </div>
      ))}
    </div>
  );
};
