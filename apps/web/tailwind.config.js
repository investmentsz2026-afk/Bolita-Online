/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        ivory: {
          DEFAULT: '#050C1B',
          warm: '#0B172E',
          border: 'rgba(148, 163, 184, 0.22)',
        },
        petrol: {
          DEFAULT: '#F8FAFC',
          muted: '#94A3B8',
          soft: '#64748B',
          deep: '#040A17',
        },
        forest: {
          DEFAULT: '#10B981',
          hover: '#059669',
          active: '#047857',
          edge: '#065F46',
        },
        mint: {
          DEFAULT: 'rgba(16, 185, 129, 0.16)',
          soft: 'rgba(16, 185, 129, 0.10)',
          border: 'rgba(52, 211, 153, 0.42)',
          accent: '#34D399',
        },
        gold: {
          DEFAULT: '#FBBF24',
          light: 'rgba(251, 191, 36, 0.16)',
          dark: '#F59E0B',
          edge: '#D97706',
        },
        midnight: {
          950: '#040A17',
          900: '#071124',
          850: '#0A162D',
          800: '#0F203F',
          700: '#162C54',
        },
      },
      fontFamily: {
        sans: [
          'Manrope',
          'Inter',
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          'Segoe UI',
          'sans-serif',
        ],
        mono: [
          'Manrope',
          'ui-monospace',
          'SFMono-Regular',
          'Menlo',
          'Consolas',
          'monospace',
        ],
      },
      boxShadow: {
        card: '0 8px 28px -6px rgba(0, 0, 0, 0.6), 0 0 0 1px rgba(251, 191, 36, 0.16)',
        balance:
          '0 12px 32px -6px rgba(16, 185, 129, 0.24), 0 0 22px -4px rgba(251, 191, 36, 0.18)',
        sheet: '0 -10px 40px -4px rgba(0, 0, 0, 0.75)',
        'glow-gold': '0 0 20px rgba(251, 191, 36, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.18)',
        'glow-emerald': '0 0 20px rgba(16, 185, 129, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.14)',
      },
      keyframes: {
        'float-3d': {
          '0%, 100%': { transform: 'translate3d(0, 0px, 0) rotate(0deg)' },
          '50%': { transform: 'translate3d(0, -6px, 0) rotate(2deg)' },
        },
        'shimmer-sweep': {
          '0%': { transform: 'translate3d(-120%, 0, 0) skewX(-20deg)' },
          '100%': { transform: 'translate3d(220%, 0, 0) skewX(-20deg)' },
        },
        'pulse-glow': {
          '0%, 100%': { opacity: '0.85', transform: 'scale(1)' },
          '50%': { opacity: '1', transform: 'scale(1.03)' },
        },
      },
      animation: {
        'float-3d': 'float-3d 4.5s ease-in-out infinite',
        'shimmer-sweep': 'shimmer-sweep 3.2s ease-in-out infinite',
        'pulse-glow': 'pulse-glow 2.4s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};
