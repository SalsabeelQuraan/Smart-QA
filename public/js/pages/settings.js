/* Smart QA - public/js/pages/settings.js
   Settings page (settings.html): profile, change password, preferences (language / theme / leaderboard),
   notification toggles, account info, logout and delete account.

   Matches settings.html (IDs: meta, resetAll, saveAll, avatar, profileName, roleBadge,
   profileForm, name, nameErr, email, emailErr, department, universityId, profilePasswordWrap,
   profilePassword, saveProfile, pwError, pwErrorText, passwordForm, currentPassword,
   newPassword, confirmPassword, savePassword, prefLang, prefTheme, prefLeaderboard,
   leaderboardWrap, notifEmail, notifDeadlines, notifAlerts, notifWeekly, emailVerifyBadge,
   resendVerifyBtn, accRole, accSince, accLast, logoutBtn, deleteBtn, deleteModal,
   deleteClose, deletePassword, deleteCancel, deleteConfirm).

   If the server is unreachable the page works on the locally saved user (qa-user).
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
    me: "/api/auth/me",
    profile: "/api/auth/profile",
    password: "/api/auth/password",
    preferences: "/api/auth/preferences",
    account: "/api/auth/account",
    logout: "/api/auth/logout",
    resendVerification: "/api/auth/resend-verification",
    userKey: "qa-user",
    themeKey: "qa-theme",
    langKey: "qa-lang",
    notifKey: "qa-notifications",
    loginPage: "login.html",
    toastDurationMs: 2800,
    deleteRedirectMs: 800,
  };

  var NOTIF_IDS = {
    notifEmail: "email",
    notifDeadlines: "deadlines",
    notifAlerts: "alerts",
    notifWeekly: "weekly",
  };

  var NOTIF_DEFAULTS = {
    email: true,
    deadlines: true,
    alerts: false,
    weekly: false,
  };

  var i18n = null;

  var state = {
    user: {},
    saved: {
      language: "en",
      theme: "light",
      leaderboard: false,
      notifications: Object.assign({}, NOTIF_DEFAULTS),
    },
    lang: "en",
  };

  function $(id) {
    return document.getElementById(id);
  }

  function t(key, params) {
    if (!i18n || typeof i18n.t !== "function") return key;
    return i18n.t(key, params);
  }

  function weakPasswordMessage() {
    return t("settings.msgNewWeak", {
      min: PASSWORD_POLICY.minLength,
      maxBytes: PASSWORD_POLICY.maxBytes || 72,
    });
  }

  var read = window.qaStore.read;
  var write = window.qaStore.write;
  var remove = window.qaStore.remove;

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
    }, CONFIG.toastDurationMs);
  }

  function val(id) {
    var el = $(id);
    return el ? el.value : "";
  }

  function isNetworkError(err) {
    return !err || err.status == null || err.status === 0;
  }

  function authErrorMessage(err) {
    if (
      err &&
      (err.status === 401 || err.status === 400 || err.status === 403)
    ) {
      return err.message && err.message.indexOf("HTTP") !== 0
        ? err.message
        : t("settings.msgPwWrong");
    }
    if (isNetworkError(err)) return t("common.networkError");
    return (err && err.message) || t("settings.msgFail");
  }

  function storedUser() {
    var raw = read(CONFIG.userKey) || read(CONFIG.userKey, sessionStorage);
    if (!raw) return {};
    try {
      return JSON.parse(raw) || {};
    } catch (e) {
      return {};
    }
  }

  function saveUserLocally(user) {
    var area =
      read(CONFIG.userKey) != null
        ? localStorage
        : read(CONFIG.userKey, sessionStorage) != null
          ? sessionStorage
          : localStorage;
    write(CONFIG.userKey, JSON.stringify(user), area);
  }

  function clearSession() {
    [localStorage, sessionStorage].forEach(function (area) {
      remove(CONFIG.userKey, area);
    });
  }

  function currentTheme() {
    var sel = $("prefTheme");
    if (sel && (sel.value === "dark" || sel.value === "light")) {
      return sel.value;
    }
    return document.documentElement.classList.contains("dark")
      ? "dark"
      : "light";
  }

  function applyTheme(theme) {
    var dark = theme === "dark";
    document.documentElement.classList.toggle("dark", dark);
    var ic = $("themeIc");
    if (ic) ic.textContent = dark ? "light_mode" : "dark_mode";
    var sel = $("prefTheme");
    if (sel) sel.value = dark ? "dark" : "light";
  }

  function resolveLocaleKey(rawKey) {
    if (!rawKey) return "";
    return rawKey.indexOf(".") === -1 ? "settings." + rawKey : rawKey;
  }

  async function applyLang(lang) {
    state.lang = lang === "ar" ? "ar" : "en";
    if (i18n && typeof i18n.setLang === "function") {
      await i18n.setLang(state.lang);
    }

    document.documentElement.lang = state.lang;
    document.documentElement.dir = state.lang === "ar" ? "rtl" : "ltr";

    var nodes = document.querySelectorAll("[data-i18n]");
    for (var i = 0; i < nodes.length; i++) {
      var key = resolveLocaleKey(nodes[i].getAttribute("data-i18n"));
      var translated = t(key);
      if (translated !== key) {
        nodes[i].textContent = translated;
      }
    }
    document.title = t("settings.pageTitle");

    var sel = $("prefLang");
    if (sel) sel.value = state.lang;

    renderProfile();
    renderAccount();
  }

  function broadcast() {
    try {
      window.dispatchEvent(
        new CustomEvent("qa:prefs", {
          detail: {
            lang: state.lang,
            theme: currentTheme(),
            leaderboard: collectLeaderboard(),
          },
        }),
      );
    } catch (e) {}
  }

  function collectLeaderboard() {
    var el = $("prefLeaderboard");
    return el ? !!el.checked : state.saved.leaderboard === true;
  }

  function readNotifications() {
    var out = {};
    var raw = read(CONFIG.notifKey);
    var parsed = {};
    if (raw) {
      try {
        parsed = JSON.parse(raw) || {};
      } catch (e) {}
    }
    Object.keys(NOTIF_DEFAULTS).forEach(function (k) {
      out[k] = parsed[k] != null ? !!parsed[k] : NOTIF_DEFAULTS[k];
    });
    return out;
  }

  function collectNotifications() {
    var out = {};
    Object.keys(NOTIF_IDS).forEach(function (id) {
      var key = NOTIF_IDS[id];
      var el = $(id);
      out[key] = el ? !!el.checked : NOTIF_DEFAULTS[key];
    });
    return out;
  }

  function setNotifications(map) {
    Object.keys(NOTIF_IDS).forEach(function (id) {
      var key = NOTIF_IDS[id];
      var el = $(id);
      if (!el) return;
      el.checked = map[key] != null ? !!map[key] : NOTIF_DEFAULTS[key];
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

  function setPwError(msg) {
    var box = $("pwError");
    var text = $("pwErrorText");
    if (!box || !text) return;
    if (msg) {
      text.textContent = msg;
      box.classList.remove("hidden");
    } else {
      text.textContent = "";
      box.classList.add("hidden");
    }
  }

  function resetProfilePassword() {
    var pw = $("profilePassword");
    if (pw) pw.value = "";
    var wrap = $("profilePasswordWrap");
    if (wrap) wrap.classList.add("hidden");
  }

  function setBusy(id, busy) {
    var el = $(id);
    if (el) el.disabled = busy;
  }

  function roleLabel(role) {
    if (role === "professor") return t("settings.roleProfessor");
    if (role === "student") return t("settings.roleStudent");
    return role || t("settings.member2");
  }

  function formatDate(d, withTime) {
    if (!d) return t("settings.never");
    var date = new Date(d);
    if (isNaN(date.getTime())) return t("settings.never");
    var opts = { day: "2-digit", month: "short", year: "numeric" };
    if (withTime) {
      opts.hour = "2-digit";
      opts.minute = "2-digit";
    }
    return date.toLocaleString(state.lang === "ar" ? "ar" : "en-GB", opts);
  }

  function isEmailVerified(u) {
    if (!u) return false;
    return !!(u.emailVerified || u.email_verified_at);
  }

  function renderVerification() {
    var badge = $("emailVerifyBadge");
    var btn = $("resendVerifyBtn");
    var verified = isEmailVerified(state.user);

    if (badge) {
      badge.textContent = verified
        ? t("settings.verified")
        : t("settings.notVerified");
      badge.className = verified
        ? "inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-sec/15 text-sec"
        : "inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-errc text-err";
    }

    if (btn) {
      btn.textContent = t("settings.resend");
      btn.classList.toggle("hidden", verified);
    }
  }

  function resendVerification() {
    setBusy("resendVerifyBtn", true);
    window.api
      .request(CONFIG.resendVerification, {
        method: "POST",
        auth: false,
      })
      .then(function (data) {
        if (data && data.alreadyVerified) {
          state.user = Object.assign({}, state.user, { emailVerified: true });
          saveUserLocally(state.user);
          renderVerification();
          notify(t("settings.msgAlreadyVerified"));
        } else {
          notify(t("settings.msgVerificationSent"));
        }
      })
      .catch(function (err) {
        if (isNetworkError(err)) notify(t("common.networkError"));
        else notify((err && err.message) || t("settings.msgFail"));
      })
      .finally(function () {
        setBusy("resendVerifyBtn", false);
      });
  }

  function renderProfile() {
    var u = state.user || {};
    var av = $("avatar");
    if (av) {
      av.textContent =
        (u.name || u.email || "?").trim().charAt(0).toUpperCase() || "?";
    }
    var pn = $("profileName");
    if (pn) pn.textContent = u.name || u.email || "";
    var rb = $("roleBadge");
    if (rb) rb.textContent = roleLabel(u.role);

    var lbWrap = $("leaderboardWrap");
    if (lbWrap) {
      lbWrap.classList.toggle("hidden", u.role === "professor");
    }

    var meta = $("meta");
    if (meta && u.email) meta.textContent = u.email;
  }

  function renderAccount() {
    var u = state.user || {};
    var r = $("accRole");
    if (r) r.textContent = roleLabel(u.role);
    var s = $("accSince");
    if (s) s.textContent = formatDate(u.createdAt || u.memberSince, false);
    var l = $("accLast");
    if (l) l.textContent = formatDate(u.lastLogin, true);
    renderVerification();
  }

  function fillForm() {
    var u = state.user || {};
    var map = {
      name: u.name,
      email: u.email,
      department: u.department,
      universityId: u.universityId,
    };
    Object.keys(map).forEach(function (id) {
      var el = $(id);
      if (el) el.value = map[id] || "";
    });
    resetProfilePassword();
    var lang = $("prefLang");
    if (lang) lang.value = state.saved.language;
    var theme = $("prefTheme");
    if (theme) theme.value = state.saved.theme;
    var lb = $("prefLeaderboard");
    if (lb) lb.checked = state.saved.leaderboard === true;
    setNotifications(state.saved.notifications);
  }

  function renderAll() {
    fillForm();
    renderProfile();
    renderAccount();
  }

  async function load() {
    state.user = storedUser();
    var userPrefs = (state.user && state.user.preferences) || {};

    var storedLang = read(CONFIG.langKey);
    var lang =
      storedLang === "ar" || storedLang === "en"
        ? storedLang
        : userPrefs.language === "ar"
          ? "ar"
          : "en";

    i18n = await window.qaI18n.init(lang);

    var storedTheme = read(CONFIG.themeKey);
    var theme =
      storedTheme === "dark" || storedTheme === "light"
        ? storedTheme
        : userPrefs.theme === "dark"
          ? "dark"
          : "light";

    var lb = userPrefs.leaderboard === true;

    state.saved = {
      language: lang,
      theme: theme,
      leaderboard: lb,
      notifications: readNotifications(),
    };
    await applyLang(lang);
    applyTheme(theme);
    renderAll();

    return window.api
      .request(CONFIG.me)
      .then(function (d) {
        var u = (d && d.user) || d || {};
        if (u && (u.email || u.name)) {
          state.user = Object.assign({}, state.user, u);
          saveUserLocally(state.user);
        }
        var p = (u && u.preferences) || {};
        var localLang = read(CONFIG.langKey);
        var localTheme = read(CONFIG.themeKey);

        if (localLang === "ar" || localLang === "en") {
          state.saved.language = localLang;
        } else if (p.language === "ar" || p.language === "en") {
          state.saved.language = p.language;
          write(CONFIG.langKey, p.language);
        }

        if (localTheme === "dark" || localTheme === "light") {
          state.saved.theme = localTheme;
        } else if (p.theme) {
          var tVal = p.theme === "dark" ? "dark" : "light";
          state.saved.theme = tVal;
          write(CONFIG.themeKey, tVal);
        }

        state.saved.leaderboard = p.leaderboard === true;

        if (p.notifications) {
          Object.keys(NOTIF_DEFAULTS).forEach(function (k) {
            if (p.notifications[k] != null) {
              state.saved.notifications[k] = !!p.notifications[k];
            }
          });
        }
        return applyLang(state.saved.language).then(function () {
          applyTheme(state.saved.theme);
          renderAll();
        });
      })
      .catch(function (err) {
        if (err && err.message === "unauthorized") throw err;
      });
  }

  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  function validateProfile() {
    var ok = true;
    setFieldError("nameErr", "");
    setFieldError("emailErr", "");
    if (!val("name").trim()) {
      setFieldError("nameErr", t("settings.msgNameReq"));
      ok = false;
    }
    var email = val("email").trim();
    if (!email) {
      setFieldError("emailErr", t("settings.msgEmailReq"));
      ok = false;
    } else if (!EMAIL_RE.test(email)) {
      setFieldError("emailErr", t("settings.msgEmailBad"));
      ok = false;
    }
    return ok;
  }

  function profilePayload() {
    return {
      name: val("name").trim(),
      email: val("email").trim(),
      department: val("department").trim(),
      universityId: val("universityId").trim(),
      currentPassword: val("profilePassword"),
    };
  }

  function profileDirty() {
    var p = profilePayload();
    var u = state.user || {};
    return (
      p.name !== (u.name || "") ||
      p.email !== (u.email || "") ||
      p.department !== (u.department || "") ||
      p.universityId !== (u.universityId || "")
    );
  }

  function saveProfile(silent) {
    if (!validateProfile()) {
      return Promise.reject({ code: "invalid", message: "invalid" });
    }
    var payload = profilePayload();
    var savedFields = {
      name: payload.name,
      email: payload.email,
      department: payload.department,
      universityId: payload.universityId,
    };
    setBusy("saveProfile", true);

    return window.api
      .request(CONFIG.profile, {
        method: "PUT",
        body: JSON.stringify(payload),
      })
      .then(function (d) {
        state.user = Object.assign(
          {},
          state.user,
          savedFields,
          (d && d.user) || {},
        );
        saveUserLocally(state.user);
        resetProfilePassword();
        if (!silent) notify(t("settings.msgProfileSaved"));
        renderProfile();
        renderAccount();
      })
      .catch(function (err) {
        if (err && err.message === "unauthorized") throw err;
        if (isNetworkError(err)) {
          state.user = Object.assign({}, state.user, savedFields);
          saveUserLocally(state.user);
          resetProfilePassword();
          if (!silent) notify(t("settings.msgProfileLocal"));
          renderProfile();
          renderAccount();
          return;
        }
        if (err && err.status === 409) {
          setFieldError("emailErr", err.message);
        } else {
          notify((err && err.message) || t("settings.msgFail"));
        }
        throw err;
      })
      .finally(function () {
        setBusy("saveProfile", false);
      });
  }

  function changePassword() {
    setPwError("");
    var current = val("currentPassword");
    var next = val("newPassword");
    var confirm = val("confirmPassword");

    if (!current) return setPwError(t("settings.msgCurrentReq"));
    if (!strongEnough(next)) return setPwError(weakPasswordMessage());
    if (next === current) return setPwError(t("settings.msgNewSame"));
    if (next !== confirm) return setPwError(t("settings.msgConfirmBad"));

    setBusy("savePassword", true);
    window.api
      .request(CONFIG.password, {
        method: "PUT",
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
        auth: false,
      })
      .then(function () {
        var form = $("passwordForm");
        if (form) form.reset();
        notify(t("settings.msgPwSaved"));
      })
      .catch(function (err) {
        setPwError(authErrorMessage(err));
      })
      .finally(function () {
        setBusy("savePassword", false);
      });
  }

  function collectPrefs() {
    return {
      language: val("prefLang") === "ar" ? "ar" : "en",
      theme: val("prefTheme") === "dark" ? "dark" : "light",
      leaderboard: collectLeaderboard(),
      notifications: collectNotifications(),
    };
  }

  function persistPrefs(prefs) {
    write(CONFIG.langKey, prefs.language);
    write(CONFIG.themeKey, prefs.theme);
    write(CONFIG.notifKey, JSON.stringify(prefs.notifications));
    state.saved = prefs;
    state.user = Object.assign({}, state.user, {
      preferences: Object.assign(
        {},
        (state.user && state.user.preferences) || {},
        prefs,
      ),
    });
    saveUserLocally(state.user);
    return applyLang(prefs.language).then(function () {
      applyTheme(prefs.theme);
      broadcast();

      return window.api
        .request(CONFIG.preferences, {
          method: "PUT",
          body: JSON.stringify(prefs),
          auth: false,
        })
        .catch(function () {});
    });
  }

  function saveAll() {
    setBusy("saveAll", true);

    var profileStep = profileDirty() ? saveProfile(true) : Promise.resolve();

    profileStep
      .then(function () {
        return persistPrefs(collectPrefs());
      })
      .then(function () {
        notify(t("settings.msgPrefsSaved"));
      })
      .catch(function (err) {
        if (err && (err.code === "invalid" || err.message === "invalid")) {
          return;
        }
        if (err && err.message === "unauthorized") {
          return;
        }
      })
      .finally(function () {
        setBusy("saveAll", false);
      });
  }

  function resetAll() {
    setFieldError("nameErr", "");
    setFieldError("emailErr", "");
    setPwError("");
    resetProfilePassword();
    var pf = $("passwordForm");
    if (pf) pf.reset();

    write(CONFIG.langKey, state.saved.language);
    write(CONFIG.themeKey, state.saved.theme);
    applyLang(state.saved.language).then(function () {
      applyTheme(state.saved.theme);
      renderAll();
      notify(t("settings.msgReset"));
    });
  }

  function logout() {
    var done = function () {
      clearSession();
      window.location.href = CONFIG.loginPage;
    };
    window.api
      .request(CONFIG.logout, { method: "POST", auth: false })
      .then(done, done);
  }

  function openDelete() {
    var modal = $("deleteModal");
    if (!modal) return;
    setBusy("deleteConfirm", false);
    modal.classList.remove("hidden");
    var pw = $("deletePassword");
    if (pw) {
      pw.value = "";
      pw.focus();
    }
  }

  function closeDelete() {
    var modal = $("deleteModal");
    if (modal) modal.classList.add("hidden");
    setBusy("deleteConfirm", false);
    var pw = $("deletePassword");
    if (pw) pw.value = "";
  }

  function confirmDelete() {
    var pw = val("deletePassword");
    if (!pw) {
      notify(t("settings.msgDeletePw"));
      var el = $("deletePassword");
      if (el) el.focus();
      return;
    }

    setBusy("deleteConfirm", true);
    window.api
      .request(CONFIG.account, {
        method: "DELETE",
        body: JSON.stringify({ password: pw }),
        auth: false,
      })
      .then(function () {
        notify(t("settings.msgDeleted"));
        clearSession();
        setTimeout(function () {
          window.location.href = CONFIG.loginPage;
        }, CONFIG.deleteRedirectMs);
      })
      .catch(function (err) {
        notify(authErrorMessage(err));
        setBusy("deleteConfirm", false);
      });
  }

  function on(id, evt, fn) {
    var el = $(id);
    if (el) el.addEventListener(evt, fn);
  }

  function init() {
    on("profileForm", "submit", function (e) {
      e.preventDefault();
      saveProfile(false).catch(function () {});
    });
    on("passwordForm", "submit", function (e) {
      e.preventDefault();
      changePassword();
    });

    on("name", "input", function () {
      setFieldError("nameErr", "");
    });

    on("email", "input", function () {
      setFieldError("emailErr", "");
      var same =
        val("email").trim().toLowerCase() ===
        String((state.user && state.user.email) || "").toLowerCase();
      var w = $("profilePasswordWrap");
      if (w) w.classList.toggle("hidden", same);
    });

    ["currentPassword", "newPassword", "confirmPassword"].forEach(
      function (id) {
        on(id, "input", function () {
          setPwError("");
        });
      },
    );

    on("prefLang", "change", function () {
      var nextLang = val("prefLang") === "ar" ? "ar" : "en";
      write(CONFIG.langKey, nextLang);
      applyLang(nextLang);
    });
    on("prefTheme", "change", function () {
      var nextTheme = val("prefTheme") === "dark" ? "dark" : "light";
      write(CONFIG.themeKey, nextTheme);
      applyTheme(nextTheme);
    });

    window.addEventListener("storage", function (e) {
      if (!e) return;
      if (
        e.key === CONFIG.langKey &&
        (e.newValue === "ar" || e.newValue === "en")
      ) {
        state.saved.language = e.newValue;
        applyLang(e.newValue);
      }
      if (
        e.key === CONFIG.themeKey &&
        (e.newValue === "dark" || e.newValue === "light")
      ) {
        state.saved.theme = e.newValue;
        applyTheme(e.newValue);
      }
    });

    on("saveAll", "click", saveAll);
    on("resetAll", "click", resetAll);
    on("resendVerifyBtn", "click", resendVerification);
    on("logoutBtn", "click", logout);

    on("deleteBtn", "click", openDelete);
    on("deleteClose", "click", closeDelete);
    on("deleteCancel", "click", closeDelete);
    on("deleteConfirm", "click", confirmDelete);
    on("deletePassword", "keydown", function (e) {
      if (e.key === "Enter") confirmDelete();
    });

    var modal = $("deleteModal");
    if (modal) {
      modal.addEventListener("click", function (e) {
        if (e.target === modal) closeDelete();
      });
    }
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && modal && !modal.classList.contains("hidden")) {
        closeDelete();
      }
    });

    load().catch(function () {});
  }

  document.addEventListener("DOMContentLoaded", init);
})();
