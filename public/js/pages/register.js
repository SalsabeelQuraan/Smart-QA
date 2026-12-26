/* Smart QA - public/js/pages/register.js
   Registration page (register.html): theme, language (EN/AR + RTL via JSON locales),
   role selector (supports ?role=professor|student), password toggle + strength meter,
   validation, POST to the API, session save and redirect.

   Matches register.html (IDs: lang, langTxt, theme, themeIc, formError, formErrorText,
   registerForm, name, nameErr, email, emailErr, department, departmentErr, idField,
   universityId, universityIdErr, inviteField, inviteCode, password, passwordErr,
   togglePw, togglePwIc, pwStrength, confirm, confirmErr, terms, termsErr,
   submitBtn, submitSpin, submitTxt).

   Authentication uses HttpOnly cookies; only non-sensitive user metadata (qa-user)
   is cached on the client for UI/redirect convenience.
*/
(function () {
  "use strict";

  var sharedPolicy = window.qaPasswordPolicy || {};
  var PASSWORD_POLICY = sharedPolicy.policy || {
    minLength: 10,
    maxBytes: 72,
    hasLetter: /[A-Za-z]/,
    hasDigit: /\d/,
  };

  function strongEnough(pw) {
    if (typeof sharedPolicy.strongEnough === "function") {
      return sharedPolicy.strongEnough(pw);
    }
    if (typeof pw !== "string") return false;
    return (
      pw.length >= PASSWORD_POLICY.minLength &&
      PASSWORD_POLICY.hasLetter.test(pw) &&
      PASSWORD_POLICY.hasDigit.test(pw)
    );
  }

  var CONFIG = {
    endpoint: "/api/auth/register",
    meEndpoint: "/api/auth/me",
    inviteEndpoint: "/api/auth/request-invite",
    userKey: "qa-user",
    themeKey: "qa-theme",
    langKey: "qa-lang",
    redirect: {
      professor: "professor/dashboard.html",
      student: "student/dashboard.html",
      login: "login.html",
    },
  };

  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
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
  var remove = window.qaStore.remove;

  function val(id) {
    var el = $(id);
    return el ? el.value : "";
  }

  function notify(msg) {
    if (typeof window.toast === "function") return window.toast(msg);
    if (typeof window.showToast === "function") return window.showToast(msg);
    var el = $("toast");
    if (!el) return;
    el.setAttribute("aria-live", "polite");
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

  function initInviteRequest() {
    var btn = $("sendInviteBtn");
    if (!btn) return;
    btn.addEventListener("click", function () {
      var email = val("email").trim();
      if (!EMAIL_RE.test(email)) {
        setFieldError("emailErr", t("register.msgEmailBad"));
        return;
      }
      setFieldError("emailErr", "");
      btn.disabled = true;
      fetch(CONFIG.inviteEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ email: email }),
      })
        .then(function (res) {
          return res
            .json()
            .catch(function () {
              return {};
            })
            .then(function (data) {
              if (!res.ok) {
                var errMsg =
                  (data && (data.message || data.error)) ||
                  t("common.networkError");
                throw new Error(errMsg);
              }
              notify(t("register.msgInviteSent"));
            });
        })
        .catch(function (err) {
          notify((err && err.message) || t("common.networkError"));
        })
        .finally(function () {
          btn.disabled = false;
        });
    });
  }

  function syncAriaLabels() {
    var togglePw = $("togglePw");
    var pw = $("password");
    if (togglePw && pw) {
      togglePw.setAttribute(
        "aria-label",
        pw.type === "password" ? t("register.showPw") : t("register.hidePw"),
      );
    }
    var themeBtn = $("theme");
    if (themeBtn) {
      themeBtn.setAttribute("aria-label", t("common.toggleTheme"));
    }
  }

  function resolveLocaleKey(rawKey) {
    if (!rawKey) return "";
    return rawKey.indexOf(".") === -1 ? "register." + rawKey : rawKey;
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

    var placeholders = document.querySelectorAll("[data-i18n-placeholder]");
    for (var j = 0; j < placeholders.length; j++) {
      var phKey = resolveLocaleKey(
        placeholders[j].getAttribute("data-i18n-placeholder"),
      );
      var needsPolicy =
        phKey === "register.passwordPh" || phKey === "register.msgPwWeak";
      var phText = t(phKey, needsPolicy ? policyParams() : undefined);
      if (phText !== phKey) {
        placeholders[j].setAttribute("placeholder", phText);
      }
    }

    var langTxt = $("langTxt");
    if (langTxt) {
      langTxt.textContent =
        currentLang === "ar"
          ? t("common.toEnglishLtr")
          : t("common.toArabicRtl");
    }

    document.title = t("register.pageTitle");

    syncAriaLabels();
    revalidateVisible();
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

  function getRole() {
    var checked = document.querySelector('input[name="role"]:checked');
    return checked && checked.value === "professor" ? "professor" : "student";
  }

  function setRole(role) {
    if (role !== "professor" && role !== "student") return;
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

  function setLoading(loading) {
    var btn = $("submitBtn");
    var spin = $("submitSpin");
    if (btn) btn.disabled = loading;
    if (spin) spin.classList.toggle("hidden", !loading);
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
      btn.setAttribute(
        "aria-label",
        show ? t("register.hidePw") : t("register.showPw"),
      );
    });
  }

  function passwordScore(pw) {
    var score = 0;
    if (strongEnough(pw)) score++;
    if (pw.length >= PASSWORD_POLICY.minLength + 2) score++;
    if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
    if (PASSWORD_POLICY.hasDigit.test(pw)) score++;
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
      return val("name").trim() ? "" : t("register.msgNameReq");
    },
    email: function () {
      var v = val("email").trim();
      if (!v) return t("register.msgEmailReq");
      return EMAIL_RE.test(v) ? "" : t("register.msgEmailBad");
    },
    universityId: function () {
      if (getRole() !== "student") return "";
      return val("universityId").trim() ? "" : t("register.msgIdReq");
    },
    password: function () {
      var v = val("password");
      if (!v) return t("register.msgPwReq");
      return strongEnough(v) ? "" : t("register.msgPwWeak", policyParams());
    },
    confirm: function () {
      var v = val("confirm");
      if (!v) return t("register.msgConfirmReq");
      return v === val("password") ? "" : t("register.msgConfirmBad");
    },
    terms: function () {
      var el = $("terms");
      return el && el.checked ? "" : t("register.msgTermsReq");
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

  function saveUserCache(data) {
    remove(CONFIG.userKey, sessionStorage);
    if (data && data.user) write(CONFIG.userKey, JSON.stringify(data.user));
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

  function clearUserCache() {
    [localStorage, sessionStorage].forEach(function (area) {
      remove(CONFIG.userKey, area);
    });
  }

  function goToDashboard(role) {
    var target =
      role === "professor"
        ? CONFIG.redirect.professor
        : CONFIG.redirect.student;
    window.location.href = target;
  }

  function syncInvite() {
    var isProf = getRole() === "professor";
    var f = $("inviteField");
    var idf = $("idField");
    if (f) f.classList.toggle("hidden", !isProf);
    if (idf) idf.classList.toggle("hidden", isProf);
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
        universityId: role === "student" ? val("universityId").trim() : "",
        inviteCode: role === "professor" ? val("inviteCode").trim() : "",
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
            if (r.status === 409) {
              setFormError(serverMsg || t("register.msgExists"));
            } else if (r.status === 400 || r.status === 422) {
              setFormError(serverMsg || t("register.msgGeneric"));
            } else {
              setFormError(serverMsg || t("common.networkError"));
            }
            setLoading(false);
            return;
          }

          var resData = r.data || {};
          var user = resData.user || null;
          var needsVerify = !(user && user.emailVerified);
          notify(
            t("register.msgSuccess") +
              (needsVerify ? " " + t("register.msgVerify") : ""),
          );

          if (user) {
            saveUserCache(resData);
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
          setFormError(t("common.networkError"));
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
      if (input) {
        input.addEventListener("blur", function () {
          if (input.value) validateField(key);
        });
      }
    });

    var radios = document.querySelectorAll('input[name="role"]');
    for (var i = 0; i < radios.length; i++) {
      radios[i].addEventListener("change", function () {
        setFieldError("universityIdErr", "");
        setFormError("");
        syncInvite();
      });
    }
  }

  function redirectIfSessionValid() {
    var user = getCachedUser();
    if (!user || !user.role) return;

    fetch(CONFIG.meEndpoint, {
      headers: { Accept: "application/json" },
      credentials: "same-origin",
    })
      .then(function (res) {
        if (res.status === 401 || res.status === 403) {
          clearUserCache();
          return;
        }
        if (!res.ok) return;
        return res.json().then(function (d) {
          goToDashboard(((d && d.user) || user).role);
        });
      })
      .catch(function () {});
  }

  document.addEventListener("DOMContentLoaded", async function () {
    initTheme();
    initRoleFromUrl();
    await initLang();
    initPasswordToggle();
    initInviteRequest();
    initForm();
    syncInvite();
    updateStrength();
    redirectIfSessionValid();
  });
})();
