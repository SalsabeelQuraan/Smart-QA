/* Smart QA - public/js/pages/reset.js
   Reset-password page: theme, language (EN/AR + RTL via JSON locales), validation,
   POST /api/auth/forgot (without ?token) and POST /api/auth/reset (with ?token=...). */
(function () {
  "use strict";

  var sharedPolicy = window.qaPasswordPolicy || {};
  var PASSWORD_POLICY = sharedPolicy.policy || {
    minLength: 10,
    maxBytes: 72,
    hasLetter: /[A-Za-z]/,
    hasDigit: /\d/,
  };

  function byteLength(str) {
    if (typeof TextEncoder !== "undefined") {
      return new TextEncoder().encode(str).length;
    }
    return str.length;
  }

  function strongEnough(pw) {
    if (typeof sharedPolicy.strongEnough === "function") {
      return sharedPolicy.strongEnough(pw);
    }
    if (typeof pw !== "string") return false;
    var maxBytes = PASSWORD_POLICY.maxBytes || 72;
    return (
      pw.length >= PASSWORD_POLICY.minLength &&
      byteLength(pw) <= maxBytes &&
      PASSWORD_POLICY.hasLetter.test(pw) &&
      PASSWORD_POLICY.hasDigit.test(pw)
    );
  }

  var CONFIG = {
    forgotEndpoint: "/api/auth/forgot",
    resetEndpoint: "/api/auth/reset",
    themeKey: "qa-theme",
    langKey: "qa-lang",
    loginPage: "login.html",
  };

  var i18n = null;
  var currentLang = "en";

  function $(id) {
    return document.getElementById(id);
  }

  function t(key, params) {
    if (!i18n || typeof i18n.t !== "function") return key;
    return i18n.t(key, params);
  }

  function policyParams() {
    return {
      min: PASSWORD_POLICY.minLength,
      maxBytes: PASSWORD_POLICY.maxBytes || 72,
    };
  }

  var read = window.qaStore.read;
  var write = window.qaStore.write;

  var token = "";
  try {
    token = (
      new URLSearchParams(window.location.search).get("token") || ""
    ).trim();
  } catch (e) {}

  function applyTheme(theme) {
    var dark = theme === "dark";
    document.documentElement.classList.toggle("dark", dark);
    var ic = $("themeIc");
    if (ic) ic.textContent = dark ? "light_mode" : "dark_mode";
  }

  function initTheme() {
    applyTheme(read(CONFIG.themeKey) === "dark" ? "dark" : "light");
    var btn = $("theme");
    if (!btn) return;
    btn.addEventListener("click", function () {
      var next = document.documentElement.classList.contains("dark")
        ? "light"
        : "dark";
      write(CONFIG.themeKey, next);
      applyTheme(next);
    });
  }

  function applyFieldTexts() {
    var sub = $("sub");
    if (sub) {
      sub.textContent = token ? t("reset.newSub") : t("reset.askSub");
    }

    var email = $("email");
    if (email) {
      email.placeholder = t("reset.emailPlaceholder");
      email.setAttribute("aria-label", t("reset.emailAria"));
    }

    var pw = $("password");
    if (pw) {
      pw.placeholder = t("reset.passwordPlaceholder", policyParams());
      pw.setAttribute("aria-label", t("reset.passwordAria"));
    }

    var confirm = $("confirm");
    if (confirm) {
      confirm.placeholder = t("reset.confirmPlaceholder");
      confirm.setAttribute("aria-label", t("reset.confirmAria"));
    }

    var themeBtn = $("theme");
    if (themeBtn) themeBtn.setAttribute("aria-label", t("common.toggleTheme"));
  }

  function resolveLocaleKey(rawKey) {
    if (!rawKey) return "";
    return rawKey.indexOf(".") === -1 ? "reset." + rawKey : rawKey;
  }

  function applyLang(lang) {
    currentLang = lang === "ar" ? "ar" : "en";
    document.documentElement.lang = currentLang;
    document.documentElement.dir = currentLang === "ar" ? "rtl" : "ltr";

    var nodes = document.querySelectorAll("[data-i18n]");
    for (var i = 0; i < nodes.length; i++) {
      var key = resolveLocaleKey(nodes[i].getAttribute("data-i18n"));
      var translated = t(key);
      if (translated !== key) {
        nodes[i].textContent = translated;
      }
    }

    var langTxt = $("langTxt");
    if (langTxt) {
      langTxt.textContent =
        currentLang === "ar"
          ? t("common.toEnglishLtr")
          : t("common.toArabicRtl");
    }

    document.title = t("reset.pageTitle");
    applyFieldTexts();
  }

  async function initLang() {
    var saved = read(CONFIG.langKey) === "ar" ? "ar" : "en";
    i18n = await window.qaI18n.init(saved);
    applyLang(saved);

    var btn = $("lang");
    if (!btn) return;
    btn.addEventListener("click", async function () {
      var next = currentLang === "ar" ? "en" : "ar";
      write(CONFIG.langKey, next);
      if (i18n && typeof i18n.setLang === "function") {
        await i18n.setLang(next);
      }
      applyLang(next);
    });
  }

  function setError(msg) {
    var errText = $("formErrorText");
    var errBox = $("formError");
    var okBox = $("formOk");
    if (errText) errText.textContent = msg || "";
    if (errBox) {
      errBox.setAttribute("aria-live", "assertive");
      errBox.classList.toggle("hidden", !msg);
    }
    if (msg && okBox) okBox.classList.add("hidden");
  }

  function setOk(msg) {
    var okBox = $("formOk");
    var errBox = $("formError");
    if (okBox) {
      okBox.setAttribute("aria-live", "polite");
      okBox.textContent = msg || "";
      okBox.classList.toggle("hidden", !msg);
    }
    if (msg && errBox) errBox.classList.add("hidden");
  }

  function clearFeedback() {
    var errBox = $("formError");
    var okBox = $("formOk");
    if (errBox) errBox.classList.add("hidden");
    if (okBox) okBox.classList.add("hidden");
  }

  function busy(form, on) {
    var btn =
      form &&
      (form.querySelector('button[type="submit"]') ||
        form.querySelector("button"));
    if (btn) btn.disabled = on;
  }

  function formatError(err) {
    if (err && err.message === "network") return t("common.networkError");
    return (err && err.message) || t("reset.generic");
  }

  document.addEventListener("DOMContentLoaded", async function () {
    initTheme();
    await initLang();

    var ask = $("askForm");
    var neu = $("newForm");

    if (token && ask && neu) {
      ask.classList.add("hidden");
      neu.classList.remove("hidden");
    }
    applyFieldTexts();

    ["email", "password", "confirm"].forEach(function (id) {
      var input = $(id);
      if (input) input.addEventListener("input", clearFeedback);
    });

    if (ask) {
      ask.addEventListener("submit", function (e) {
        e.preventDefault();
        setError("");
        var emailEl = $("email");
        var email = emailEl ? emailEl.value.trim() : "";
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          return setError(t("reset.badEmail"));
        }
        busy(ask, true);
        window.api
          .post(CONFIG.forgotEndpoint, { email: email }, { auth: false })
          .then(function () {
            setOk(t("reset.sent"));
          })
          .catch(function (err) {
            setError(formatError(err));
          })
          .finally(function () {
            busy(ask, false);
          });
      });
    }

    if (neu) {
      neu.addEventListener("submit", function (e) {
        e.preventDefault();
        setError("");
        var pwEl = $("password");
        var confirmEl = $("confirm");
        var pw = pwEl ? pwEl.value : "";
        var confirm = confirmEl ? confirmEl.value : "";

        if (!strongEnough(pw)) {
          return setError(t("reset.weak", policyParams()));
        }
        if (pw !== confirm) return setError(t("reset.mismatch"));

        busy(neu, true);
        var succeeded = false;
        window.api
          .post(
            CONFIG.resetEndpoint,
            { token: token, password: pw },
            { auth: false },
          )
          .then(function () {
            succeeded = true;
            setOk(t("reset.done"));
            setTimeout(function () {
              window.location.href = CONFIG.loginPage;
            }, 1500);
          })
          .catch(function (err) {
            setError(formatError(err));
          })
          .finally(function () {
            if (!succeeded) busy(neu, false);
          });
      });
    }
  });
})();
