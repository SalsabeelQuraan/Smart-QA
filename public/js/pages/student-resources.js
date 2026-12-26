/* Smart QA - public/js/pages/student-resources.js
   Student learning resources: course filter, search, sort, grid/list toggle, type tabs,
   resource library (open / save / mark done), KPIs, smart recommendation, saved list,
   recently viewed, resources by type (donut) and material progress by course.

   Matches student/resources.html (IDs: courseSelect, resSearch, viewToggle, viewIc, viewTxt,
   meta, kpis, librarySub, sortSelect, typeTabs, resList, tfoot, reco, savedCount, saved,
   recent, donut, resCount, legend, progressBars).

     GET  /api/student/resources -> {
       courses: [{ id, code, name }],
       resources: [{ id, title, course (code), type ('slides'|'video'|'document'|'link'|'exam'),
                     description?, url?, week?, size?, duration? (min), views?, addedAt (ISO),
                     completed?, saved?, viewedAt? }]
     }
     POST /api/student/resources/:id/view      (best effort)
     POST /api/student/resources/:id/save      body { saved: bool }       (best effort)
     POST /api/student/resources/:id/complete  body { completed: bool }   (best effort)
   Saved / completed / recent state is also kept in localStorage so it survives without a server.
   Supports ?course=<id> from courses.html. If the server is unreachable the page runs in
   demo mode with sample data.
*/
(function () {
  "use strict";

  var CONFIG = {
    base: "/api/student/resources",
    langKey: "qa-lang",
    viewKey: "qa-resources-view",
    stateKey: "qa-resources-state",
    recentMax: 5,
    useSampleOnError: !!(window.api && window.api.demoEnabled()),
  };

  var TYPES = {
    slides: {
      labelKey: "resources.typeSlides",
      icon: "co_present",
      color: "sec",
    },
    video: {
      labelKey: "resources.typeVideo",
      icon: "play_circle",
      color: "err",
    },
    document: {
      labelKey: "resources.typeDocument",
      icon: "description",
      color: "emerald-500",
    },
    link: {
      labelKey: "resources.typeLink",
      icon: "link",
      color: "violet-500",
    },
    exam: {
      labelKey: "resources.typeExam",
      icon: "assignment_turned_in",
      color: "amber-400",
    },
  };

  var i18n = null;
  var prefsSeq = 0;
  var state = {
    data: null,
    course: "all",
    tab: "all",
    view: "grid",
    local: { saved: {}, done: {}, recent: [] },
    demo: false,
  };

  function $(id) {
    return document.getElementById(id);
  }

  var esc = window.qa.esc;
  var notify = window.qa.notify;
  var kpi = window.qa.kpi;
  var readStore = window.qaStore.read;
  var writeStore = window.qaStore.write;

  function t(key, params) {
    if (!i18n || typeof i18n.t !== "function") return key;
    return i18n.t(key, params);
  }

  function typeLabel(typeKey) {
    var spec = TYPES[typeKey] || TYPES.document;
    return t(spec.labelKey);
  }

  function isSafeUrl(url) {
    if (!url || typeof url !== "string") return false;
    return /^https?:\/\//i.test(url.trim());
  }

  function formatDate(d) {
    var date = new Date(d);
    if (isNaN(date.getTime())) return "";
    return date.toLocaleDateString(
      document.documentElement.lang === "ar" ? "ar" : "en-GB",
      { day: "2-digit", month: "short" },
    );
  }

  function post(path, body) {
    if (state.demo) return Promise.resolve();
    return window.api.post(CONFIG.base + path, body).catch(function () {});
  }

  function loadLocal() {
    try {
      var p = JSON.parse(readStore(CONFIG.stateKey) || "{}") || {};
      state.local = {
        saved: p.saved || {},
        done: p.done || {},
        recent: Array.isArray(p.recent) ? p.recent : [],
      };
    } catch (e) {}
  }

  function saveLocal() {
    writeStore(CONFIG.stateKey, JSON.stringify(state.local));
  }

  function isSaved(r) {
    return state.demo ? !!state.local.saved[r.id] : !!r.saved;
  }

  function isDone(r) {
    return state.demo ? !!state.local.done[r.id] : !!r.completed;
  }

  function sampleData() {
    function ago(n) {
      var d = new Date();
      d.setDate(d.getDate() - n);
      return d.toISOString();
    }
    return {
      courses: [
        { id: 1, code: "CS301", name: "Database Systems" },
        { id: 2, code: "CS350", name: "Software Engineering" },
        { id: 3, code: "CS320", name: "Computer Networks" },
        { id: 4, code: "MATH240", name: "Discrete Mathematics" },
      ],
      resources: [
        {
          id: 1,
          title: "Week 5: Normalization",
          course: "CS301",
          type: "slides",
          week: 5,
          size: "3.2 MB",
          views: 120,
          addedAt: ago(20),
          description:
            "Functional dependencies, 1NF to BCNF with worked examples.",
        },
        {
          id: 2,
          title: "SQL Joins Explained",
          course: "CS301",
          type: "video",
          duration: 24,
          views: 210,
          addedAt: ago(30),
          description: "Inner, outer and self joins with live queries.",
        },
        {
          id: 3,
          title: "Midterm 2025 (with answers)",
          course: "CS301",
          type: "exam",
          size: "210 KB",
          views: 340,
          addedAt: ago(9),
          description: "Last year's midterm and marking scheme.",
        },
        {
          id: 4,
          title: "Indexing Cheat Sheet",
          course: "CS301",
          type: "document",
          size: "480 KB",
          views: 95,
          addedAt: ago(6),
          description: "B-tree vs hash indexes at a glance.",
        },
        {
          id: 5,
          title: "Design Patterns Catalogue",
          course: "CS350",
          type: "document",
          size: "1.1 MB",
          views: 88,
          addedAt: ago(14),
          description: "Creational, structural and behavioural patterns.",
        },
        {
          id: 6,
          title: "Unit Testing with JUnit",
          course: "CS350",
          type: "video",
          duration: 38,
          views: 64,
          addedAt: ago(11),
          description: "Writing and organizing unit tests.",
        },
        {
          id: 7,
          title: "UML Reference",
          course: "CS350",
          type: "link",
          url: "https://www.uml-diagrams.org/",
          views: 41,
          addedAt: ago(22),
          description: "Diagram types and notation.",
        },
        {
          id: 8,
          title: "Chapter 4: Routing",
          course: "CS320",
          type: "slides",
          week: 8,
          size: "4.5 MB",
          views: 77,
          addedAt: ago(4),
          description: "Distance-vector and link-state routing.",
        },
        {
          id: 9,
          title: "Subnetting Practice",
          course: "CS320",
          type: "document",
          size: "320 KB",
          views: 150,
          addedAt: ago(8),
          description: "40 subnetting problems with answers.",
        },
        {
          id: 10,
          title: "Network Simulator Guide",
          course: "CS320",
          type: "link",
          url: "https://www.netacad.com/",
          views: 30,
          addedAt: ago(18),
          description: "Getting started with Packet Tracer.",
        },
        {
          id: 11,
          title: "Graph Theory Lecture",
          course: "MATH240",
          type: "video",
          duration: 52,
          views: 99,
          addedAt: ago(5),
          description: "Paths, cycles and connectivity.",
        },
        {
          id: 12,
          title: "Counting Techniques Notes",
          course: "MATH240",
          type: "document",
          size: "600 KB",
          views: 72,
          addedAt: ago(16),
          description:
            "Permutations, combinations and the pigeonhole principle.",
        },
      ],
    };
  }

  function normalize(raw) {
    raw = raw || {};
    return {
      courses: raw.courses || [],
      resources: (raw.resources || []).map(function (r) {
        return {
          id: r.id,
          title: r.title || r.name || "",
          course: r.course || r.courseCode || "",
          type: TYPES[r.type] ? r.type : "document",
          description: r.description || "",
          url: r.url || "",
          week: r.week || null,
          size: r.size || "",
          duration: Number(r.duration) || 0,
          views: Number(r.views) || 0,
          addedAt: r.addedAt || r.createdAt || "",
          completed: !!r.completed,
          saved: !!r.saved,
          viewedAt: r.viewedAt || null,
        };
      }),
    };
  }

  function load() {
    return window.api
      .get(CONFIG.base)
      .then(function (d) {
        state.demo = false;
        return normalize(d);
      })
      .catch(function (err) {
        if (err && err.message === "unauthorized") throw err;
        if (!CONFIG.useSampleOnError) throw err;
        if (!state.demo) notify(t("resources.demoMode"));
        state.demo = true;
        return normalize(sampleData());
      });
  }

  function findRes(id) {
    return state.data.resources.filter(function (r) {
      return String(r.id) === String(id);
    })[0];
  }

  function inCourse(r) {
    return state.course === "all" || r.course === state.course;
  }

  function visible() {
    var q = ($("resSearch") ? $("resSearch").value : "").trim().toLowerCase();
    var sort = $("sortSelect") ? $("sortSelect").value : "recent";
    var list = state.data.resources.filter(function (r) {
      if (!inCourse(r)) return false;
      if (state.tab !== "all" && r.type !== state.tab) return false;
      if (
        q &&
        (r.title + " " + r.description + " " + r.course)
          .toLowerCase()
          .indexOf(q) < 0
      ) {
        return false;
      }
      return true;
    });
    list.sort(function (a, b) {
      if (sort === "name") return a.title.localeCompare(b.title);
      if (sort === "popular") return b.views - a.views;
      return new Date(b.addedAt || 0) - new Date(a.addedAt || 0);
    });
    return list;
  }

  function recentList() {
    return state.local.recent
      .map(findRes)
      .filter(Boolean)
      .filter(inCourse)
      .slice(0, CONFIG.recentMax);
  }

  function meta(r) {
    var parts = [];
    if (r.week) parts.push(t("resources.metaWeek", { week: r.week }));
    if (r.duration)
      parts.push(t("resources.metaDuration", { min: r.duration }));
    if (r.size) parts.push(r.size);
    return parts.join(" · ");
  }

  function renderHeader() {
    document.title = t("resources.pageTitle");

    var sel = $("courseSelect");
    if (sel) {
      sel.innerHTML =
        '<option value="all">' +
        esc(t("resources.allCourses")) +
        "</option>" +
        state.data.courses
          .map(function (c) {
            return (
              '<option value="' +
              esc(c.code) +
              '"' +
              (c.code === state.course ? " selected" : "") +
              " data-user>" +
              esc(c.code + " — " + c.name) +
              "</option>"
            );
          })
          .join("");
    }
    var list = state.data.resources.filter(inCourse);
    var done = list.filter(isDone).length;
    var m = $("meta");
    if (m) {
      m.textContent = t("resources.metaSummary", {
        total: list.length,
        done: done,
        saved: list.filter(isSaved).length,
      });
    }
  }

  function renderKpis() {
    var el = $("kpis");
    if (!el) return;
    var list = state.data.resources.filter(inCourse);
    var done = list.filter(isDone).length;
    var pct = list.length ? Math.round((done / list.length) * 100) : 0;
    var week = new Date(Date.now() - 7 * 86400000);
    var fresh = list.filter(function (r) {
      return new Date(r.addedAt) >= week;
    }).length;
    var cCount = state.data.courses.length;

    el.innerHTML =
      kpi(
        "library_books",
        t("resources.kpiResourcesTitle"),
        list.length,
        t(
          cCount === 1
            ? "resources.kpiResourcesSubSingular"
            : "resources.kpiResourcesSubPlural",
          { count: cCount },
        ),
        "",
      ) +
      kpi(
        "task_alt",
        t("resources.kpiDoneTitle"),
        pct + "%",
        t("resources.kpiDoneSub", { done: done, total: list.length }),
        pct >= 70 ? "good" : "",
      ) +
      kpi(
        "bookmark",
        t("resources.kpiSavedTitle"),
        list.filter(isSaved).length,
        t("resources.kpiSavedSub"),
        "",
      ) +
      kpi(
        "fiber_new",
        t("resources.kpiNewTitle"),
        fresh,
        t("resources.kpiNewSub"),
        fresh ? "good" : "",
      );
  }

  function renderTabs() {
    var el = $("typeTabs");
    if (!el) return;
    var base = state.data.resources.filter(inCourse);
    var tabs = [
      { key: "all", label: t("resources.tabAll"), count: base.length },
    ].concat(
      Object.keys(TYPES).map(function (k) {
        return {
          key: k,
          label: typeLabel(k),
          count: base.filter(function (r) {
            return r.type === k;
          }).length,
        };
      }),
    );
    el.innerHTML = tabs
      .map(function (tabItem) {
        var on = state.tab === tabItem.key;
        return (
          '<button type="button" data-tab="' +
          tabItem.key +
          '" class="px-3 py-1.5 rounded-lg text-sm font-semibold ' +
          (on ? "bg-pri text-onpri" : "bg-low text-onv hover:bg-high") +
          '">' +
          esc(tabItem.label) +
          ' <span class="text-[11px] opacity-75">' +
          tabItem.count +
          "</span></button>"
        );
      })
      .join("");
  }

  function applyView() {
    var el = $("resList");
    if (el) {
      el.className =
        state.view === "list"
          ? "grid grid-cols-1 gap-3"
          : "grid grid-cols-1 md:grid-cols-2 gap-3";
    }
    var ic = $("viewIc");
    if (ic) ic.textContent = state.view === "list" ? "grid_view" : "view_list";
    var tx = $("viewTxt");
    if (tx) {
      tx.textContent =
        state.view === "list"
          ? t("resources.viewGrid")
          : t("resources.viewList");
    }
  }

  function renderList() {
    var el = $("resList");
    if (!el) return;
    var list = visible();
    applyView();

    if (!list.length) {
      el.innerHTML =
        '<div class="col-span-full p-8 text-center text-onv text-sm">' +
        esc(t("resources.noMatchingResources")) +
        "</div>";
    } else {
      el.innerHTML = list
        .map(function (r) {
          var spec = TYPES[r.type] || TYPES.document;
          var label = typeLabel(r.type);
          var saved = isSaved(r),
            done = isDone(r);
          return (
            '<article class="p-4 rounded-xl bg-low flex flex-col gap-3">' +
            '<div class="flex items-start gap-3"><span class="w-11 h-11 rounded-xl bg-high flex items-center justify-center shrink-0 text-' +
            spec.color +
            '"><span class="material-symbols-outlined">' +
            spec.icon +
            "</span></span>" +
            '<div class="min-w-0 flex-1"><div class="text-[11px] font-semibold text-onv">' +
            esc(r.course) +
            " · " +
            esc(label) +
            '</div><h3 class="font-semibold text-pri truncate" title="' +
            esc(r.title) +
            '" data-user>' +
            esc(r.title) +
            "</h3>" +
            (meta(r)
              ? '<div class="text-[11px] text-onv">' + esc(meta(r)) + "</div>"
              : "") +
            "</div>" +
            (done
              ? '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-100 text-emerald-900">' +
                esc(t("resources.badgeDone")) +
                "</span>"
              : "") +
            "</div>" +
            (r.description
              ? '<p class="text-xs text-onv" data-user>' +
                esc(r.description) +
                "</p>"
              : "") +
            '<div class="flex items-center justify-between gap-2"><span class="text-[11px] text-onv inline-flex items-center gap-1"><span class="material-symbols-outlined" style="font-size:16px">visibility</span>' +
            r.views +
            (r.addedAt ? " · " + formatDate(r.addedAt) : "") +
            '</span><div class="flex gap-1">' +
            '<button type="button" data-done="' +
            esc(r.id) +
            '" class="p-1.5 rounded-lg hover:bg-high ' +
            (done ? "text-emerald-600" : "") +
            '" title="' +
            esc(
              done
                ? t("resources.markNotDoneTitle")
                : t("resources.markDoneTitle"),
            ) +
            '" aria-label="' +
            esc(t("resources.toggleDoneAria")) +
            '"><span class="material-symbols-outlined">' +
            (done ? "check_circle" : "radio_button_unchecked") +
            "</span></button>" +
            '<button type="button" data-save="' +
            esc(r.id) +
            '" class="p-1.5 rounded-lg hover:bg-high ' +
            (saved ? "text-sec" : "") +
            '" title="' +
            esc(
              saved
                ? t("resources.removeSavedTitle")
                : t("resources.saveTitle"),
            ) +
            '" aria-label="' +
            esc(t("resources.toggleSavedAria")) +
            '"><span class="material-symbols-outlined">' +
            (saved ? "bookmark_added" : "bookmark") +
            "</span></button>" +
            '<button type="button" data-open="' +
            esc(r.id) +
            '" class="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-pri text-onpri text-sm font-semibold hover:opacity-90"><span class="material-symbols-outlined" style="font-size:18px">' +
            (r.type === "video" ? "play_arrow" : "open_in_new") +
            "</span>" +
            esc(
              r.type === "video"
                ? t("resources.openPlayBtn")
                : t("resources.openLinkBtn"),
            ) +
            "</button></div></div></article>"
          );
        })
        .join("");
    }
    var foot = $("tfoot");
    if (foot) {
      foot.textContent = t("resources.showingResources", {
        shown: list.length,
        total: state.data.resources.filter(inCourse).length,
      });
    }
    var sub = $("librarySub");
    if (sub) {
      sub.textContent =
        state.course === "all"
          ? t("resources.subAllCourses")
          : t("resources.subForCourse", { course: state.course });
    }
  }

  function miniRow(r, extra) {
    var spec = TYPES[r.type] || TYPES.document;
    return (
      '<button type="button" data-open="' +
      esc(r.id) +
      '" class="w-full text-start flex items-center gap-2 p-3 rounded-lg bg-low hover:bg-high text-sm transition-colors">' +
      '<span class="material-symbols-outlined text-' +
      spec.color +
      '">' +
      spec.icon +
      '</span><span class="flex-1 min-w-0"><span class="block font-semibold text-pri truncate" data-user>' +
      esc(r.title) +
      '</span><span class="block text-[11px] text-onv">' +
      esc(r.course) +
      (extra ? " · " + esc(extra) : "") +
      "</span></span></button>"
    );
  }

  function renderSaved() {
    var list = state.data.resources.filter(inCourse).filter(isSaved);
    var count = $("savedCount");
    if (count) count.textContent = list.length;
    var el = $("saved");
    if (!el) return;
    el.innerHTML = list.length
      ? list
          .map(function (r) {
            return miniRow(r, typeLabel(r.type));
          })
          .join("")
      : '<p class="text-sm text-onv">' +
        esc(t("resources.emptySaved")) +
        "</p>";
  }

  function renderRecent() {
    var el = $("recent");
    if (!el) return;
    var list = recentList();
    el.innerHTML = list.length
      ? list
          .map(function (r) {
            return miniRow(r, typeLabel(r.type));
          })
          .join("")
      : '<p class="text-sm text-onv">' +
        esc(t("resources.emptyRecent")) +
        "</p>";
  }

  function renderReco() {
    var el = $("reco");
    if (!el) return;
    var list = state.data.resources.filter(inCourse);
    var pending = list.filter(function (r) {
      return !isDone(r);
    });
    var pick =
      pending.filter(function (r) {
        return r.type === "exam";
      })[0] ||
      pending.slice().sort(function (a, b) {
        return new Date(b.addedAt || 0) - new Date(a.addedAt || 0);
      })[0];
    var title, text;

    if (pick) {
      title = pick.title;
      text =
        pick.type === "exam"
          ? t("resources.recoExamText", { course: pick.course })
          : t("resources.recoMaterialText", { course: pick.course });
    } else {
      title = t("resources.recoAllDoneTitle");
      text = t("resources.recoAllDoneText");
    }
    el.innerHTML =
      '<div class="flex justify-between text-[11px]"><span class="px-2 py-0.5 rounded-full bg-white/15 font-semibold">' +
      esc(t("resources.recoBadge")) +
      '</span><span class="material-symbols-outlined">auto_awesome</span></div><div class="text-lg font-semibold" data-user>' +
      esc(title) +
      '</div><p class="text-sm text-slate-300" data-user>' +
      esc(text) +
      "</p>" +
      (pick
        ? '<button type="button" data-open="' +
          esc(pick.id) +
          '" class="self-start px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-sm font-semibold">' +
          esc(t("resources.openNowBtn")) +
          "</button>"
        : "");
  }

  function renderDonut() {
    var list = state.data.resources.filter(inCourse);
    var keys = Object.keys(TYPES).filter(function (k) {
      return list.some(function (r) {
        return r.type === k;
      });
    });
    var rc = $("resCount");
    if (rc) rc.textContent = list.length;

    window.qa.donut(
      $("donut"),
      keys.map(function (k) {
        var n = list.filter(function (r) {
          return r.type === k;
        }).length;
        var label = typeLabel(k);
        return {
          value: n,
          color: TYPES[k].color,
          title: t("resources.donutPointTitle", { label: label, count: n }),
        };
      }),
    );

    var legend = $("legend");
    if (legend) {
      legend.innerHTML = keys.length
        ? keys
            .map(function (k) {
              var n = list.filter(function (r) {
                return r.type === k;
              }).length;
              return (
                '<div class="flex items-center justify-between"><span class="flex items-center gap-2"><i class="w-2.5 h-2.5 rounded-sm bg-' +
                TYPES[k].color +
                '"></i>' +
                esc(typeLabel(k)) +
                '</span><span class="font-semibold text-pri">' +
                n +
                "</span></div>"
              );
            })
            .join("")
        : '<p class="text-sm text-onv">' +
          esc(t("resources.noResources")) +
          "</p>";
    }
  }

  function renderProgress() {
    var el = $("progressBars");
    if (!el) return;
    var courses = state.data.courses.filter(function (c) {
      return state.course === "all" || c.code === state.course;
    });
    if (!courses.length) {
      el.innerHTML =
        '<p class="text-sm text-onv">' + esc(t("resources.noCourses")) + "</p>";
      return;
    }
    el.innerHTML = courses
      .map(function (c) {
        var list = state.data.resources.filter(function (r) {
          return r.course === c.code;
        });
        var done = list.filter(isDone).length;
        var pct = list.length ? Math.round((done / list.length) * 100) : 0;
        var bar =
          pct >= 75 ? "bg-emerald-500" : pct >= 40 ? "bg-sec" : "bg-amber-400";
        return (
          '<div><div class="flex justify-between text-xs font-semibold mb-1"><span class="text-pri">' +
          esc(c.code) +
          '</span><span class="text-onv">' +
          esc(
            t("resources.progressRatio", {
              done: done,
              total: list.length,
              pct: pct,
            }),
          ) +
          '</span></div><div class="h-2 rounded-full bg-high overflow-hidden"><div class="h-full rounded-full ' +
          bar +
          '" style="width:' +
          window.qa.clamp(pct, 0, 100) +
          '%"></div></div></div>'
        );
      })
      .join("");
  }

  function renderAll() {
    renderHeader();
    renderKpis();
    renderTabs();
    renderList();
    renderSaved();
    renderRecent();
    renderReco();
    renderDonut();
    renderProgress();
  }

  function openResource(id) {
    var r = findRes(id);
    if (!r) return;

    r.views = (Number(r.views) || 0) + 1;
    state.local.recent = [r.id]
      .concat(
        state.local.recent.filter(function (x) {
          return String(x) !== String(r.id);
        }),
      )
      .slice(0, 20);
    saveLocal();
    post("/" + encodeURIComponent(r.id) + "/view");

    if (isSafeUrl(r.url)) window.open(r.url, "_blank", "noopener,noreferrer");
    else if (state.demo) {
      notify(t("resources.demoNoFileToast", { title: r.title }));
    } else if (
      window.api &&
      window.api.student &&
      typeof window.api.student.resourceDownload === "function"
    ) {
      window.api.student.resourceDownload(r.id, r.title).catch(function (err) {
        if (err && err.status === 404) {
          notify(t("resources.errFileNotAvailable"));
        } else if (!err || err.message !== "unauthorized") {
          notify(t("resources.errDownloadFailed"));
        }
      });
    } else {
      notify(t("resources.errFileNotAvailable"));
    }
    renderRecent();
    renderList();
  }

  function toggleSaved(id) {
    var r = findRes(id);
    if (!r) return;
    var next = !isSaved(r);
    r.saved = next;
    state.local.saved[r.id] = next;
    saveLocal();
    post("/" + encodeURIComponent(r.id) + "/save", { saved: next });
    notify(next ? t("resources.savedToast") : t("resources.unsavedToast"));
    renderHeader();
    renderKpis();
    renderList();
    renderSaved();
    renderReco();
  }

  function toggleDone(id) {
    var r = findRes(id);
    if (!r) return;
    var next = !isDone(r);
    r.completed = next;
    state.local.done[r.id] = next;
    saveLocal();
    post("/" + encodeURIComponent(r.id) + "/complete", { completed: next });
    notify(
      next ? t("resources.markedDoneToast") : t("resources.markedNotDoneToast"),
    );
    renderHeader();
    renderKpis();
    renderList();
    renderReco();
    renderProgress();
  }

  function loadAndRender() {
    return load()
      .then(function (d) {
        state.data = d;
        var wanted = null;
        try {
          wanted = new URLSearchParams(window.location.search).get("course");
        } catch (e) {}
        if (wanted) {
          var c = d.courses.filter(function (x) {
            return String(x.id) === wanted || x.code === wanted;
          })[0];
          if (c) state.course = c.code;
        }
        renderAll();
      })
      .catch(function (err) {
        window.api.showLoadError(err, loadAndRender);
      });
  }

  async function init() {
    var savedLang = readStore(CONFIG.langKey) === "ar" ? "ar" : "en";
    if (window.qaI18n && typeof window.qaI18n.init === "function") {
      i18n = await window.qaI18n.init(savedLang);
    }

    loadLocal();
    state.view = readStore(CONFIG.viewKey) === "list" ? "list" : "grid";

    document.addEventListener("click", function (e) {
      var o = e.target.closest("[data-open]");
      if (o) return openResource(o.getAttribute("data-open"));
      var s = e.target.closest("[data-save]");
      if (s) return toggleSaved(s.getAttribute("data-save"));
      var d = e.target.closest("[data-done]");
      if (d) return toggleDone(d.getAttribute("data-done"));
    });

    var tabs = $("typeTabs");
    if (tabs) {
      tabs.addEventListener("click", function (e) {
        var b = e.target.closest("[data-tab]");
        if (!b) return;
        state.tab = b.getAttribute("data-tab");
        renderTabs();
        renderList();
      });
    }

    var sel = $("courseSelect");
    if (sel) {
      sel.addEventListener("change", function () {
        state.course = sel.value;
        state.tab = "all";
        if (state.data) renderAll();
      });
    }

    var search = $("resSearch");
    if (search) {
      search.addEventListener("input", function () {
        if (state.data) renderList();
      });
    }
    var sort = $("sortSelect");
    if (sort) {
      sort.addEventListener("change", function () {
        if (state.data) renderList();
      });
    }

    var toggle = $("viewToggle");
    if (toggle) {
      toggle.addEventListener("click", function () {
        state.view = state.view === "list" ? "grid" : "list";
        writeStore(CONFIG.viewKey, state.view);
        if (state.data) renderList();
      });
    }

    window.addEventListener("qa:prefs", async function (e) {
      var nextLang = e && e.detail && e.detail.lang;
      if (!nextLang || !i18n || typeof i18n.setLang !== "function") return;
      var seq = ++prefsSeq;
      await i18n.setLang(nextLang);
      if (seq === prefsSeq && state.data) renderAll();
    });

    loadAndRender();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
