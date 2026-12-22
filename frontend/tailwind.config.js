/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        obsidian: '#080D18',
        sidebar: '#0D1422',
        surface: '#121C2D',
        elevated: '#182438',
        cyan: {
          brand: '#35C6F4',
        },
        violet: {
          brand: '#8B7CFF',
        },
        ok: '#20C997',
        warn: '#F5B942',
        crit: '#F06472',
        ink: '#F3F6FC',
        muted: '#91A0B7',
        line: '#1D2B42',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
    },
  },
  plugins: [],
};
