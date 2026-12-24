/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['MenuVexCustom', 'NotoFallback', 'Tahoma', 'Arial', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Consolas', 'monospace'],
      },
      colors: {
        hub: {
          ink: '#1c2735',
          muted: '#687587',
          line: '#e4e9ef',
          canvas: '#f5f7f8',
          surface: '#ffffff',
          blue: '#2666d7',
          'blue-dark': '#174fae',
          'blue-soft': '#eaf1fc',
          teal: '#167c75',
          'teal-soft': '#e8f5f2',
          amber: '#9b681a',
          'amber-soft': '#fbf3e3',
          red: '#b84141',
          'red-soft': '#fff0ee',
        },
      },
      boxShadow: {
        panel: '0 2px 12px rgba(21, 35, 51, .035)',
        floating: '0 18px 55px rgba(21, 35, 51, .16)',
      },
      borderRadius: {
        panel: '14px',
      },
    },
  },
  plugins: [],
};
