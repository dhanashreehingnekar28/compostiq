/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: {
        heading: ['Sora', 'Space Grotesk', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        body: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      colors: {
        brand: {
          50: '#eef7f0',
          100: '#d7ecdc',
          200: '#b2d9bd',
          300: '#84bf97',
          400: '#55a071',
          500: '#358356',
          600: '#276944',
          700: '#1f5437',
          800: '#1b432e',
          900: '#173727',
          950: '#0b1f15',
        },
        lime: {
          300: '#d3f58a',
          400: '#b9ef63',
          500: '#a3e635',
          600: '#84c226',
        },
        compost: {
          100: '#f4e9dc',
          300: '#d9b797',
          500: '#a4734c',
          600: '#8b5e3c',
          700: '#6f482d',
          900: '#3d291c',
        },
      },
      boxShadow: {
        soft: '0 8px 30px rgba(15, 40, 25, 0.08)',
        lift: '0 16px 40px rgba(15, 40, 25, 0.14)',
      },
      keyframes: {
        floaty: {
          '0%, 100%': { transform: 'translateY(0px)' },
          '50%': { transform: 'translateY(-8px)' },
        },
        shimmer: {
          '100%': { transform: 'translateX(100%)' },
        },
        pulseRing: {
          '0%': { transform: 'scale(0.9)', opacity: '0.7' },
          '100%': { transform: 'scale(1.5)', opacity: '0' },
        },
      },
      animation: {
        floaty: 'floaty 5s ease-in-out infinite',
        pulseRing: 'pulseRing 2.2s ease-out infinite',
      },
    },
  },
  plugins: [],
};
