// Smart QA - public/js/theme-init.js
(function () {
  "use strict";
  function readVal(key) {
    try {
      return localStorage.getItem(key) || sessionStorage.getItem(key);
    } catch (e) {
      return null;
    }
  }

  try {
    var saved = readVal("qa-theme");
    var prefersDark =
      window.matchMedia &&
      window.matchMedia("(prefers-color-scheme: dark)").matches;
    var dark =
      saved === "dark" ? true : saved === "light" ? false : !!prefersDark;
    document.documentElement.classList.toggle("dark", dark);

    var lang = readVal("qa-lang");
    if (lang === "ar" || lang === "en") {
      document.documentElement.lang = lang;
      document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    }
  } catch (e) {}
})();
