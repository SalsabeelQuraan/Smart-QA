// Smart-qa public/js/print-report.js
(function () {
  "use strict";

  var printTriggered = false;
  var closeTriggered = false;

  function readStoredLang() {
    if (window.qaStore && typeof window.qaStore.read === "function") {
      return window.qaStore.read("qa-lang") || "";
    }
    try {
      return (
        localStorage.getItem("qa-lang") ||
        sessionStorage.getItem("qa-lang") ||
        ""
      );
    } catch (e) {
      return "";
    }
  }

  function applyStoredDirection() {
    var lang = readStoredLang();
    if (lang === "ar" || lang === "en") {
      document.documentElement.lang = lang;
      document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    }
  }

  function autoCloseEnabled() {
    try {
      var params = new URLSearchParams(window.location.search);
      return params.get("autoclose") !== "0";
    } catch (e) {
      return true;
    }
  }

  applyStoredDirection();

  window.addEventListener("load", function () {
    if (printTriggered) return;
    printTriggered = true;
    applyStoredDirection();
    setTimeout(function () {
      if (typeof window.print === "function") {
        window.print();
      }
    }, 150);
  });

  window.addEventListener("afterprint", function () {
    if (closeTriggered || !autoCloseEnabled()) return;
    if (!window.opener || window.opener.closed) return;
    closeTriggered = true;
    setTimeout(function () {
      if (window.opener && !window.opener.closed) {
        window.close();
      }
    }, 250);
  });
})();
