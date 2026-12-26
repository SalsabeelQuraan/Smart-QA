/* Smart QA - public/js/layout.js
   Shared app shell, loaded after toast.js and api.js on every dashboard page and settings.html.
   Builds into the empty containers that each page already contains:
     #sidebar : brand, role navigation (active page highlighted), settings, user card, log out
     #topbar  : mobile menu button, section / page title, language toggle, theme toggle, user menu

   Reads <body data-role="professor|student" data-page="..."> . settings.html has no data-role,
   so the role is taken from the saved user (qa-user), and links are built relative to the root.

   Behaviour:
     - Works from /professor/, /student/ and the root folder (link prefixes are computed).
     - Language (qa-lang, EN/AR + RTL) and theme (qa-theme) are shared with every other page
       and synced with /api/auth/preferences when signed in.
       Translates the shell itself (menus, titles) from /i18n/en.json and /i18n/ar.json.
     - Under 1024px the sidebar becomes a slide-in drawer (RTL aware) with a backdrop.
     - Listens to the "qa:prefs" event sent by settings.js to refresh language / theme live.
     - Does not block unauthenticated users (so demo mode keeps working); call api.guard()
       in a page if you want to enforce login.
   Exposes window.layout = { t, applyLang, applyTheme, openMenu, closeMenu }.
*/
(function () {
  "use strict";

  var CONFIG = {
    userKey: "qa-user",
    themeKey: "qa-theme",
    langKey: "qa-lang",
    prefsEndpoint: "/api/auth/preferences",
    breakpoint: 1024,
  };

  var LOCALE_PATHS = {
    en: "/i18n/en.json",
    ar: "/i18n/ar.json",
  };

  var NAV = {
    professor: [
      {
        page: "dashboard",
        file: "dashboard.html",
        icon: "dashboard",
        key: "navDashboard",
      },
      {
        page: "documents",
        file: "documents.html",
        icon: "folder_open",
        key: "navDocuments",
      },
      {
        page: "lecture-analysis",
        file: "lecture-analysis.html",
        icon: "co_present",
        key: "navLectures",
      },
      {
        page: "exam-analysis",
        file: "exam-analysis.html",
        icon: "assignment_turned_in",
        key: "navExams",
      },
      { page: "risk", file: "risk.html", icon: "warning", key: "navRisk" },
      {
        page: "recommendations",
        file: "recommendations.html",
        icon: "auto_awesome",
        key: "navReco",
      },
      {
        page: "reports",
        file: "reports.html",
        icon: "summarize",
        key: "navReports",
      },
    ],
    student: [
      {
        page: "dashboard",
        file: "dashboard.html",
        icon: "dashboard",
        key: "navDashboard",
      },
      {
        page: "courses",
        file: "courses.html",
        icon: "menu_book",
        key: "navCourses",
      },
      {
        page: "planner",
        file: "planner.html",
        icon: "event_note",
        key: "navPlanner",
      },
      { page: "exams", file: "exams.html", icon: "quiz", key: "navMyExams" },
      { page: "grades", file: "grades.html", icon: "grade", key: "navGrades" },
      {
        page: "resources",
        file: "resources.html",
        icon: "library_books",
        key: "navResources",
      },
      {
        page: "community",
        file: "community.html",
        icon: "forum",
        key: "navCommunity",
      },
      {
        page: "achievements",
        file: "achievements.html",
        icon: "military_tech",
        key: "navAchievements",
      },
    ],
  };

  var locales = {
    en: {},
    ar: {},
  };
  var localesPromise = null;
  var prefsSyncSeq = 0;

  var ctx = {
    role: "student",
    page: "",
    user: {},
    lang: "en",
    inRoleFolder: false,
    drawerOpen: false,
    mobile: false,
  };

  var els = {};

  var store = window.qaStore || {
    read: function (key, area) {
      try {
        if (area) return area.getItem(key);
        return localStorage.getItem(key) || sessionStorage.getItem(key);
      } catch (e) {
        return null;
      }
    },
    write: function (key, value, area) {
      try {
        (area || localStorage).setItem(key, value);
      } catch (e) {}
    },
    remove: function (key, area) {
      try {
        (area || localStorage).removeItem(key);
      } catch (e) {}
    },
  };
  var read = store.read;
  var write = store.write;
  var remove = store.remove;

  function resolveLocaleUrl(code) {
    var path = LOCALE_PATHS[code] || LOCALE_PATHS.en;
    var rel = String(path).replace(/^\//, "");
    return rootPrefix() + rel;
  }

  function loadLocales() {
    if (localesPromise) return localesPromise;
    localesPromise = Promise.all(
      ["en", "ar"].map(function (code) {
        return fetch(resolveLocaleUrl(code), { cache: "no-store" })
          .then(function (res) {
            return res.ok ? res.json() : {};
          })
          .then(function (data) {
            locales[code] = (data && data.layout) || {};
          })
          .catch(function () {});
      }),
    );
    return localesPromise;
  }

  function t(key) {
    if (window.qaI18n && typeof window.qaI18n.t === "function") {
      var fromShared = window.qaI18n.t("layout." + key);
      if (fromShared && fromShared !== "layout." + key) {
        return fromShared;
      }
    }
    var cur = locales[ctx.lang] || {};
    var en = locales.en || {};
    if (Object.prototype.hasOwnProperty.call(cur, key)) return cur[key];
    if (Object.prototype.hasOwnProperty.call(en, key)) return en[key];
    return key;
  }

  function esc(v) {
    if (window.qa && typeof window.qa.esc === "function") {
      return window.qa.esc(v);
    }
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      }[c];
    });
  }

  function readUser() {
    var raw = read(CONFIG.userKey) || read(CONFIG.userKey, sessionStorage);
    if (!raw) return {};
    try {
      return JSON.parse(raw) || {};
    } catch (e) {
      return {};
    }
  }

  function writeUserPrefs(lang, theme) {
    var rawLocal = read(CONFIG.userKey, localStorage);
    var rawSession = read(CONFIG.userKey, sessionStorage);
    var area =
      rawLocal != null
        ? localStorage
        : rawSession != null
          ? sessionStorage
          : null;
    if (!area) return;
    try {
      var u = JSON.parse(rawLocal || rawSession) || {};
      var prefs = Object.assign({}, u.preferences || {});
      if (lang) prefs.language = lang;
      if (theme) prefs.theme = theme;
      u.preferences = prefs;
      ctx.user = u;
      area.setItem(CONFIG.userKey, JSON.stringify(u));
    } catch (e) {}
  }

  function syncPrefsToServer(lang, theme) {
    if (!(ctx.user && ctx.user.email)) return;
    var seq = ++prefsSyncSeq;
    var existing = (ctx.user && ctx.user.preferences) || {};
    var body = {
      language: lang === "ar" ? "ar" : "en",
      theme: theme === "dark" ? "dark" : "light",
      notifications: {
        email:
          existing.notifications && existing.notifications.email != null
            ? !!existing.notifications.email
            : true,
        deadlines:
          existing.notifications && existing.notifications.deadlines != null
            ? !!existing.notifications.deadlines
            : true,
        alerts:
          existing.notifications && existing.notifications.alerts != null
            ? !!existing.notifications.alerts
            : false,
        weekly:
          existing.notifications && existing.notifications.weekly != null
            ? !!existing.notifications.weekly
            : false,
      },
    };
    if (typeof existing.leaderboard === "boolean") {
      body.leaderboard = existing.leaderboard;
    }

    if (window.api && typeof window.api.put === "function") {
      window.api.put(CONFIG.prefsEndpoint, body).catch(function () {
        if (seq !== prefsSyncSeq) return;
      });
      return;
    }

    fetch(CONFIG.prefsEndpoint, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      credentials: "same-origin",
      body: JSON.stringify(body),
    }).catch(function () {
      if (seq !== prefsSyncSeq) return;
    });
  }

  function isDark() {
    return document.documentElement.classList.contains("dark");
  }

  function detectFolder() {
    return /\/(professor|student)\/[^/]*$/.test(window.location.pathname);
  }

  function rootPrefix() {
    return ctx.inRoleFolder ? "../" : "";
  }

  function navHref(item) {
    return ctx.inRoleFolder ? item.file : ctx.role + "/" + item.file;
  }

  function settingsHref() {
    return rootPrefix() + "settings.html";
  }
  function homeHref() {
    return rootPrefix() + "index.html";
  }
  function loginHref() {
    return rootPrefix() + "login.html";
  }

  function applyTheme(theme) {
    var dark = theme === "dark";
    document.documentElement.classList.toggle("dark", dark);
    var ic = document.getElementById("themeIc");
    if (ic) ic.textContent = dark ? "light_mode" : "dark_mode";
  }

  function applyLang(lang) {
    ctx.lang = lang === "ar" ? "ar" : "en";
    document.documentElement.lang = ctx.lang;
    document.documentElement.dir = ctx.lang === "ar" ? "rtl" : "ltr";
    render();
    applyResponsive();
  }

  function initials(name) {
    var parts = String(name || "")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (!parts.length) return "?";
    return (
      parts[0].charAt(0) +
      (parts.length > 1 ? parts[parts.length - 1].charAt(0) : "")
    ).toUpperCase();
  }

  function roleLabel(role) {
    return role === "professor"
      ? t("professor")
      : role === "student"
        ? t("student")
        : "";
  }

  function currentItem() {
    var list = NAV[ctx.role] || [];
    return (
      list.filter(function (i) {
        return i.page === ctx.page;
      })[0] || null
    );
  }

  function renderSidebar() {
    if (!els.sidebar) return;
    var items = NAV[ctx.role] || NAV.student;

    var nav = items
      .map(function (i) {
        var active = i.page === ctx.page;
        return (
          '<a href="' +
          esc(navHref(i)) +
          '" ' +
          (active ? 'aria-current="page" ' : "") +
          'class="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-semibold transition-colors ' +
          (active
            ? "bg-pri text-onpri"
            : "text-onv hover:bg-high hover:text-pri") +
          '">' +
          '<span class="material-symbols-outlined">' +
          i.icon +
          '</span><span class="truncate">' +
          esc(t(i.key)) +
          "</span></a>"
        );
      })
      .join("");

    var settingsActive = ctx.page === "settings";
    var u = ctx.user;
    var hasIdentity = !!(u.name || u.email);
    var name = u.name || u.email || t("guest");

    els.sidebar.innerHTML =
      '<div class="flex flex-col gap-6 p-4">' +
      '<div class="flex items-center justify-between gap-2 px-2 pt-2">' +
      '<a href="' +
      esc(homeHref()) +
      '" class="flex items-center gap-2" title="' +
      esc(t("home")) +
      '">' +
      '<span class="material-symbols-outlined text-sec" style="font-size:32px">verified</span>' +
      '<span class="font-bold text-pri text-lg font-display">' +
      esc(t("brand")) +
      "</span></a>" +
      '<button type="button" data-close class="lg:hidden p-1.5 rounded-lg hover:bg-high" style="display:none" aria-label="' +
      esc(t("closeMenu")) +
      '"><span class="material-symbols-outlined">close</span></button></div>' +
      '<div class="px-2 text-[11px] uppercase tracking-wider font-semibold text-onv">' +
      esc(
        ctx.role === "professor"
          ? t("portalProfessor")
          : ctx.role === "student"
            ? t("portalStudent")
            : t("portalGeneral"),
      ) +
      "</div>" +
      '<nav class="flex flex-col gap-1 -mt-3" aria-label="Main">' +
      nav +
      "</nav></div>" +
      '<div class="flex flex-col gap-3 p-4 border-t border-high">' +
      '<a href="' +
      esc(settingsHref()) +
      '" ' +
      (settingsActive ? 'aria-current="page" ' : "") +
      'class="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-semibold transition-colors ' +
      (settingsActive
        ? "bg-pri text-onpri"
        : "text-onv hover:bg-high hover:text-pri") +
      '">' +
      '<span class="material-symbols-outlined">settings</span><span>' +
      esc(t("settings")) +
      "</span></a>" +
      '<div class="flex items-center gap-3 p-2 rounded-lg bg-low">' +
      '<span class="w-10 h-10 rounded-xl bg-sec text-onpri flex items-center justify-center font-bold shrink-0">' +
      esc(initials(name)) +
      "</span>" +
      '<div class="min-w-0 flex-1"><div class="text-sm font-semibold text-pri truncate"' +
      (hasIdentity ? " data-user" : "") +
      ">" +
      esc(name) +
      "</div>" +
      '<div class="text-[11px] text-onv truncate"' +
      (!roleLabel(ctx.role) && u.email ? " data-user" : "") +
      ">" +
      esc(roleLabel(ctx.role) || u.email || "") +
      "</div></div>" +
      '<button type="button" data-logout class="p-1.5 rounded-lg hover:bg-high text-onv" title="' +
      esc(t("logout")) +
      '" aria-label="' +
      esc(t("logout")) +
      '">' +
      '<span class="material-symbols-outlined">logout</span></button></div></div>';
  }

  function renderTopbar() {
    if (!els.topbar) return;
    var item = currentItem();
    var title =
      ctx.page === "settings" ? t("settings") : item ? t(item.key) : t("brand");
    var u = ctx.user;
    var hasIdentity = !!(u.name || u.email);
    var name = u.name || u.email || t("guest");

    els.topbar.innerHTML =
      '<div class="flex items-center gap-3 min-w-0">' +
      '<button type="button" data-menu class="p-1.5 rounded-lg hover:bg-high" style="display:none" aria-label="' +
      esc(t("menu")) +
      '" aria-expanded="false"><span class="material-symbols-outlined">menu</span></button>' +
      '<div class="min-w-0"><div class="text-[11px] uppercase tracking-wider font-semibold text-onv truncate">' +
      esc(
        ctx.role === "professor"
          ? t("portalProfessor")
          : ctx.role === "student"
            ? t("portalStudent")
            : t("portalGeneral"),
      ) +
      "</div>" +
      '<div class="font-semibold text-pri truncate">' +
      esc(title) +
      "</div></div></div>" +
      '<div class="flex items-center gap-2">' +
      '<button type="button" id="lang" class="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-card hover:bg-high text-sm font-semibold">' +
      '<span class="material-symbols-outlined">translate</span><span id="langTxt">' +
      esc(t("toLang")) +
      "</span></button>" +
      '<button type="button" id="theme" class="p-1.5 rounded-lg bg-card hover:bg-high" aria-label="' +
      esc(t("toTheme")) +
      '">' +
      '<span id="themeIc" class="material-symbols-outlined">' +
      (isDark() ? "light_mode" : "dark_mode") +
      "</span></button>" +
      '<div class="relative">' +
      '<button type="button" data-usermenu class="flex items-center gap-2 p-1 pe-2 rounded-lg hover:bg-high" aria-haspopup="menu" aria-expanded="false" aria-label="' +
      esc(t("account")) +
      '">' +
      '<span class="w-8 h-8 rounded-lg bg-sec text-onpri flex items-center justify-center text-sm font-bold">' +
      esc(initials(name)) +
      "</span>" +
      '<span class="hidden md:block text-sm font-semibold text-pri max-w-[10rem] truncate"' +
      (hasIdentity ? " data-user" : "") +
      ">" +
      esc(name) +
      "</span>" +
      '<span class="material-symbols-outlined text-onv">expand_more</span></button>' +
      '<div id="userMenu" role="menu" class="hidden absolute end-0 mt-2 w-56 bg-card border border-high rounded-xl shadow-lg p-1.5 z-50">' +
      '<div class="px-3 py-2"><div class="text-sm font-semibold text-pri truncate"' +
      (hasIdentity ? " data-user" : "") +
      ">" +
      esc(name) +
      "</div>" +
      '<div class="text-[11px] text-onv truncate"' +
      (u.email ? " data-user" : "") +
      ">" +
      esc(u.email || roleLabel(ctx.role)) +
      "</div></div>" +
      '<div class="h-px bg-high my-1"></div>' +
      '<a role="menuitem" href="' +
      esc(settingsHref()) +
      '" class="flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold text-onv hover:bg-high hover:text-pri"><span class="material-symbols-outlined">settings</span>' +
      esc(t("settings")) +
      "</a>" +
      '<a role="menuitem" href="' +
      esc(homeHref()) +
      '" class="flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold text-onv hover:bg-high hover:text-pri"><span class="material-symbols-outlined">home</span>' +
      esc(t("home")) +
      "</a>" +
      '<button role="menuitem" type="button" data-logout class="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold text-err hover:bg-errc"><span class="material-symbols-outlined">logout</span>' +
      esc(t("logout")) +
      "</button>" +
      "</div></div></div>";
  }

  function render() {
    renderSidebar();
    renderTopbar();
    document.title = document.title
      .replace(
        /^(Smart QA)\s*—.*$/,
        "$1 — " +
          (ctx.page === "settings"
            ? t("settings")
            : currentItem()
              ? t(currentItem().key)
              : ""),
      )
      .replace(/ — $/, "");
    bindShell();
    updateMenuButtons();
  }

  function wrapper() {
    return els.sidebar ? els.sidebar.nextElementSibling : null;
  }

  function ensureBackdrop() {
    if (els.backdrop) return els.backdrop;
    var b = document.createElement("div");
    b.style.cssText =
      "position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:45;display:none";
    b.addEventListener("click", closeMenu);
    document.body.appendChild(b);
    els.backdrop = b;
    return b;
  }

  function updateMenuButtons() {
    var menuBtn = els.topbar && els.topbar.querySelector("[data-menu]");
    if (menuBtn) {
      menuBtn.style.display = ctx.mobile ? "" : "none";
      menuBtn.setAttribute("aria-expanded", ctx.drawerOpen ? "true" : "false");
    }
    var closeBtn = els.sidebar && els.sidebar.querySelector("[data-close]");
    if (closeBtn) closeBtn.style.display = ctx.mobile ? "" : "none";
  }

  function applyResponsive() {
    if (!els.sidebar) return;
    ctx.mobile = window.innerWidth < CONFIG.breakpoint;
    var rtl = document.documentElement.dir === "rtl";
    var wrap = wrapper();

    if (ctx.mobile) {
      els.sidebar.style.transition = "transform .2s ease";
      els.sidebar.style.transform = ctx.drawerOpen
        ? "none"
        : "translateX(" + (rtl ? "100%" : "-100%") + ")";
      els.sidebar.style.visibility = ctx.drawerOpen ? "visible" : "hidden";
      if (wrap) wrap.style.paddingInlineStart = "0";
      if (els.topbar) els.topbar.style.insetInlineStart = "0";
      ensureBackdrop().style.display = ctx.drawerOpen ? "block" : "none";
    } else {
      ctx.drawerOpen = false;
      els.sidebar.style.transition = "";
      els.sidebar.style.transform = "";
      els.sidebar.style.visibility = "";
      if (wrap) wrap.style.paddingInlineStart = "";
      if (els.topbar) els.topbar.style.insetInlineStart = "";
      if (els.backdrop) els.backdrop.style.display = "none";
    }
    updateMenuButtons();
  }

  function openMenu() {
    ctx.drawerOpen = true;
    applyResponsive();
  }
  function closeMenu() {
    ctx.drawerOpen = false;
    applyResponsive();
  }

  function userMenu() {
    return document.getElementById("userMenu");
  }

  function toggleUserMenu(force) {
    var menu = userMenu();
    if (!menu) return;
    var open = force != null ? force : menu.classList.contains("hidden");
    menu.classList.toggle("hidden", !open);
    var btn = els.topbar && els.topbar.querySelector("[data-usermenu]");
    if (btn) btn.setAttribute("aria-expanded", open ? "true" : "false");
  }

  function logout() {
    if (window.api && typeof window.api.logout === "function") {
      window.api.logout();
      return;
    }
    var done = function () {
      [localStorage, sessionStorage].forEach(function (area) {
        remove(CONFIG.userKey, area);
      });
      window.location.href = loginHref();
    };
    fetch("/api/auth/logout", {
      method: "POST",
      headers: { Accept: "application/json" },
      credentials: "same-origin",
    }).then(done, done);
  }

  function bindShell() {
    var lang = document.getElementById("lang");
    if (lang)
      lang.addEventListener("click", function () {
        var next = ctx.lang === "ar" ? "en" : "ar";
        var curTheme = isDark() ? "dark" : "light";
        write(CONFIG.langKey, next);
        writeUserPrefs(next, curTheme);
        applyLang(next);
        syncPrefsToServer(next, curTheme);
        try {
          window.dispatchEvent(
            new CustomEvent("qa:prefs", {
              detail: {
                lang: next,
                theme: curTheme,
                source: "layout",
              },
            }),
          );
        } catch (e) {}
      });

    var theme = document.getElementById("theme");
    if (theme)
      theme.addEventListener("click", function () {
        var next = isDark() ? "light" : "dark";
        write(CONFIG.themeKey, next);
        writeUserPrefs(ctx.lang, next);
        applyTheme(next);
        syncPrefsToServer(ctx.lang, next);
        try {
          window.dispatchEvent(
            new CustomEvent("qa:prefs", {
              detail: { lang: ctx.lang, theme: next, source: "layout" },
            }),
          );
        } catch (e) {}
      });

    var um = els.topbar && els.topbar.querySelector("[data-usermenu]");
    if (um)
      um.addEventListener("click", function (e) {
        e.stopPropagation();
        toggleUserMenu();
      });

    var menuBtn = els.topbar && els.topbar.querySelector("[data-menu]");
    if (menuBtn)
      menuBtn.addEventListener("click", function () {
        ctx.drawerOpen ? closeMenu() : openMenu();
      });

    var closeBtn = els.sidebar && els.sidebar.querySelector("[data-close]");
    if (closeBtn) closeBtn.addEventListener("click", closeMenu);

    var outs = document.querySelectorAll(
      "#sidebar [data-logout], #topbar [data-logout]",
    );
    for (var i = 0; i < outs.length; i++)
      outs[i].addEventListener("click", logout);

    var links = els.sidebar
      ? els.sidebar.querySelectorAll("nav a, a[href]")
      : [];
    for (var j = 0; j < links.length; j++)
      links[j].addEventListener("click", function () {
        if (ctx.mobile) closeMenu();
      });
  }

  function init() {
    els.sidebar = document.getElementById("sidebar");
    els.topbar = document.getElementById("topbar");
    if (!els.sidebar && !els.topbar) return;

    var body = document.body;
    ctx.user = readUser();
    ctx.inRoleFolder = detectFolder();
    ctx.role = body.getAttribute("data-role") || ctx.user.role || "student";
    if (window.api && !window.api.demoEnabled()) {
      if (typeof window.api.guard === "function" && !window.api.guard()) return;
    }
    if (!NAV[ctx.role]) ctx.role = "student";
    ctx.page = body.getAttribute("data-page") || "";

    applyTheme(read(CONFIG.themeKey) === "dark" ? "dark" : "light");
    ctx.lang = read(CONFIG.langKey) === "ar" ? "ar" : "en";
    document.documentElement.lang = ctx.lang;
    document.documentElement.dir = ctx.lang === "ar" ? "rtl" : "ltr";

    render();
    applyResponsive();

    var readyPromise =
      window.qaI18n && typeof window.qaI18n.init === "function"
        ? window.qaI18n.init(ctx.lang).then(function () {
            return loadLocales();
          })
        : loadLocales();

    readyPromise.then(function () {
      render();
      applyResponsive();
    });

    window.addEventListener("resize", applyResponsive);

    document.addEventListener("click", function (e) {
      if (
        !e.target.closest("#userMenu") &&
        !e.target.closest("[data-usermenu]")
      )
        toggleUserMenu(false);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        toggleUserMenu(false);
        if (ctx.drawerOpen) closeMenu();
      }
    });

    window.addEventListener("qa:prefs", function (e) {
      var d = (e && e.detail) || {};
      if (d.source === "layout") return;
      ctx.user = readUser();
      if (d.theme) applyTheme(d.theme);
      if (d.lang && d.lang !== ctx.lang) applyLang(d.lang);
      else render();
    });
    window.addEventListener("storage", function (e) {
      if (e.key === CONFIG.userKey) {
        ctx.user = readUser();
        render();
      } else if (e.key === CONFIG.themeKey)
        applyTheme(e.newValue === "dark" ? "dark" : "light");
      else if (e.key === CONFIG.langKey)
        applyLang(e.newValue === "ar" ? "ar" : "en");
    });
  }

  window.layout = {
    t: t,
    applyLang: applyLang,
    applyTheme: applyTheme,
    openMenu: openMenu,
    closeMenu: closeMenu,
  };

  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", init);
  else init();
})();
