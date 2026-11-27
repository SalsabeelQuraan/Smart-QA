/* Smart QA - public/js/pages/register.js
   Registration page (register.html): theme, language (EN/AR + RTL), role selector
   (supports ?role=professor|student), password toggle + strength meter, validation,
   POST to the API, session save and redirect.

   Matches register.html (IDs: lang, langTxt, theme, themeIc, formError, formErrorText,
   registerForm, name, nameErr, email, emailErr, department, departmentErr, idField,
   universityId, universityIdErr, inviteField, inviteCode, password, passwordErr,
   togglePw, togglePwIc, pwStrength, confirm, confirmErr, terms, termsErr,
   submitBtn, submitSpin, submitTxt).

   If the response has a token the user is signed in and sent to the dashboard,
   otherwise they are sent to login.html.
*/
(function () {
  "use strict";

  var CONFIG = {
    endpoint: "/api/auth/register",
    meEndpoint: "/api/auth/me",
    tokenKey: "qa-token",
    userKey: "qa-user",
    themeKey: "qa-theme",
    langKey: "qa-lang",
    minPassword: 10,
    redirect: {
      professor: "professor/dashboard.html",
      student: "student/dashboard.html",
      login: "login.html",
    },
  };

  var I18N = {
    en: {
      brandTitle: "Start auditing course quality today.",
      brandSub:
        "Create a free account as a professor or a student and get your dashboard in under a minute.",
      b1: "Workload heatmaps and early warnings",
      b2: "CLO alignment and exam analysis",
      b3: "Study planner, grades and achievements",
      brandFoot: "Academic Governance Platform",
      back: "Back to home",
      title: "Create your account",
      sub: "Join Smart QA to get started.",
      roleLabel: "I am a",
      roleStudent: "Student",
      roleProfessor: "Professor",
      name: "Full name",
      namePh: "Your full name",
      email: "Email",
      emailPh: "name@university.edu",
      department: "Department",
      departmentPh: "e.g. Computer Science",
      universityId: "University ID",
      universityIdPh: "e.g. 20231234",
      inviteCode: "Professor invite code",
      inviteCodePh: "e.g. PROF-2026",
      password: "Password",
      passwordPh: "At least 10 characters with letters & numbers",
      confirm: "Confirm password",
      confirmPh: "Repeat your password",
      showPw: "Show password",
      hidePw: "Hide password",
      toggleTheme: "Toggle theme",
      terms: "I agree to the Terms of Service and Privacy Policy",
      submit: "Create account",
      haveAccount: "Already have an account?",
      login: "Log in",
      msgNameReq: "Please enter your full name.",
      msgEmailReq: "Please enter your email.",
      msgEmailBad: "Please enter a valid email address.",
      msgIdReq: "Please enter your university ID.",
      msgPwReq: "Please enter a password.",
      msgPwWeak:
        "Password must be at least 10 characters and include both letters and numbers.",
      msgConfirmReq: "Please confirm your password.",
      msgConfirmBad: "Passwords do not match.",
      msgTermsReq: "You must accept the terms to continue.",
      msgExists: "An account with this email already exists.",
      msgGeneric: "Could not create the account. Please try again.",
      msgNetwork: "Could not reach the server. Please try again.",
      msgSuccess: "Account created successfully.",
      msgVerify: "Check your inbox to verify your email.",
    },
    ar: {
      brandTitle: "ابدأ تدقيق جودة المقررات اليوم.",
      brandSub:
        "أنشئ حساباً مجانياً كأستاذ أو كطالب واحصل على لوحة التحكم في أقل من دقيقة.",
      b1: "خرائط حرارية للعبء وإنذارات مبكرة",
      b2: "مواءمة مخرجات التعلّم وتحليل الامتحانات",
      b3: "مخطط الدراسة والدرجات والإنجازات",
      brandFoot: "منصة الحوكمة الأكاديمية",
      back: "العودة للرئيسية",
      title: "أنشئ حسابك",
      sub: "انضم إلى Smart QA للبدء.",
      roleLabel: "أنا",
      roleStudent: "طالب",
      roleProfessor: "أستاذ",
      name: "الاسم الكامل",
      namePh: "اسمك الكامل",
      email: "البريد الإلكتروني",
      emailPh: "name@university.edu",
      department: "القسم",
      departmentPh: "مثال: علوم الحاسوب",
      universityId: "الرقم الجامعي",
      universityIdPh: "مثال: 20231234",
      inviteCode: "رمز دعوة الأستاذ",
      inviteCodePh: "مثال: PROF-2026",
      password: "كلمة المرور",
      passwordPh: "10 أحرف على الأقل وتشمل حروفاً وأرقاماً",
      confirm: "تأكيد كلمة المرور",
      confirmPh: "أعد إدخال كلمة المرور",
      showPw: "إظهار كلمة المرور",
      hidePw: "إخفاء كلمة المرور",
      toggleTheme: "تبديل المظهر",
      terms: "أوافق على شروط الخدمة وسياسة الخصوصية",
      submit: "إنشاء الحساب",
      haveAccount: "لديك حساب بالفعل؟",
      login: "تسجيل الدخول",
      msgNameReq: "يرجى إدخال الاسم الكامل.",
      msgEmailReq: "يرجى إدخال البريد الإلكتروني.",
      msgEmailBad: "يرجى إدخال بريد إلكتروني صحيح.",
      msgIdReq: "يرجى إدخال الرقم الجامعي.",
      msgPwReq: "يرجى إدخال كلمة المرور.",
      msgPwWeak:
        "يجب أن تتكون كلمة المرور من 10 أحرف على الأقل وتحتوي على حروف وأرقام.",
      msgConfirmReq: "يرجى تأكيد كلمة المرور.",
      msgConfirmBad: "كلمتا المرور غير متطابقتين.",
      msgTermsReq: "يجب الموافقة على الشروط للمتابعة.",
      msgExists: "يوجد حساب مسجّل بهذا البريد الإلكتروني.",
      msgGeneric: "تعذّر إنشاء الحساب. حاول مرة أخرى.",
      msgNetwork: "تعذّر الاتصال بالخادم. حاول مرة أخرى.",
      msgSuccess: "تم إنشاء الحساب بنجاح.",
      msgVerify: "تفقّد بريدك الإلكتروني لتوثيق الحساب.",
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

  function syncAriaLabels() {
    var togglePw = $("togglePw");
    var pw = $("password");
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

    var placeholders = document.querySelectorAll("[data-i18n-placeholder]");
    for (var j = 0; j < placeholders.length; j++) {
      var phKey = placeholders[j].getAttribute("data-i18n-placeholder");
      if (I18N[currentLang][phKey] !== undefined)
        placeholders[j].setAttribute("placeholder", I18N[currentLang][phKey]);
    }

    var langTxt = $("langTxt");
    if (langTxt)
      langTxt.textContent =
        currentLang === "ar" ? "English / LTR" : "العربية / RTL";

    document.title =
      currentLang === "ar"
        ? "Smart QA — إنشاء حساب"
        : "Smart QA — Create account";

    syncAriaLabels();
    revalidateVisible();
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

  function getRole() {
    var checked = document.querySelector('input[name="role"]:checked');
    return checked ? checked.value : "student";
  }

  function setRole(role) {
    var radio = document.querySelector(
      'input[name="role"][value="' + role + '"]',
    );
    if (radio) radio.checked = true;
  }

  function initRoleFromUrl() {
    try {
      var role = new URLSearchParams(window.location.search).get("role");
      if (role === "professor" || role === "student") setRole(role);
    } catch (e) {}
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

  function val(id) {
    var el = $(id);
    return el ? el.value : "";
  }

  function initPasswordToggle() {
    var btn = $("togglePw");
    var input = $("password");
    var confirm = $("confirm");
    var ic = $("togglePwIc");
    if (!btn || !input) return;
    btn.addEventListener("click", function () {
      var show = input.type === "password";
      input.type = show ? "text" : "password";
      if (confirm) confirm.type = show ? "text" : "password";
      if (ic) ic.textContent = show ? "visibility_off" : "visibility";
      btn.setAttribute("aria-label", show ? t("hidePw") : t("showPw"));
    });
  }

  var strongEnough = function (pw) {
    return (
      pw.length >= CONFIG.minPassword && /[A-Za-z]/.test(pw) && /\d/.test(pw)
    );
  };

  function passwordScore(pw) {
    var score = 0;
    if (strongEnough(pw)) score++;
    if (pw.length >= 12) score++;
    if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
    if (/\d/.test(pw)) score++;
    if (/[^A-Za-z0-9]/.test(pw)) score++;
    return Math.min(score, 4);
  }

  function updateStrength() {
    var bar = $("pwStrength");
    if (!bar) return;
    var pw = val("password");
    var score = pw ? Math.max(1, passwordScore(pw)) : 0;
    var widths = [0, 25, 50, 75, 100];
    var color =
      score <= 1 ? "bg-err" : score <= 2 ? "bg-amber-400" : "bg-emerald-500";

    bar.classList.remove("bg-err", "bg-amber-400", "bg-emerald-500");
    bar.classList.add(color);
    bar.style.width = widths[score] + "%";
  }

  var RULES = {
    name: function () {
      return val("name").trim() ? "" : t("msgNameReq");
    },
    email: function () {
      var v = val("email").trim();
      if (!v) return t("msgEmailReq");
      return EMAIL_RE.test(v) ? "" : t("msgEmailBad");
    },
    universityId: function () {
      if (getRole() !== "student") return "";
      return val("universityId").trim() ? "" : t("msgIdReq");
    },
    password: function () {
      var v = val("password");
      if (!v) return t("msgPwReq");
      return strongEnough(v) ? "" : t("msgPwWeak");
    },
    confirm: function () {
      var v = val("confirm");
      if (!v) return t("msgConfirmReq");
      return v === val("password") ? "" : t("msgConfirmBad");
    },
    terms: function () {
      var el = $("terms");
      return el && el.checked ? "" : t("msgTermsReq");
    },
  };

  var ERR_IDS = {
    name: "nameErr",
    email: "emailErr",
    universityId: "universityIdErr",
    password: "passwordErr",
    confirm: "confirmErr",
    terms: "termsErr",
  };

  function validateField(key) {
    var msg = RULES[key]();
    setFieldError(ERR_IDS[key], msg);
    return !msg;
  }

  function validateAll() {
    var ok = true;
    var firstBad = null;
    Object.keys(RULES).forEach(function (key) {
      if (!validateField(key)) {
        ok = false;
        if (!firstBad) firstBad = key;
      }
    });
    if (firstBad) {
      var el = $(firstBad);
      if (el && el.focus) el.focus();
    }
    return ok;
  }

  function revalidateVisible() {
    Object.keys(ERR_IDS).forEach(function (key) {
      var errEl = $(ERR_IDS[key]);
      if (errEl && !errEl.classList.contains("hidden")) validateField(key);
    });
  }

  function saveSession(data) {
    remove(CONFIG.tokenKey, sessionStorage);
    remove(CONFIG.userKey, sessionStorage);
    if (data && data.token) write(CONFIG.tokenKey, data.token);
    if (data && data.user) write(CONFIG.userKey, JSON.stringify(data.user));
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
    window.location.href = CONFIG.redirect[role] || CONFIG.redirect.student;
  }

  function syncInvite() {
    var f = $("inviteField");
    var idf = $("idField");
    if (f) f.classList.toggle("hidden", getRole() !== "professor");
    if (idf) idf.classList.toggle("hidden", getRole() === "professor");
  }

  function initForm() {
    var form = $("registerForm");
    if (!form) return;

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      setFormError("");

      if (!validateAll()) return;

      var role = getRole();
      var payload = {
        name: val("name").trim(),
        email: val("email").trim(),
        password: val("password"),
        role: role,
        department: val("department").trim(),
        universityId: val("universityId").trim(),
        inviteCode: val("inviteCode").trim(),
      };

      setLoading(true);

      fetch(CONFIG.endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(payload),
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
            if (r.status === 409) setFormError(serverMsg || t("msgExists"));
            else if (r.status === 400 || r.status === 422)
              setFormError(serverMsg || t("msgGeneric"));
            else setFormError(serverMsg || t("msgNetwork"));
            setLoading(false);
            return;
          }

          var needsVerify = !(
            r.data &&
            r.data.user &&
            r.data.user.emailVerified
          );
          notify(t("msgSuccess") + (needsVerify ? " " + t("msgVerify") : ""));

          if (r.data && r.data.user) {
            saveSession(r.data);
            var user = r.data.user || {};
            setTimeout(function () {
              goToDashboard(user.role || role);
            }, 2200);
          } else {
            setTimeout(function () {
              window.location.href = CONFIG.redirect.login;
            }, 900);
          }
        })
        .catch(function () {
          setFormError(t("msgNetwork"));
          setLoading(false);
        });
    });

    Object.keys(ERR_IDS).forEach(function (key) {
      var input = $(key);
      if (!input) return;
      var evt = key === "terms" ? "change" : "input";
      input.addEventListener(evt, function () {
        setFieldError(ERR_IDS[key], "");
        setFormError("");
        if (key === "password") {
          updateStrength();
          if (val("confirm")) validateField("confirm");
        }
      });
    });

    ["name", "email", "password", "confirm"].forEach(function (key) {
      var input = $(key);
      if (input)
        input.addEventListener("blur", function () {
          if (input.value) validateField(key);
        });
    });

    var radios = document.querySelectorAll('input[name="role"]');
    for (var i = 0; i < radios.length; i++) {
      radios[i].addEventListener("change", function () {
        setFieldError("universityIdErr", "");
        syncInvite();
      });
    }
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

  document.addEventListener("DOMContentLoaded", function () {
    initTheme();
    initRoleFromUrl();
    initLang();
    initPasswordToggle();
    initForm();
    syncInvite();
    updateStrength();
    redirectIfSessionValid();
  });
})();
