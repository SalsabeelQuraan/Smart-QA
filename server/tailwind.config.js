// Smart QA - server/tailwind.config.js
module.exports = {
    darkMode: 'class',
    content: ['../public/**/*.html', '../public/js/**/*.js'],
    safelist: [{ pattern: /^(bg|text)-(emerald|amber|violet|slate)-(400|500)$/ }, { pattern: /^(bg|text)-(sec|err|high)$/ }],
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
                err: 'rgb(var(--err) / <alpha-value>)',
                errc: 'rgb(var(--errc) / <alpha-value>)',
            },
            fontFamily: {
                sans: ['Inter', 'Cairo', 'ui-sans-serif', 'system-ui', 'sans-serif'],
                display: ['Plus Jakarta Sans', 'Cairo', 'ui-sans-serif', 'system-ui', 'sans-serif'],
                arabic: ['Cairo', 'Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
            },
            borderRadius: {
                xl: '0.75rem',
                '2xl': '1rem',
            },
        },
    },
    plugins: [],
};
