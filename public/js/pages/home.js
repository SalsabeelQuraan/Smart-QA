/* Smart QA - public/js/pages/home.js
   Landing page (index.html): theme, language (EN/AR + RTL) from unified locale JSON,
   mobile menu, animated stats, footer year and smooth anchor scrolling. */
(function () {
  "use strict";

  var THEME_KEY = "qa-theme";
  var LANG_KEY = "qa-lang";
  var LOCALE_PATHS = {
    en: "/i18n/en.json",
    ar: "/i18n/ar.json",
  };

  var locales = {
    en: {},
    ar: {},
  };
  var localesPromise = null;
  var currentLang = "en";

  function loadLocales() {
    if (localesPromise) return localesPromise;
    localesPromise = Promise.all(
      ["en", "ar"].map(function (code) {
        return fetch(LOCALE_PATHS[code], { cache: "no-store" })
          .then(function (res) {
            return res.ok ? res.json() : {};
          })
          .then(function (data) {
            locales[code] = (data && data.home) || {};
          })
          .catch(function () {});
      }),
    );
    return localesPromise;
  }

  function $(id) {
    return document.getElementById(id);
  }

  var store = window.qaStore || {};
  var read =
    typeof store.read === "function"
      ? store.read
      : function (k) {
          try {
            return localStorage.getItem(k);
          } catch (e) {
            return null;
          }
        };
  var write =
    typeof store.write === "function"
      ? store.write
      : function (k, v) {
          try {
            localStorage.setItem(k, v);
          } catch (e) {}
        };

  function applyTheme(theme, isManual) {
    var dark = theme === "dark";
    document.documentElement.classList.toggle("dark", dark);
    if (isManual) {
      document.documentElement.setAttribute("data-theme-manual", "1");
    }
    var ic = $("themeIc");
    if (ic) ic.textContent = dark ? "light_mode" : "dark_mode";
  }

  function initTheme() {
    var saved = read(THEME_KEY);
    var prefersDark =
      window.matchMedia &&
      window.matchMedia("(prefers-color-scheme: dark)").matches;
    applyTheme(
      saved === "dark" || (saved == null && prefersDark) ? "dark" : "light",
      saved === "dark" || saved === "light",
    );
    var btn = $("theme");
    if (!btn) return;
    btn.addEventListener("click", function () {
      var next = document.documentElement.classList.contains("dark")
        ? "light"
        : "dark";
      write(THEME_KEY, next);
      applyTheme(next, true);
    });
  }

  function applyLang(lang) {
    currentLang = lang === "ar" ? "ar" : "en";
    var dict = locales[currentLang] || {};

    document.documentElement.lang = currentLang;
    document.documentElement.dir = currentLang === "ar" ? "rtl" : "ltr";

    var nodes = document.querySelectorAll("[data-i18n]");
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.hasAttribute("data-count") && el.dataset.animated) continue;
      var key = el.getAttribute("data-i18n");
      if (dict[key] !== undefined) el.textContent = dict[key];
    }

    var langTxt = $("langTxt");
    if (langTxt) {
      langTxt.textContent =
        dict.toLang ||
        (currentLang === "ar" ? "English / LTR" : "العربية / RTL");
    }

    document.title =
      dict.pageTitle ||
      (currentLang === "ar"
        ? "Smart QA — منصة الحوكمة الأكاديمية"
        : "Smart QA — Academic Governance Platform");
  }

  function initLang() {
    var saved = read(LANG_KEY);
    currentLang = saved === "ar" ? "ar" : "en";
    applyLang(currentLang);

    loadLocales().then(function () {
      applyLang(currentLang);
    });

    var btn = $("lang");
    if (!btn) return;
    btn.addEventListener("click", function () {
      var next = currentLang === "ar" ? "en" : "ar";
      write(LANG_KEY, next);
      applyLang(next);
    });
  }

  function initMenu() {
    var btn = $("menuBtn");
    var menu = $("mobileMenu");
    if (!btn || !menu) return;

    var syncExpanded = function () {
      btn.setAttribute(
        "aria-expanded",
        String(!menu.classList.contains("hidden")),
      );
    };
    syncExpanded();

    btn.addEventListener("click", function () {
      menu.classList.toggle("hidden");
      syncExpanded();
    });

    var links = menu.querySelectorAll("a");
    for (var i = 0; i < links.length; i++) {
      links[i].addEventListener("click", function () {
        menu.classList.add("hidden");
        syncExpanded();
      });
    }

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !menu.classList.contains("hidden")) {
        menu.classList.add("hidden");
        syncExpanded();
        btn.focus();
      }
    });
  }

  function animateCount(el) {
    var target = parseInt(el.getAttribute("data-count"), 10);
    if (isNaN(target)) return;

    var duration = 1200;
    var start = null;
    el.dataset.animated = "running";

    function step(ts) {
      if (start === null) start = ts;
      var progress = Math.min((ts - start) / duration, 1);
      var eased = 1 - Math.pow(1 - progress, 3);
      el.textContent = String(Math.round(target * eased));
      if (progress < 1) {
        requestAnimationFrame(step);
      } else {
        el.dataset.animated = "done";
      }
    }
    el.textContent = "0";
    requestAnimationFrame(step);
  }

  function initStats() {
    var counters = document.querySelectorAll("[data-count]");
    if (!counters.length) return;

    var reduce =
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || !("IntersectionObserver" in window)) {
      counters.forEach(function (el) {
        var target = parseInt(el.getAttribute("data-count"), 10);
        if (!isNaN(target)) {
          el.textContent = String(target);
          el.dataset.animated = "done";
        }
      });
      return;
    }

    var observer = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            animateCount(entry.target);
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.4 },
    );

    counters.forEach(function (el) {
      observer.observe(el);
    });
  }

  function initYear() {
    var y = $("year");
    if (y) y.textContent = String(new Date().getFullYear());
  }

  function findAnchorTarget(href) {
    if (!href || href === "#" || href.charAt(0) !== "#") return null;
    var rawId = href.slice(1);
    if (!rawId) return null;
    var byId = document.getElementById(rawId);
    if (byId) return byId;
    try {
      var escaped =
        window.CSS && typeof window.CSS.escape === "function"
          ? window.CSS.escape(rawId)
          : rawId.replace(/([^\w-])/g, "\\$1");
      return document.querySelector("#" + escaped);
    } catch (e) {
      return null;
    }
  }

  function initAnchors() {
    var links = document.querySelectorAll('a[href^="#"]');
    for (var i = 0; i < links.length; i++) {
      links[i].addEventListener("click", function (e) {
        var target = findAnchorTarget(this.getAttribute("href"));
        if (!target) return;
        e.preventDefault();
        var top = target.getBoundingClientRect().top + window.pageYOffset - 64;
        window.scrollTo({ top: top, behavior: "smooth" });
      });
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    initTheme();
    initLang();
    initMenu();
    initStats();
    initYear();
    initAnchors();
  });
})();
