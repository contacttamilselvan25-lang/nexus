import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Orbitron"', '"Bahnschrift"', '"Segoe UI Variable Display"', 'sans-serif'],
        sans: ['"Space Grotesk"', '"Segoe UI Variable"', '"Segoe UI"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', '"Cascadia Code"', '"Consolas"', 'monospace'],
      },
      colors: {
        void: 'var(--bg-void)',
        base: 'var(--bg-base)',
        surface: 'var(--bg-surface)',
        elevated: 'var(--bg-elevated)',
        accent: 'var(--accent)',
        'accent-dim': 'var(--accent-dim)',
        'text-primary': 'var(--text-primary)',
        'text-secondary': 'var(--text-secondary)',
        'text-muted': 'var(--text-muted)',
        danger: 'var(--danger)',
        warning: 'var(--warning)',
        info: 'var(--info)',
      },
      boxShadow: {
        glow: '0 0 24px -6px var(--accent-glow)',
        glass: '0 16px 40px -16px rgba(0, 0, 0, 0.55)',
      },
      borderRadius: {
        nexus: '14px',
      },
    },
  },
  plugins: [],
};

export default config;
