/** @type {import('tailwindcss').Config} */

// One neutral ramp for the whole app (Command Center tokens). `gray` and
// `slate` both resolve to it so older pages match without per-class edits.
const neutral = {
  50: '#fafafa',
  100: '#f4f4f4',
  200: '#efefef',
  300: '#cfcfcf',
  400: '#9c9c9c',
  500: '#7a7a7a',
  600: '#4a4a4a',
  700: '#2e2e2e',
  800: '#1e1e1e',
  900: '#141414',
  950: '#0a0a0a',
}

module.exports = {
  content: [
    './pages/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
    './app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        background: '#0a0a0a',
        card: {
          DEFAULT: '#161616',
          border: '#262626',
          hover: '#1e1e1e',
        },
        // Used across the older pages; previously undefined, so those cards
        // rendered with no surface or border at all.
        dark: {
          bg: '#0a0a0a',
          card: '#161616',
          surface: '#1e1e1e',
          border: '#262626',
        },
        sidebar: '#0f0f0f',
        gray: neutral,
        slate: neutral,
        // Accent = the Command Center blue. Buttons on it use black text.
        primary: {
          DEFAULT: '#338ced',
          hover: '#519ced',
          light: '#84b9f3',
          dark: '#2370cd',
        },
        // UniteHQ is blue and the MDC website is aqua on every page.
        indigo: { 200: '#b7d5f8', 300: '#84b9f3', 400: '#519ced', 500: '#338ced', 600: '#2370cd' },
        teal: { 200: '#8fe3d2', 300: '#4fd1b8', 400: '#1fb89a', 500: '#00a888', 600: '#008a70' },
      },
    },
  },
  plugins: [],
}
