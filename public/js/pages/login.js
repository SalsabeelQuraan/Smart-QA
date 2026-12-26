/* Smart QA - public/js/pages/login.js
   Login page (login.html): theme, language (EN/AR + RTL) from unified locale JSON,
   password toggle, validation, POST /api/auth/login, sync saved preferences,
   then redirect to role dashboard.

   Authentication uses HttpOnly cookies; only non-sensitive user metadata (qa-user)
   is cached on the client for UI/redirect convenience. */
(function () {
  "use strict";

  var CONFIG = {
    endpoint: "/api/auth/login",
    meEndpoint: "/api/auth/me",
    userKey: "qa-user",
    themeKey: "qa-theme",
    langKey: "qa-lang",
    requestTimeoutMs: 15000,
    redirect: {
      professor: "professor/dashboard.html",
      student: "student/dashboard.html",
    },
  };

  var LOCALE_PATHS = {
    en: "/i18n/en.json",
    ar: "/i18n/ar.json",
  };

  var locales = {
    en: {},
    ar: {},
  };
  var localesPromise = null;
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  var currentLang = "en";
  var isSubmitting = false;
  var sessionController = null;

  function loadLocales() {
    if (localesPromise) return localesPromise;
    localesPromise = Promise.all(
      ["en", "ar"].map(function (code) {
        return fetch(LOCALE_PATHS[code], { cache: "no-store" })
          .then(function (res) {
            return res.ok ? res.json() : {};
          })
          .then(function (data) {
            locales[code] = (data && data.login) || {};
          })
          .catch(function () {});
      }),
    );
    return localesPromise;
  }

  function $(id) {
    return document.getElementById(id);
  }

  function t(key) {
    var cur = locales[currentLang] || {};
    var en = locales.en || {};
    if (Object.prototype.hasOwnProperty.call(cur, key)) return cur[key];
    if (Object.prototype.hasOwnProperty.call(en, key)) return en[key];
    return key;
  }

  var store = window.qaStore || {};
  var read =
    typeof store.read === "function"
      ? store.read
      : function (k, area) {
          try {
            return (area || localStorage).getItem(k);
          } catch (e) {
            return null;
          }
        };
  var write =
    typeof store.write === "function"
      ? store.write
      : function (k, v, area) {
          try {
            (area || localStorage).setItem(k, v);
          } catch (e) {}
        };
  var remove =
    typeof store.remove === "function"
      ? store.remove
      : function (k, area) {
          try {
            (area || localStorage).removeItem(k);
          } catch (e) {}
        };

  function notify(msg) {
    if (typeof window.toast === "function") return window.toast(msg);
    if (typeof window.showToast === "function") return window.showToast(msg);
    var el = $("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.remove("opacity-0");
    clearTimeout(notify._t);
    notify._t = setTimeout(function () {
      el.classList.add("opacity-0");
    }, 2800);
  }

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
    var saved = read(CONFIG.themeKey);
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
      write(CONFIG.themeKey, next);
      applyTheme(next, true);
    });
  }

  function syncFieldLabels() {
    var email = $("email");
    if (email) {
      email.placeholder = t("emailPh");
      email.setAttribute("aria-label", t("email"));
    }

    var pw = $("password");
    if (pw) {
      pw.placeholder = t("passwordPh");
      pw.setAttribute("aria-label", t("password"));
    }

    var togglePw = $("togglePw");
    if (togglePw && pw) {
      togglePw.setAttribute(
        "aria-label",
        pw.type === "password" ? t("showPw") : t("hidePw"),
      );
    }

    var themeBtn = $("theme");
    if (themeBtn) {
      themeBtn.setAttribute("aria-label", t("toggleTheme"));
    }
  }

  function applyLang(lang) {
    currentLang = lang === "ar" ? "ar" : "en";
    var dict = locales[currentLang] || {};
    document.documentElement.lang = currentLang;
    document.documentElement.dir = currentLang === "ar" ? "rtl" : "ltr";

    var nodes = document.querySelectorAll("[data-i18n]");
    for (var i = 0; i < nodes.length; i++) {
      var key = nodes[i].getAttribute("data-i18n");
      if (dict[key] !== undefined) nodes[i].textContent = dict[key];
    }

    var langTxt = $("langTxt");
    if (langTxt) {
      langTxt.textContent =
        dict.toLang ||
        (currentLang === "ar" ? "English / LTR" : "العربية / RTL");
    }

    document.title =
      dict.pageTitle ||
      (currentLang === "ar" ? "Smart QA — تسجيل الدخول" : "Smart QA — Log in");

    syncFieldLabels();
  }

  function initLang() {
    currentLang = read(CONFIG.langKey) === "ar" ? "ar" : "en";
    applyLang(currentLang);

    var promise = loadLocales().then(function () {
      applyLang(currentLang);
    });

    var btn = $("lang");
    if (btn) {
      btn.addEventListener("click", function () {
        var next = currentLang === "ar" ? "en" : "ar";
        write(CONFIG.langKey, next);
        applyLang(next);
      });
    }

    return promise;
  }

  function initPasswordToggle() {
    var btn = $("togglePw");
    var input = $("password");
    var ic = $("togglePwIc");
    if (!btn || !input) return;
    btn.addEventListener("click", function () {
      var show = input.type === "password";
      input.type = show ? "text" : "password";
      if (ic) ic.textContent = show ? "visibility_off" : "visibility";
      btn.setAttribute("aria-label", show ? t("hidePw") : t("showPw"));
    });
  }

  function setFieldError(id, msg) {
    var el = $(id);
    if (!el) return;
    if (msg) {
      el.textContent = msg;
      el.classList.remove("hidden");
    } else {
      el.textContent = "";
      el.classList.add("hidden");
    }
  }

  function setFormError(msg) {
    var box = $("formError");
    var text = $("formErrorText");
    if (!box || !text) return;
    if (msg) {
      text.textContent = msg;
      box.classList.remove("hidden");
    } else {
      text.textContent = "";
      box.classList.add("hidden");
    }
  }

  function setLoading(loading) {
    isSubmitting = loading;
    var btn = $("submitBtn");
    var spin = $("submitSpin");
    if (btn) btn.disabled = loading;
    if (spin) spin.classList.toggle("hidden", !loading);
  }

  function validate(email, password) {
    var ok = true;
    setFieldError("emailErr", "");
    setFieldError("passwordErr", "");

    if (!email) {
      setFieldError("emailErr", t("msgEmailReq"));
      ok = false;
    } else if (!EMAIL_RE.test(email)) {
      setFieldError("emailErr", t("msgEmailBad"));
      ok = false;
    }
    if (!password) {
      setFieldError("passwordErr", t("msgPwReq"));
      ok = false;
    }
    return ok;
  }

  function cacheUser(data, remember) {
    var area = remember ? localStorage : sessionStorage;
    var other = remember ? sessionStorage : localStorage;
    remove(CONFIG.userKey, other);
    if (data && data.user) {
      write(CONFIG.userKey, JSON.stringify(data.user), area);
    } else {
      remove(CONFIG.userKey, area);
    }
  }

  function syncUserPrefs(data) {
    var prefs = (data && data.user && data.user.preferences) || {};
    if (prefs.language === "ar" || prefs.language === "en") {
      write(CONFIG.langKey, prefs.language);
    }
    if (prefs.theme === "dark" || prefs.theme === "light") {
      write(CONFIG.themeKey, prefs.theme);
    }
  }

  function getCachedUser() {
    var raw = read(CONFIG.userKey) || read(CONFIG.userKey, sessionStorage);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch (e) {
      return null;
    }
  }

  function goToDashboard(role) {
    var target = Object.prototype.hasOwnProperty.call(CONFIG.redirect, role)
      ? CONFIG.redirect[role]
      : CONFIG.redirect.student;
    window.location.href = target;
  }

  function initForm() {
    var form = $("loginForm");
    if (!form) return;

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (isSubmitting) return;
      if (sessionController) {
        sessionController.abort();
        sessionController = null;
      }
      setFormError("");

      var email = $("email").value.trim().toLowerCase();
      var password = $("password").value;
      var remember = $("remember") ? $("remember").checked : false;

      if (!validate(email, password)) return;

      setLoading(true);

      var controller =
        typeof AbortController === "function" ? new AbortController() : null;
      var timer = null;
      var fetchInit = {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        credentials: "same-origin",
        body: JSON.stringify({
          email: email,
          password: password,
          remember: remember,
        }),
      };

      if (controller) {
        fetchInit.signal = controller.signal;
        timer = setTimeout(function () {
          controller.abort();
        }, CONFIG.requestTimeoutMs);
      }

      fetch(CONFIG.endpoint, fetchInit)
        .then(function (res) {
          return res
            .json()
            .catch(function () {
              return {};
            })
            .then(function (data) {
              return { ok: res.ok, status: res.status, data: data };
            });
        })
        .then(function (r) {
          clearTimeout(timer);
          if (!r.ok) {
            var serverMsg = r.data && (r.data.message || r.data.error);
            var isAuthError =
              r.status === 400 || r.status === 401 || r.status === 403;
            setFormError(
              isAuthError
                ? serverMsg || t("msgInvalid")
                : serverMsg || t("msgNetwork"),
            );
            setLoading(false);
            return;
          }

          cacheUser(r.data, remember);
          syncUserPrefs(r.data);
          notify(t("msgSuccess"));

          var user = (r.data && r.data.user) || {};
          goToDashboard(user.role);
        })
        .catch(function (err) {
          clearTimeout(timer);
          var isTimeout = err && err.name === "AbortError";
          setFormError(
            isTimeout ? t("msgTimeout") || t("msgNetwork") : t("msgNetwork"),
          );
          setLoading(false);
        });
    });

    ["email", "password"].forEach(function (id) {
      var input = $(id);
      if (!input) return;
      input.addEventListener("input", function () {
        setFieldError(id + "Err", "");
        setFormError("");
      });
    });
  }

  function clearCachedUser() {
    [localStorage, sessionStorage].forEach(function (area) {
      remove(CONFIG.userKey, area);
    });
  }

  function redirectIfSessionValid() {
    var user = getCachedUser();
    if (!user || !user.role || isSubmitting) return;

    if (typeof AbortController === "function") {
      sessionController = new AbortController();
    }

    fetch(CONFIG.meEndpoint, {
      headers: { Accept: "application/json" },
      credentials: "same-origin",
      signal: sessionController ? sessionController.signal : undefined,
    })
      .then(function (res) {
        if (isSubmitting) return;
        if (res.status === 401 || res.status === 403) {
          clearCachedUser();
          return;
        }
        if (!res.ok) return;
        return res.json().then(function (d) {
          if (isSubmitting) return;
          goToDashboard(((d && d.user) || user).role);
        });
      })
      .catch(function () {})
      .then(function () {
        sessionController = null;
      });
  }

  function initVerifiedBanner() {
    var params;
    try {
      params = new URLSearchParams(window.location.search);
    } catch (e) {
      return null;
    }
    var v = params.get("verified");
    if (v !== "1" && v !== "0") return null;

    notify(v === "1" ? t("msgVerifiedOk") : t("msgVerifiedBad"));

    if (window.history && window.history.replaceState) {
      params.delete("verified");
      var qs = params.toString();
      window.history.replaceState(
        {},
        document.title,
        window.location.pathname + (qs ? "?" + qs : "") + window.location.hash,
      );
    }
    return v;
  }

  document.addEventListener("DOMContentLoaded", function () {
    initTheme();
    initPasswordToggle();
    initForm();
    initLang().then(function () {
      var verifiedStatus = initVerifiedBanner();
      if (verifiedStatus !== "0") {
        redirectIfSessionValid();
      }
    });
  });
})();
