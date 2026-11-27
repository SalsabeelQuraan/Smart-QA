/* Smart QA - public/js/pages/reset.js
   Reset-password page: theme, language (EN/AR + RTL), validation,
   POST /api/auth/forgot (without ?token) and POST /api/auth/reset (with ?token=...). */
(function () {
  "use strict";

  var CONFIG = {
    forgotEndpoint: "/api/auth/forgot",
    resetEndpoint: "/api/auth/reset",
    themeKey: "qa-theme",
    langKey: "qa-lang",
    minPassword: 10,
  };

  var I18N = {
    en: {
      pageTitle: "Smart QA — Reset Password",
      brandTitle: "Course quality you can measure.",
      brandSub:
        "Log in to audit workload, assessments and learning outcomes — or to plan your own semester.",
      b1: "Workload heatmaps and early warnings",
      b2: "CLO alignment and exam analysis",
      b3: "Study planner, grades and achievements",
      brandFoot: "Academic Governance Platform",
      back: "Back to home",
      title: "Reset your password",
      askSub: "Enter your email and we will send you a reset link.",
      newSub: "Choose a new password.",
      emailPlaceholder: "name@university.edu",
      emailAria: "Email address",
      send: "Send reset link",
      passwordPlaceholder:
        "New password (at least 10 characters with letters & numbers)",
      passwordAria: "New password",
      confirmPlaceholder: "Repeat the password",
      confirmAria: "Confirm new password",
      save: "Save new password",
      backLogin: "Back to log in",
      toggleThemeAria: "Toggle theme",
      badEmail: "Please enter a valid email address.",
      weak: "Password must be at least 10 characters and include both letters and numbers.",
      mismatch: "Passwords do not match.",
      sent: "If this email has an account, a reset link is on its way. It is valid for 1 hour.",
      done: "Password changed. Taking you to the login page...",
      network: "Could not reach the server.",
      generic: "Something went wrong.",
    },
    ar: {
      pageTitle: "Smart QA — استعادة كلمة المرور",
      brandTitle: "جودة مقررات يمكن قياسها.",
      brandSub:
        "سجّل الدخول لتدقيق العبء الدراسي والتقييمات ومخرجات التعلّم — أو لتخطيط فصلك الدراسي.",
      b1: "خرائط حرارية للعبء وإنذارات مبكرة",
      b2: "مواءمة مخرجات التعلّم وتحليل الامتحانات",
      b3: "مخطط الدراسة والدرجات والإنجازات",
      brandFoot: "منصة الحوكمة الأكاديمية",
      back: "العودة للرئيسية",
      title: "استعادة كلمة المرور",
      askSub: "أدخل بريدك الإلكتروني وسنرسل لك رابط الاستعادة.",
      newSub: "اختر كلمة مرور جديدة.",
      emailPlaceholder: "name@university.edu",
      emailAria: "البريد الإلكتروني",
      send: "أرسل رابط الاستعادة",
      passwordPlaceholder:
        "كلمة مرور جديدة (10 أحرف على الأقل وتشمل حروفاً وأرقاماً)",
      passwordAria: "كلمة المرور الجديدة",
      confirmPlaceholder: "أعد إدخال كلمة المرور",
      confirmAria: "تأكيد كلمة المرور الجديدة",
      save: "حفظ كلمة المرور الجديدة",
      backLogin: "العودة لتسجيل الدخول",
      toggleThemeAria: "تبديل المظهر",
      badEmail: "يرجى إدخال بريد إلكتروني صحيح.",
      weak: "يجب أن تتكون كلمة المرور من 10 أحرف على الأقل وتحتوي على حروف وأرقام.",
      mismatch: "كلمتا المرور غير متطابقتين.",
      sent: "إذا كان لهذا البريد حساب فسيصلك رابط الاستعادة وهو صالح لمدة ساعة.",
      done: "تم تغيير كلمة المرور. جارٍ تحويلك لصفحة الدخول...",
      network: "تعذّر الوصول إلى الخادم.",
      generic: "حدث خطأ ما.",
    },
  };

  var currentLang = "en";

  var strongEnough = function (pw) {
    return (
      pw.length >= CONFIG.minPassword && /[A-Za-z]/.test(pw) && /\d/.test(pw)
    );
  };

  function $(id) {
    return document.getElementById(id);
  }

  function t(key) {
    return (I18N[currentLang] && I18N[currentLang][key]) || I18N.en[key] || key;
  }

  var read = window.qaStore.read;
  var write = window.qaStore.write;
  var remove = window.qaStore.remove;

  var token = "";
  try {
    token = new URLSearchParams(window.location.search).get("token") || "";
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
    if ($("sub")) $("sub").textContent = token ? t("newSub") : t("askSub");
    if ($("email")) {
      $("email").placeholder = t("emailPlaceholder");
      $("email").setAttribute("aria-label", t("emailAria"));
    }
    if ($("password")) {
      $("password").placeholder = t("passwordPlaceholder");
      $("password").setAttribute("aria-label", t("passwordAria"));
    }
    if ($("confirm")) {
      $("confirm").placeholder = t("confirmPlaceholder");
      $("confirm").setAttribute("aria-label", t("confirmAria"));
    }
    if ($("theme")) $("theme").setAttribute("aria-label", t("toggleThemeAria"));
  }

  function applyLang(lang) {
    currentLang = I18N[lang] ? lang : "en";
    document.documentElement.lang = currentLang;
    document.documentElement.dir = currentLang === "ar" ? "rtl" : "ltr";

    var nodes = document.querySelectorAll("[data-i18n]");
    for (var i = 0; i < nodes.length; i++) {
      var key = nodes[i].getAttribute("data-i18n");
      if (I18N[currentLang][key] !== undefined) {
        nodes[i].textContent = I18N[currentLang][key];
      }
    }

    var langTxt = $("langTxt");
    if (langTxt) {
      langTxt.textContent =
        currentLang === "ar" ? "English / LTR" : "العربية / RTL";
    }

    document.title = t("pageTitle");
    applyFieldTexts();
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

  function setError(msg) {
    $("formErrorText").textContent = msg || "";
    $("formError").classList.toggle("hidden", !msg);
    if (msg) $("formOk").classList.add("hidden");
  }

  function setOk(msg) {
    $("formOk").textContent = msg || "";
    $("formOk").classList.toggle("hidden", !msg);
    if (msg) $("formError").classList.add("hidden");
  }

  function busy(form, on) {
    form.querySelector("button").disabled = on;
  }

  function formatError(err) {
    if (err && err.message === "network") return t("network");
    return (err && err.message) || t("generic");
  }

  document.addEventListener("DOMContentLoaded", function () {
    initTheme();
    initLang();

    var ask = $("askForm");
    var neu = $("newForm");

    if (token) {
      ask.classList.add("hidden");
      neu.classList.remove("hidden");
    }
    applyFieldTexts();

    ask.addEventListener("submit", function (e) {
      e.preventDefault();
      setError("");
      var email = $("email").value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return setError(t("badEmail"));
      }
      busy(ask, true);
      window.api
        .post(CONFIG.forgotEndpoint, { email: email }, { auth: false })
        .then(function () {
          setOk(t("sent"));
        })
        .catch(function (err) {
          setError(formatError(err));
        })
        .then(function () {
          busy(ask, false);
        });
    });

    neu.addEventListener("submit", function (e) {
      e.preventDefault();
      setError("");
      var pw = $("password").value;
      if (!strongEnough(pw)) return setError(t("weak"));
      if (pw !== $("confirm").value) return setError(t("mismatch"));
      busy(neu, true);
      window.api
        .post(
          CONFIG.resetEndpoint,
          { token: token, password: pw },
          { auth: false },
        )
        .then(function () {
          setOk(t("done"));
          setTimeout(function () {
            window.location.href = "login.html";
          }, 1500);
        })
        .catch(function (err) {
          setError(formatError(err));
          busy(neu, false);
        });
    });
  });
})();
