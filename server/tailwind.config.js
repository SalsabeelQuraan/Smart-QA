// Smart QA - server/tailwind.config.js
/** @type {import('tailwindcss').Config} */
module.exports = {
    darkMode: 'class',
    content: ['../public/**/*.html', '../public/js/**/*.js'],
    safelist: [
        { pattern: /^(bg|text|border)-(emerald|amber|violet|slate)-(400|500)$/ },
        { pattern: /^(bg|text|border)-(sec|err|high|acc)$/ },
    ],
    theme: {
        extend: {
            colors: {
                surface: 'rgb(var(--surface) / <alpha-value>)',
                low: 'rgb(var(--low) / <alpha-value>)',
                card: 'rgb(var(--card) / <alpha-value>)',
                high: 'rgb(var(--high) / <alpha-value>)',
                pri: 'rgb(var(--pri) / <alpha-value>)',
                onpri: 'rgb(var(--onpri) / <alpha-value>)',
                on: 'rgb(var(--on) / <alpha-value>)',
                onv: 'rgb(var(--onv) / <alpha-value>)',
                out: 'rgb(var(--out) / <alpha-value>)',
                sec: 'rgb(var(--sec) / <alpha-value>)',
                acc: 'rgb(var(--acc) / <alpha-value>)',
                err: 'rgb(var(--err) / <alpha-value>)',
                errc: 'rgb(var(--errc) / <alpha-value>)',
            },
            fontFamily: {
                sans: ['IBM Plex Sans', 'IBM Plex Sans Arabic', 'ui-sans-serif', 'system-ui', 'sans-serif'],
                display: ['Manrope', 'IBM Plex Sans Arabic', 'ui-sans-serif', 'system-ui', 'sans-serif'],
                arabic: ['IBM Plex Sans Arabic', 'IBM Plex Sans', 'ui-sans-serif', 'system-ui', 'sans-serif'],
            },
            borderRadius: {
                xl: '0.75rem',
                '2xl': '1rem',
            },
        },
    },
    plugins: [],
};
