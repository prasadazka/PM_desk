/**
 * The theme locked in the style tile. Every colour, radius and shadow the app
 * uses is named here — nothing hardcodes a hex outside this file.
 *
 * @type {import('tailwindcss').Config}
 */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#14171D',
        muted: '#5B6472',
        line: '#E4E7EC',
        hairline: '#EEF0F3',
        canvas: '#F5F6F8',
        surface: '#FFFFFF',
        track: '#E8EBF0',
        field: '#D7DCE3',
        accent: {
          DEFAULT: '#2B50D4',
          strong: '#1E3DA8',
          soft: '#EEF2FE',
        },
        // Health and status. Each differs in lightness as well as hue, so it
        // survives greyscale and reads for colour-blind users.
        ok: { DEFAULT: '#0F7A5A', ink: '#0B6248', soft: '#E6F4EF' },
        warn: { DEFAULT: '#A85B00', ink: '#8A4B00', soft: '#FDF0E0' },
        bad: { DEFAULT: '#C03A2B', ink: '#A32A1D', soft: '#FCEBE9' },
        hold: { DEFAULT: '#6B7280', ink: '#4B5563', soft: '#EEF0F3' },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        display: ['"Space Grotesk"', 'Inter', 'sans-serif'],
      },
      borderRadius: {
        chip: '6px',
        field: '12px',
        card: '16px',
      },
      boxShadow: {
        // The only shadow in the system: the floating action button.
        fab: '0 6px 16px rgba(20, 23, 29, 0.18)',
      },
      spacing: {
        tap: '44px',
      },
    },
  },
  plugins: [],
};
