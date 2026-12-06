/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: { 50: '#fdf2f2', 100: '#fbe3e3', 500: '#c81e1e', 600: '#b01717', 700: '#8f1212', 800: '#6e0e0e', 900: '#4a0a0a' },
        steel: { 50: '#f6f7f8', 100: '#eceef1', 200: '#d9dde3', 300: '#b9c0ca', 400: '#8d96a4', 500: '#687282', 600: '#515a68', 700: '#3f4652', 800: '#2a2f37', 900: '#16191e' },
        accent: { 300: '#ffe066', 400: '#ffd21f', 500: '#f5c400' },
        cat: { pvc: '#1d4ed8', roll: '#ea7a0c', roofing: '#16a34a' },
      },
      fontFamily: { sans: ['system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'Helvetica Neue', 'Arial', 'sans-serif'] },
      keyframes: {
        fadeIn: { from: { opacity: '0', transform: 'translateY(4px)' }, to: { opacity: '1', transform: 'none' } },
        slideUp: { from: { opacity: '0', transform: 'translateY(16px)' }, to: { opacity: '1', transform: 'none' } },
        shimmer: { '0%': { backgroundPosition: '-400px 0' }, '100%': { backgroundPosition: '400px 0' } },
        pulseDot: { '0%,100%': { opacity: '1' }, '50%': { opacity: '.35' } },
      },
      animation: {
        'fade-in': 'fadeIn .2s ease-out both',
        'slide-up': 'slideUp .22s ease-out both',
        shimmer: 'shimmer 1.2s linear infinite',
        'pulse-dot': 'pulseDot 2s ease-in-out infinite',
      },
    },
  },
  // Emit plain hex colors (not rgb(r g b / a)) so older browsers still get colors.
  corePlugins: {
    backgroundOpacity: false,
    textOpacity: false,
    borderOpacity: false,
    divideOpacity: false,
    placeholderOpacity: false,
    ringOpacity: false,
  },
  plugins: [],
};
