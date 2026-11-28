/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        ivory: {
          DEFAULT: '#FAF9F5',
          warm: '#F3F0E6',
          border: '#E2E6E1',
        },
        petrol: {
          DEFAULT: '#103A38',
          muted: '#385C5A',
          soft: '#5A7A78',
          deep: '#0A2826',
        },
        forest: {
          DEFAULT: '#076B59',
          hover: '#065A4B',
          active: '#054B3E',
          edge: '#043E33',
        },
        mint: {
          DEFAULT: '#DDF7EC',
          soft: '#EEFBF5',
          border: '#A7E6CB',
          accent: '#28C77F',
        },
        gold: {
          DEFAULT: '#F2B44C',
          light: '#FCE6BD',
          dark: '#B87914',
          edge: '#C98A22',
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
        card: '0 2px 10px -2px rgba(16, 58, 56, 0.06), 0 1px 3px 0 rgba(16, 58, 56, 0.04)',
        balance:
          '0 10px 24px -6px rgba(7, 107, 89, 0.14), 0 3px 8px -2px rgba(16, 58, 56, 0.08)',
        sheet: '0 -8px 30px -4px rgba(16, 58, 56, 0.16)',
      },
    },
  },
  plugins: [],
};
