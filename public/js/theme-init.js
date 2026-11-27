// Smart QA - public/js/theme-init.js
try {
  if (localStorage.getItem("qa-theme") === "dark")
    document.documentElement.classList.add("dark");
} catch (e) {}
