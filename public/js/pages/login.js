/* Smart QA - public/js/pages/login.js
   Login page (login.html): theme, language (EN/AR + RTL), password toggle, validation,
   POST /api/auth/login, sync saved preferences, then redirect to role dashboard. */
(function () {
  "use strict";

  var CONFIG = {
    endpoint: "/api/auth/login",
    meEndpoint: "/api/auth/me",
    tokenKey: "qa-token",
    userKey: "qa-user",
    themeKey: "qa-theme",
    langKey: "qa-lang",
    redirect: {
      professor: "professor/dashboard.html",
      student: "student/dashboard.html",
    },
  };

  var I18N = {
    en: {
      brandTitle: "Course quality you can measure.",
      brandSub:
        "Log in to audit workload, assessments and learning outcomes — or to plan your own semester.",
      b1: "Workload heatmaps and early warnings",
      b2: "CLO alignment and exam analysis",
      b3: "Study planner, grades and achievements",
      brandFoot: "Academic Governance Platform",
      back: "Back to home",
      title: "Welcome back",
      sub: "Log in to continue to your dashboard.",
      email: "Email",
      emailPh: "name@university.edu",
      password: "Password",
      passwordPh: "Enter your password",
      showPw: "Show password",
      hidePw: "Hide password",
      toggleTheme: "Toggle theme",
      forgot: "Forgot password?",
      remember: "Keep me signed in",
      submit: "Log in",
      noAccount: "Don't have an account?",
      signup: "Create one",
      msgEmailReq: "Please enter your email.",
      msgEmailBad: "Please enter a valid email address.",
      msgPwReq: "Please enter your password.",
      msgInvalid: "Incorrect email or password.",
      msgNetwork: "Could not reach the server. Please try again.",
      msgSuccess: "Signed in successfully.",
      msgVerifiedOk: "Email verified. You can log in now.",
      msgVerifiedBad: "The verification link is invalid or has expired.",
    },

    ar: {
      brandTitle: "جودة مقررات يمكن قياسها.",
      brandSub:
        "سجّل الدخول لتدقيق العبء الدراسي والتقييمات ومخرجات التعلّم — أو لتخطيط فصلك الدراسي.",
      b1: "خرائط حرارية للعبء وإنذارات مبكرة",
      b2: "مواءمة مخرجات التعلّم وتحليل الامتحانات",
      b3: "مخطط الدراسة والدرجات والإنجازات",
      brandFoot: "منصة الحوكمة الأكاديمية",
      back: "العودة للرئيسية",
      title: "مرحباً بعودتك",
      sub: "سجّل الدخول للمتابعة إلى لوحة التحكم.",
      email: "البريد الإلكتروني",
      emailPh: "name@university.edu",
      password: "كلمة المرور",
      passwordPh: "أدخل كلمة المرور",
      showPw: "إظهار كلمة المرور",
      hidePw: "إخفاء كلمة المرور",
      toggleTheme: "تبديل المظهر",
      forgot: "نسيت كلمة المرور؟",
      remember: "أبقِني مسجلاً للدخول",
      submit: "تسجيل الدخول",
      noAccount: "ليس لديك حساب؟",
      signup: "أنشئ حساباً",
      msgEmailReq: "يرجى إدخال البريد الإلكتروني.",
      msgEmailBad: "يرجى إدخال بريد إلكتروني صحيح.",
      msgPwReq: "يرجى إدخال كلمة المرور.",
      msgInvalid: "البريد الإلكتروني أو كلمة المرور غير صحيحة.",
      msgNetwork: "تعذّر الاتصال بالخادم. حاول مرة أخرى.",
      msgSuccess: "تم تسجيل الدخول بنجاح.",
      msgVerifiedOk: "تم تأكيد بريدك الإلكتروني. يمكنك تسجيل الدخول الآن.",
      msgVerifiedBad: "رابط التأكيد غير صالح أو منتهي الصلاحية.",
    },
  };

  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  var currentLang = "en";

  function $(id) {
    return document.getElementById(id);
  }
  function t(key) {
    return (I18N[currentLang] && I18N[currentLang][key]) || I18N.en[key] || key;
  }

  var read = window.qaStore.read;
  var write = window.qaStore.write;
  var remove = window.qaStore.remove;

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
    currentLang = I18N[lang] ? lang : "en";
    document.documentElement.lang = currentLang;
    document.documentElement.dir = currentLang === "ar" ? "rtl" : "ltr";

    var nodes = document.querySelectorAll("[data-i18n]");
    for (var i = 0; i < nodes.length; i++) {
      var key = nodes[i].getAttribute("data-i18n");
      if (I18N[currentLang][key] !== undefined)
        nodes[i].textContent = I18N[currentLang][key];
    }

    var langTxt = $("langTxt");
    if (langTxt)
      langTxt.textContent =
        currentLang === "ar" ? "English / LTR" : "العربية / RTL";

    document.title =
      currentLang === "ar" ? "Smart QA — تسجيل الدخول" : "Smart QA — Log in";

    syncFieldLabels();
  }

  function initLang() {
    applyLang(read(CONFIG.langKey) === "ar" ? "ar" : "en");
    var btn = $("lang");
    if (!btn) return;
    btn.addEventListener("click", function () {
      var next = currentLang === "ar" ? "en" : "ar";
      write(CONFIG.langKey, next);
      applyLang(next);
    });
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

  function saveSession(data, remember) {
    var area = remember ? localStorage : sessionStorage;
    var other = remember ? sessionStorage : localStorage;
    remove(CONFIG.userKey, other);
    remove(CONFIG.tokenKey, other);
    if (data && data.token) write(CONFIG.tokenKey, data.token, area);
    if (data && data.user)
      write(CONFIG.userKey, JSON.stringify(data.user), area);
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

  function getSessionUser() {
    var raw = read(CONFIG.userKey) || read(CONFIG.userKey, sessionStorage);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch (e) {
      return null;
    }
  }

  function goToDashboard(role) {
    var target = CONFIG.redirect[role] || CONFIG.redirect.student;
    window.location.href = target;
  }

  function initForm() {
    var form = $("loginForm");
    if (!form) return;

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      setFormError("");

      var email = $("email").value.trim();
      var password = $("password").value;
      var remember = $("remember") ? $("remember").checked : false;

      if (!validate(email, password)) return;

      setLoading(true);

      fetch(CONFIG.endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          email: email,
          password: password,
          remember: remember,
        }),
      })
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

          saveSession(r.data, remember);
          syncUserPrefs(r.data);
          notify(t("msgSuccess"));

          var user = (r.data && r.data.user) || {};
          goToDashboard(user.role);
        })
        .catch(function () {
          setFormError(t("msgNetwork"));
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

  function clearSession() {
    [localStorage, sessionStorage].forEach(function (area) {
      remove(CONFIG.tokenKey, area);
      remove(CONFIG.userKey, area);
    });
  }

  function redirectIfSessionValid() {
    var user = getSessionUser();
    if (!user || !user.role) return;

    fetch(CONFIG.meEndpoint, {
      headers: { Accept: "application/json" },
      credentials: "same-origin",
    })
      .then(function (res) {
        if (res.status === 401 || res.status === 403) {
          clearSession();
          return;
        }
        if (!res.ok) return;
        return res.json().then(function (d) {
          goToDashboard(((d && d.user) || user).role);
        });
      })
      .catch(function () {});
  }

  function initVerifiedBanner() {
    var params;
    try {
      params = new URLSearchParams(window.location.search);
    } catch (e) {
      return;
    }
    var v = params.get("verified");
    if (v === "1") {
      notify(t("msgVerifiedOk"));
    } else if (v === "0") {
      notify(t("msgVerifiedBad"));
    }
    if (
      (v === "1" || v === "0") &&
      window.history &&
      window.history.replaceState
    ) {
      params.delete("verified");
      var qs = params.toString();
      window.history.replaceState(
        {},
        document.title,
        window.location.pathname + (qs ? "?" + qs : "") + window.location.hash,
      );
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    initTheme();
    initLang();
    initVerifiedBanner();
    initPasswordToggle();
    initForm();
    redirectIfSessionValid();
  });
})();
