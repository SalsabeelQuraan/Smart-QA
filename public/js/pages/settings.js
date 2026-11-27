/* Smart QA - public/js/pages/settings.js
   Settings page (settings.html): profile, change password, preferences (language / theme / leaderboard),
   notification toggles, account info, logout and delete account.

   Matches settings.html (IDs: meta, resetAll, saveAll, avatar, profileName, roleBadge,
   profileForm, name, nameErr, email, emailErr, department, universityId, saveProfile,
   pwError, pwErrorText, passwordForm, currentPassword, newPassword, confirmPassword,
   savePassword, prefLang, prefTheme, prefLeaderboard, leaderboardWrap, notifEmail,
   notifDeadlines, notifAlerts, notifWeekly, emailVerifyBadge, resendVerifyBtn,
   accRole, accSince, accLast, logoutBtn, deleteBtn, deleteModal, deleteClose,
   deletePassword, deleteCancel, deleteConfirm).

   If the server is unreachable the page works on the locally saved user (qa-user).
*/
(function () {
  "use strict";

  var CONFIG = {
    me: "/api/auth/me",
    profile: "/api/auth/profile",
    password: "/api/auth/password",
    preferences: "/api/auth/preferences",
    account: "/api/auth/account",
    logout: "/api/auth/logout",
    resendVerification: "/api/auth/resend-verification",
    tokenKey: "qa-token",
    userKey: "qa-user",
    themeKey: "qa-theme",
    langKey: "qa-lang",
    notifKey: "qa-notifications",
    loginPage: "login.html",
    minPassword: 10,
  };

  var strongEnough = function (pw) {
    return (
      pw.length >= CONFIG.minPassword && /[A-Za-z]/.test(pw) && /\d/.test(pw)
    );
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

  var I18N = {
    en: {
      setTitle: "Settings",
      setSub: "Manage your profile, security and preferences.",
      reset: "Reset Changes",
      saveAll: "Save Changes",
      profile: "Profile",
      name: "Full name",
      email: "Email",
      department: "Department",
      universityId: "University ID",
      saveProfile: "Save Profile",
      security: "Change Password",
      currentPw: "Current password",
      newPw: "New password",
      confirmPw: "Confirm new password",
      updatePw: "Update Password",
      prefs: "Preferences",
      language: "Language",
      theme: "Theme",
      leaderboard: "Show me on the leaderboard",
      leaderboardSub:
        "Allow classmates in your courses to see your achievement points.",
      notifs: "Notifications",
      nEmail: "Email notifications",
      nEmailSub: "Receive important updates by email.",
      nDeadlines: "Deadline reminders",
      nDeadlinesSub: "Get reminded before assignments and exams.",
      nAlerts: "Early warning alerts",
      nAlertsSub: "Workload, grade and risk alerts.",
      nReports: "Weekly summary",
      nReportsSub: "A weekly digest of your activity.",
      soon: "(Coming soon)",
      account: "Account",
      emailStatus: "Email status",
      verified: "Verified",
      notVerified: "Not verified",
      resend: "Resend",
      role: "Role",
      member: "Member since",
      lastLogin: "Last login",
      session: "Session",
      sessionSub: "Sign out of Smart QA on this device.",
      logout: "Log out",
      danger: "Danger Zone",
      dangerSub:
        "Deleting your account permanently removes your data. This cannot be undone.",
      deleteAcc: "Delete Account",
      deleteTitle: "Delete account?",
      deleteMsg:
        "Enter your password to confirm. This action cannot be undone.",
      cancel: "Cancel",
      roleProfessor: "Professor",
      roleStudent: "Student",
      msgNameReq: "Please enter your full name.",
      msgEmailReq: "Please enter your email.",
      msgEmailBad: "Please enter a valid email address.",
      msgCurrentReq: "Please enter your current password.",
      msgNewWeak:
        "New password must be at least 10 characters and include both letters and numbers.",
      msgNewSame: "New password must be different from the current one.",
      msgConfirmBad: "Passwords do not match.",
      msgPwWrong: "Current password is incorrect.",
      msgDeletePw: "Please enter your password.",
      msgProfileSaved: "Profile saved.",
      msgProfileLocal: "Profile saved on this device (server not reachable).",
      msgPwSaved: "Password updated.",
      msgPrefsSaved: "Changes saved.",
      msgReset: "Changes reset.",
      msgVerificationSent: "Verification email sent.",
      msgAlreadyVerified: "Your email is already verified.",
      msgFail: "Something went wrong. Please try again.",
      msgNetwork: "Could not reach the server. Please try again.",
      msgDeleted: "Account deleted.",
      never: "Never",
      member2: "Member",
    },
    ar: {
      setTitle: "الإعدادات",
      setSub: "أدِر ملفك الشخصي والأمان والتفضيلات.",
      reset: "تراجع عن التغييرات",
      saveAll: "حفظ التغييرات",
      profile: "الملف الشخصي",
      name: "الاسم الكامل",
      email: "البريد الإلكتروني",
      department: "القسم",
      universityId: "الرقم الجامعي",
      saveProfile: "حفظ الملف الشخصي",
      security: "تغيير كلمة المرور",
      currentPw: "كلمة المرور الحالية",
      newPw: "كلمة المرور الجديدة",
      confirmPw: "تأكيد كلمة المرور الجديدة",
      updatePw: "تحديث كلمة المرور",
      prefs: "التفضيلات",
      language: "اللغة",
      theme: "المظهر",
      leaderboard: "إظهاري في لوحة الصدارة",
      leaderboardSub: "السماح لزملائك في المقررات برؤية نقاط إنجازاتك.",
      notifs: "الإشعارات",
      nEmail: "إشعارات البريد الإلكتروني",
      nEmailSub: "استلم التحديثات المهمة عبر البريد.",
      nDeadlines: "تذكير بالمواعيد",
      nDeadlinesSub: "تذكير قبل الواجبات والامتحانات.",
      nAlerts: "تنبيهات الإنذار المبكر",
      nAlertsSub: "تنبيهات العبء الدراسي والدرجات والمخاطر.",
      nReports: "الملخص الأسبوعي",
      nReportsSub: "ملخص أسبوعي لنشاطك.",
      soon: "(قريباً)",
      account: "الحساب",
      emailStatus: "حالة البريد",
      verified: "موثّق",
      notVerified: "غير موثّق",
      resend: "إعادة إرسال",
      role: "الدور",
      member: "عضو منذ",
      lastLogin: "آخر تسجيل دخول",
      session: "الجلسة",
      sessionSub: "سجّل الخروج من Smart QA على هذا الجهاز.",
      logout: "تسجيل الخروج",
      danger: "منطقة الخطر",
      dangerSub: "حذف حسابك يزيل بياناتك نهائياً ولا يمكن التراجع عنه.",
      deleteAcc: "حذف الحساب",
      deleteTitle: "حذف الحساب؟",
      deleteMsg: "أدخل كلمة المرور للتأكيد. لا يمكن التراجع عن هذا الإجراء.",
      cancel: "إلغاء",
      roleProfessor: "أستاذ",
      roleStudent: "طالب",
      msgNameReq: "يرجى إدخال الاسم الكامل.",
      msgEmailReq: "يرجى إدخال البريد الإلكتروني.",
      msgEmailBad: "يرجى إدخال بريد إلكتروني صحيح.",
      msgCurrentReq: "يرجى إدخال كلمة المرور الحالية.",
      msgNewWeak:
        "يجب أن تتكون كلمة المرور الجديدة من 10 أحرف على الأقل وتحتوي على حروف وأرقام.",
      msgNewSame: "يجب أن تختلف كلمة المرور الجديدة عن الحالية.",
      msgConfirmBad: "كلمتا المرور غير متطابقتين.",
      msgPwWrong: "كلمة المرور الحالية غير صحيحة.",
      msgDeletePw: "يرجى إدخال كلمة المرور.",
      msgProfileSaved: "تم حفظ الملف الشخصي.",
      msgProfileLocal: "تم حفظ الملف الشخصي على هذا الجهاز (الخادم غير متاح).",
      msgPwSaved: "تم تحديث كلمة المرور.",
      msgPrefsSaved: "تم حفظ التغييرات.",
      msgReset: "تم التراجع عن التغييرات.",
      msgVerificationSent: "تم إرسال رسالة التحقق إلى بريدك.",
      msgAlreadyVerified: "بريدك الإلكتروني موثّق بالفعل.",
      msgFail: "حدث خطأ. حاول مرة أخرى.",
      msgNetwork: "تعذّر الاتصال بالخادم. حاول مرة أخرى.",
      msgDeleted: "تم حذف الحساب.",
      never: "أبداً",
      member2: "عضو",
    },
  };

  var state = {
    user: {},
    saved: {
      language: "en",
      theme: "light",
      leaderboard: false,
      notifications: {
        email: true,
        deadlines: true,
        alerts: false,
        weekly: false,
      },
    },
    lang: "en",
  };

  function $(id) {
    return document.getElementById(id);
  }
  function t(key) {
    return (I18N[state.lang] && I18N[state.lang][key]) || I18N.en[key] || key;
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

  function val(id) {
    var el = $(id);
    return el ? el.value : "";
  }

  function request(url, opts) {
    opts = opts || {};
    return window.api.request(url, {
      method: opts.method,
      body: opts.body,
      // auth:false means "do not redirect to login on 401" (the session cookie is still sent)
      auth: opts.allow401 ? false : true,
    });
  }

  function isNetworkError(err) {
    // api.request reports a network failure with status 0
    return !err || err.status == null || err.status === 0;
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
      remove(CONFIG.tokenKey, area);
      remove(CONFIG.userKey, area);
    });
  }

  function applyTheme(theme) {
    var dark = theme === "dark";
    document.documentElement.classList.toggle("dark", dark);
    var ic = $("themeIc");
    if (ic) ic.textContent = dark ? "light_mode" : "dark_mode";
    var sel = $("prefTheme");
    if (sel) sel.value = dark ? "dark" : "light";
  }

  function applyLang(lang) {
    state.lang = I18N[lang] ? lang : "en";
    document.documentElement.lang = state.lang;
    document.documentElement.dir = state.lang === "ar" ? "rtl" : "ltr";

    var nodes = document.querySelectorAll("[data-i18n]");
    for (var i = 0; i < nodes.length; i++) {
      var key = nodes[i].getAttribute("data-i18n");
      if (I18N[state.lang][key] !== undefined)
        nodes[i].textContent = I18N[state.lang][key];
    }
    document.title =
      state.lang === "ar" ? "Smart QA — الإعدادات" : "Smart QA — Settings";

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

  function currentTheme() {
    return val("prefTheme") || "light";
  }

  function collectLeaderboard() {
    var el = $("prefLeaderboard");
    return el ? !!el.checked : state.saved.leaderboard === true;
  }

  function readNotifications() {
    var out = {};
    var raw = read(CONFIG.notifKey);
    var parsed = {};
    try {
      parsed = JSON.parse(raw || "{}") || {};
    } catch (e) {}
    Object.keys(NOTIF_DEFAULTS).forEach(function (k) {
      if (k === "alerts" || k === "weekly") {
        out[k] = false;
        return;
      }
      out[k] = parsed[k] != null ? !!parsed[k] : NOTIF_DEFAULTS[k];
    });
    return out;
  }

  function collectNotifications() {
    var out = {};
    Object.keys(NOTIF_IDS).forEach(function (id) {
      var key = NOTIF_IDS[id];
      if (key === "alerts" || key === "weekly") {
        out[key] = false;
        return;
      }
      var el = $(id);
      out[key] = el ? el.checked : NOTIF_DEFAULTS[key];
    });
    return out;
  }

  function setNotifications(map) {
    Object.keys(NOTIF_IDS).forEach(function (id) {
      var key = NOTIF_IDS[id];
      var el = $(id);
      if (!el) return;
      if (key === "alerts" || key === "weekly") {
        el.checked = false;
        return;
      }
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

  function setBusy(id, busy) {
    var el = $(id);
    if (el) el.disabled = busy;
  }

  function roleLabel(role) {
    if (role === "professor") return t("roleProfessor");
    if (role === "student") return t("roleStudent");
    return role || t("member2");
  }

  function formatDate(d, withTime) {
    if (!d) return t("never");
    var date = new Date(d);
    if (isNaN(date.getTime())) return t("never");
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
      badge.textContent = verified ? t("verified") : t("notVerified");
      badge.className = verified
        ? "inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-sec/15 text-sec"
        : "inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-errc text-err";
    }

    if (btn) {
      btn.textContent = t("resend");
      btn.classList.toggle("hidden", verified);
    }
  }

  function resendVerification() {
    setBusy("resendVerifyBtn", true);
    request(CONFIG.resendVerification, {
      method: "POST",
      allow401: true,
    })
      .then(function (data) {
        if (data && data.alreadyVerified) {
          state.user = Object.assign({}, state.user, { emailVerified: true });
          saveUserLocally(state.user);
          renderVerification();
          notify(t("msgAlreadyVerified"));
        } else {
          notify(t("msgVerificationSent"));
        }
      })
      .catch(function (err) {
        if (isNetworkError(err)) notify(t("msgNetwork"));
        else notify(err.message || t("msgFail"));
      })
      .then(function () {
        setBusy("resendVerifyBtn", false);
      });
  }

  function renderProfile() {
    var u = state.user || {};
    var av = $("avatar");
    if (av)
      av.textContent =
        (u.name || u.email || "?").trim().charAt(0).toUpperCase() || "?";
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

  function load() {
    state.user = storedUser();
    var userPrefs = (state.user && state.user.preferences) || {};

    var lang =
      read(CONFIG.langKey) === "ar" || read(CONFIG.langKey) === "en"
        ? read(CONFIG.langKey)
        : userPrefs.language === "ar"
          ? "ar"
          : "en";
    var theme =
      read(CONFIG.themeKey) === "dark" || read(CONFIG.themeKey) === "light"
        ? read(CONFIG.themeKey)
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
    applyLang(lang);
    applyTheme(theme);
    renderAll();

    return request(CONFIG.me, { allow401: false })
      .then(function (d) {
        var u = d.user || d;
        if (u && (u.email || u.name)) {
          state.user = Object.assign({}, state.user, u);
          saveUserLocally(state.user);
        }
        var p = (u && u.preferences) || {};
        var localLang = read(CONFIG.langKey);
        var localTheme = read(CONFIG.themeKey);

        if (localLang === "ar" || localLang === "en") {
          state.saved.language = localLang;
        } else if (p.language && I18N[p.language]) {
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
            if (k === "alerts" || k === "weekly") {
              state.saved.notifications[k] = false;
              return;
            }
            if (p.notifications[k] != null)
              state.saved.notifications[k] = !!p.notifications[k];
          });
        }
        applyLang(state.saved.language);
        applyTheme(state.saved.theme);
        renderAll();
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
      setFieldError("nameErr", t("msgNameReq"));
      ok = false;
    }
    var email = val("email").trim();
    if (!email) {
      setFieldError("emailErr", t("msgEmailReq"));
      ok = false;
    } else if (!EMAIL_RE.test(email)) {
      setFieldError("emailErr", t("msgEmailBad"));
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
    if (!validateProfile()) return Promise.reject(new Error("invalid"));
    var payload = profilePayload();
    setBusy("saveProfile", true);

    return request(CONFIG.profile, {
      method: "PUT",
      body: JSON.stringify(payload),
    })
      .then(function (d) {
        state.user = Object.assign(
          {},
          state.user,
          payload,
          (d && d.user) || {},
        );
        saveUserLocally(state.user);
        if (!silent) notify(t("msgProfileSaved"));
      })
      .catch(function (err) {
        if (err && err.message === "unauthorized") throw err;
        if (isNetworkError(err)) {
          state.user = Object.assign({}, state.user, payload);
          saveUserLocally(state.user);
          if (!silent) notify(t("msgProfileLocal"));
          return;
        }
        if (err.status === 409) setFieldError("emailErr", err.message);
        else notify(err.message || t("msgFail"));
        throw err;
      })
      .then(
        function () {
          renderProfile();
          renderAccount();
        },
        function (err) {
          throw err;
        },
      )
      .then(
        function (v) {
          setBusy("saveProfile", false);
          return v;
        },
        function (err) {
          setBusy("saveProfile", false);
          throw err;
        },
      );
  }

  function changePassword() {
    setPwError("");
    var current = val("currentPassword");
    var next = val("newPassword");
    var confirm = val("confirmPassword");

    if (!current) return setPwError(t("msgCurrentReq"));
    if (!strongEnough(next)) return setPwError(t("msgNewWeak"));
    if (next === current) return setPwError(t("msgNewSame"));
    if (next !== confirm) return setPwError(t("msgConfirmBad"));

    setBusy("savePassword", true);
    request(CONFIG.password, {
      method: "PUT",
      body: JSON.stringify({ currentPassword: current, newPassword: next }),
      allow401: true,
    })
      .then(function () {
        var form = $("passwordForm");
        if (form) form.reset();
        notify(t("msgPwSaved"));
      })
      .catch(function (err) {
        if (err.status === 401 || err.status === 400 || err.status === 403)
          setPwError(
            err.message && err.message.indexOf("HTTP") !== 0
              ? err.message
              : t("msgPwWrong"),
          );
        else if (isNetworkError(err)) setPwError(t("msgNetwork"));
        else setPwError(err.message || t("msgFail"));
      })
      .then(function () {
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
    applyLang(prefs.language);
    applyTheme(prefs.theme);
    broadcast();

    return request(CONFIG.preferences, {
      method: "PUT",
      body: JSON.stringify(prefs),
      allow401: true,
    }).catch(function () {});
  }

  function saveAll() {
    var btn = $("saveAll");
    if (btn) btn.disabled = true;

    var chain = Promise.resolve();
    if (profileDirty()) chain = saveProfile(true);

    chain
      .then(function () {
        return persistPrefs(collectPrefs());
      })
      .then(function () {
        notify(t("msgPrefsSaved"));
      })
      .catch(function (err) {
        if (err && err.message === "invalid") return;
        if (err && err.message === "unauthorized") return;
      })
      .then(function () {
        if (btn) btn.disabled = false;
      });
  }

  function resetAll() {
    setFieldError("nameErr", "");
    setFieldError("emailErr", "");
    setPwError("");
    var pf = $("passwordForm");
    if (pf) pf.reset();

    write(CONFIG.langKey, state.saved.language);
    write(CONFIG.themeKey, state.saved.theme);
    applyLang(state.saved.language);
    applyTheme(state.saved.theme);
    renderAll();
    notify(t("msgReset"));
  }

  function logout() {
    var done = function () {
      clearSession();
      window.location.href = CONFIG.loginPage;
    };
    request(CONFIG.logout, { method: "POST", allow401: true }).then(done, done);
  }

  function openDelete() {
    var modal = $("deleteModal");
    if (!modal) return;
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
  }

  function confirmDelete() {
    var pw = val("deletePassword");
    if (!pw) {
      notify(t("msgDeletePw"));
      var el = $("deletePassword");
      if (el) el.focus();
      return;
    }

    setBusy("deleteConfirm", true);
    request(CONFIG.account, {
      method: "DELETE",
      body: JSON.stringify({ password: pw }),
      allow401: true,
    })
      .then(function () {
        notify(t("msgDeleted"));
        clearSession();
        setTimeout(function () {
          window.location.href = CONFIG.loginPage;
        }, 800);
      })
      .catch(function (err) {
        if (err.status === 401 || err.status === 400 || err.status === 403)
          notify(
            err.message && err.message.indexOf("HTTP") !== 0
              ? err.message
              : t("msgPwWrong"),
          );
        else if (isNetworkError(err)) notify(t("msgNetwork"));
        else notify(err.message || t("msgFail"));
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

    ["name", "email"].forEach(function (id) {
      on(id, "input", function () {
        setFieldError(id + "Err", "");
      });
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
    if (modal)
      modal.addEventListener("click", function (e) {
        if (e.target === modal) closeDelete();
      });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") closeDelete();
    });

    load().catch(function () {});
  }

  document.addEventListener("DOMContentLoaded", init);
})();
