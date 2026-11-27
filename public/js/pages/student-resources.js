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
    tokenKey: "qa-token",
    viewKey: "qa-resources-view",
    stateKey: "qa-resources-state",
    recentMax: 5,
    useSampleOnError: !!(window.api && window.api.demoEnabled()),
  };

  var TYPES = {
    slides: { label: "Slides", icon: "co_present", color: "sec" },
    video: { label: "Video", icon: "play_circle", color: "err" },
    document: { label: "Document", icon: "description", color: "emerald-500" },
    link: { label: "Link", icon: "link", color: "violet-500" },
    exam: {
      label: "Past Exam",
      icon: "assignment_turned_in",
      color: "amber-400",
    },
  };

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

  function readStore(key) {
    try {
      return localStorage.getItem(key) || sessionStorage.getItem(key);
    } catch (e) {
      return null;
    }
  }
  function writeStore(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch (e) {}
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
        recent: p.recent || [],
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
        if (!state.demo) notify("Demo mode: server not reachable.");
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
      )
        return false;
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
    if (r.week) parts.push("Week " + r.week);
    if (r.duration) parts.push(r.duration + " min");
    if (r.size) parts.push(r.size);
    return parts.join(" · ");
  }

  function renderHeader() {
    var sel = $("courseSelect");
    if (sel) {
      sel.innerHTML =
        '<option value="all">All courses</option>' +
        state.data.courses
          .map(function (c) {
            return (
              '<option value="' +
              esc(c.code) +
              '"' +
              (c.code === state.course ? " selected" : "") +
              ">" +
              esc(c.code + " — " + c.name) +
              "</option>"
            );
          })
          .join("");
    }
    var list = state.data.resources.filter(inCourse);
    var done = list.filter(isDone).length;
    var m = $("meta");
    if (m)
      m.textContent =
        list.length +
        " resources · " +
        done +
        " completed · " +
        list.filter(isSaved).length +
        " saved";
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

    el.innerHTML =
      kpi(
        "library_books",
        "Resources",
        list.length,
        state.data.courses.length + " courses",
        "",
      ) +
      kpi(
        "task_alt",
        "Completed",
        pct + "%",
        done + " of " + list.length,
        pct >= 70 ? "good" : "",
      ) +
      kpi(
        "bookmark",
        "Saved",
        list.filter(isSaved).length,
        "For quick access",
        "",
      ) +
      kpi(
        "fiber_new",
        "New this week",
        fresh,
        "Added in the last 7 days",
        fresh ? "good" : "",
      );
  }

  function renderTabs() {
    var el = $("typeTabs");
    if (!el) return;
    var base = state.data.resources.filter(inCourse);
    var tabs = [{ key: "all", label: "All", count: base.length }].concat(
      Object.keys(TYPES).map(function (k) {
        return {
          key: k,
          label: TYPES[k].label,
          count: base.filter(function (r) {
            return r.type === k;
          }).length,
        };
      }),
    );
    el.innerHTML = tabs
      .map(function (t) {
        var on = state.tab === t.key;
        return (
          '<button data-tab="' +
          t.key +
          '" class="px-3 py-1.5 rounded-lg text-sm font-semibold ' +
          (on ? "bg-pri text-onpri" : "bg-low text-onv hover:bg-high") +
          '">' +
          esc(t.label) +
          ' <span class="text-[11px] opacity-75">' +
          t.count +
          "</span></button>"
        );
      })
      .join("");
  }

  function applyView() {
    var el = $("resList");
    if (el)
      el.className =
        state.view === "list"
          ? "grid grid-cols-1 gap-3"
          : "grid grid-cols-1 md:grid-cols-2 gap-3";
    var ic = $("viewIc");
    if (ic) ic.textContent = state.view === "list" ? "grid_view" : "view_list";
    var tx = $("viewTxt");
    if (tx) tx.textContent = state.view === "list" ? "Grid View" : "List View";
  }

  function renderList() {
    var el = $("resList");
    if (!el) return;
    var list = visible();
    applyView();

    if (!list.length) {
      el.innerHTML =
        '<div class="col-span-full p-8 text-center text-onv text-sm">No resources match your filters.</div>';
    } else {
      el.innerHTML = list
        .map(function (r) {
          var t = TYPES[r.type];
          var saved = isSaved(r),
            done = isDone(r);
          return (
            '<article class="p-4 rounded-xl bg-low flex flex-col gap-3">' +
            '<div class="flex items-start gap-3"><span class="w-11 h-11 rounded-xl bg-high flex items-center justify-center shrink-0 text-' +
            t.color +
            '"><span class="material-symbols-outlined">' +
            t.icon +
            "</span></span>" +
            '<div class="min-w-0 flex-1"><div class="text-[11px] font-semibold text-onv">' +
            esc(r.course) +
            " · " +
            esc(t.label) +
            "</div>" +
            '<h3 class="font-semibold text-pri truncate" title="' +
            esc(r.title) +
            '">' +
            esc(r.title) +
            "</h3>" +
            (meta(r)
              ? '<div class="text-[11px] text-onv">' + esc(meta(r)) + "</div>"
              : "") +
            "</div>" +
            (done
              ? '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-100 text-emerald-900">Done</span>'
              : "") +
            "</div>" +
            (r.description
              ? '<p class="text-xs text-onv">' + esc(r.description) + "</p>"
              : "") +
            '<div class="flex items-center justify-between gap-2"><span class="text-[11px] text-onv inline-flex items-center gap-1"><span class="material-symbols-outlined" style="font-size:16px">visibility</span>' +
            r.views +
            (r.addedAt ? " · " + formatDate(r.addedAt) : "") +
            "</span>" +
            '<div class="flex gap-1">' +
            '<button data-done="' +
            esc(r.id) +
            '" class="p-1.5 rounded-lg hover:bg-high ' +
            (done ? "text-emerald-600" : "") +
            '" title="' +
            (done ? "Mark as not done" : "Mark as done") +
            '" aria-label="Toggle done"><span class="material-symbols-outlined">' +
            (done ? "check_circle" : "radio_button_unchecked") +
            "</span></button>" +
            '<button data-save="' +
            esc(r.id) +
            '" class="p-1.5 rounded-lg hover:bg-high ' +
            (saved ? "text-sec" : "") +
            '" title="' +
            (saved ? "Remove from saved" : "Save") +
            '" aria-label="Toggle saved"><span class="material-symbols-outlined">' +
            (saved ? "bookmark_added" : "bookmark") +
            "</span></button>" +
            '<button data-open="' +
            esc(r.id) +
            '" class="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-pri text-onpri text-sm font-semibold hover:opacity-90"><span class="material-symbols-outlined" style="font-size:18px">' +
            (r.type === "video" ? "play_arrow" : "open_in_new") +
            "</span>Open</button>" +
            "</div></div></article>"
          );
        })
        .join("");
    }
    var foot = $("tfoot");
    if (foot)
      foot.textContent =
        "Showing " +
        list.length +
        " of " +
        state.data.resources.filter(inCourse).length +
        " resources";
    var sub = $("librarySub");
    if (sub)
      sub.textContent =
        state.course === "all"
          ? "Materials from all your courses"
          : "Materials for " + state.course;
  }

  function miniRow(r, extra) {
    var t = TYPES[r.type];
    return (
      '<button data-open="' +
      esc(r.id) +
      '" class="w-full text-start flex items-center gap-2 p-3 rounded-lg bg-low hover:bg-high text-sm transition-colors">' +
      '<span class="material-symbols-outlined text-' +
      t.color +
      '">' +
      t.icon +
      "</span>" +
      '<span class="flex-1 min-w-0"><span class="block font-semibold text-pri truncate">' +
      esc(r.title) +
      "</span>" +
      '<span class="block text-[11px] text-onv">' +
      esc(r.course) +
      (extra ? " · " + extra : "") +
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
            return miniRow(r, TYPES[r.type].label);
          })
          .join("")
      : '<p class="text-sm text-onv">Tap the bookmark on a resource to save it here.</p>';
  }

  function renderRecent() {
    var el = $("recent");
    if (!el) return;
    var list = recentList();
    el.innerHTML = list.length
      ? list
          .map(function (r) {
            return miniRow(r, TYPES[r.type].label);
          })
          .join("")
      : '<p class="text-sm text-onv">Resources you open will appear here.</p>';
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
          ? "Practicing with a past exam is one of the fastest ways to find weak topics in " +
            pick.course +
            "."
          : "Newest material you have not finished in " +
            pick.course +
            ". A short session today keeps you ahead.";
    } else {
      title = "All resources completed";
      text = "Great work! Check back when your instructors add new material.";
    }
    el.innerHTML =
      '<div class="flex justify-between text-[11px]"><span class="px-2 py-0.5 rounded-full bg-white/15 font-semibold">Recommended for you</span>' +
      '<span class="material-symbols-outlined">auto_awesome</span></div>' +
      '<div class="text-lg font-semibold">' +
      esc(title) +
      "</div>" +
      '<p class="text-sm text-slate-300">' +
      esc(text) +
      "</p>" +
      (pick
        ? '<button data-open="' +
          esc(pick.id) +
          '" class="self-start px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-sm font-semibold">Open now</button>'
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
        return {
          value: n,
          color: TYPES[k].color,
          title: TYPES[k].label + ": " + n,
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
                esc(TYPES[k].label) +
                '</span><span class="font-semibold text-pri">' +
                n +
                "</span></div>"
              );
            })
            .join("")
        : '<p class="text-sm text-onv">No resources.</p>';
    }
  }

  function renderProgress() {
    var el = $("progressBars");
    if (!el) return;
    var courses = state.data.courses.filter(function (c) {
      return state.course === "all" || c.code === state.course;
    });
    if (!courses.length) {
      el.innerHTML = '<p class="text-sm text-onv">No courses.</p>';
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
          done +
          "/" +
          list.length +
          " · " +
          pct +
          "%</span></div>" +
          '<div class="h-2 rounded-full bg-high overflow-hidden"><div class="h-full rounded-full ' +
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

    state.local.recent = [r.id]
      .concat(
        state.local.recent.filter(function (x) {
          return String(x) !== String(r.id);
        }),
      )
      .slice(0, 20);
    saveLocal();
    post("/" + encodeURIComponent(r.id) + "/view");

    if (r.url) window.open(r.url, "_blank", "noopener");
    else if (state.demo)
      notify('Demo mode: "' + r.title + '" has no file to open.');
    else {
      window.api.student.resourceDownload(r.id, r.title).catch(function (err) {
        if (err && err.status === 404) notify("This file is not available.");
        else if (!err || err.message !== "unauthorized")
          notify("Could not download the file.");
      });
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
    notify(next ? "Saved." : "Removed from saved.");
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
    notify(next ? "Marked as done." : "Marked as not done.");
    renderHeader();
    renderKpis();
    renderList();
    renderReco();
    renderProgress();
  }

  function init() {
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
    if (tabs)
      tabs.addEventListener("click", function (e) {
        var b = e.target.closest("[data-tab]");
        if (!b) return;
        state.tab = b.getAttribute("data-tab");
        renderTabs();
        renderList();
      });

    var sel = $("courseSelect");
    if (sel)
      sel.addEventListener("change", function () {
        state.course = sel.value;
        state.tab = "all";
        if (state.data) renderAll();
      });

    var search = $("resSearch");
    if (search)
      search.addEventListener("input", function () {
        if (state.data) renderList();
      });
    var sort = $("sortSelect");
    if (sort)
      sort.addEventListener("change", function () {
        if (state.data) renderList();
      });

    var toggle = $("viewToggle");
    if (toggle)
      toggle.addEventListener("click", function () {
        state.view = state.view === "list" ? "grid" : "list";
        writeStore(CONFIG.viewKey, state.view);
        if (state.data) renderList();
      });

    load()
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
        window.api.showLoadError(err);
      });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
