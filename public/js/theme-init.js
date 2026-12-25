// Smart QA - public/js/theme-init.js
(function () {
  "use strict";
  try {
    var saved = localStorage.getItem("qa-theme");
    var dark = saved === "dark";
    document.documentElement.classList.toggle("dark", dark);
  } catch (e) {}
})();
