/* Smart QA - public/js/pages/professor-reports.js
   Reports: KPIs, report templates, generated-reports library (filters, download, retry, delete),
   report builder (type / course / term / format / sections), scheduled reports and
   accreditation readiness.

   Matches professor/reports.html (IDs: meta, scheduleBtn, newReport, kpis, templates, repFilter,
   typeFilter, statusFilter, repRows, tfoot, repType, repCourse, repTerm, repFormat, repSections,
   generate, schedCount, scheduled, readiness).

     GET    /api/professor/reports                     -> { reports, scheduled, readiness, courses, terms }
     POST   /api/professor/reports                     body { type, courseId, term, format, sections } -> { report }
     GET    /api/professor/reports/:id                 -> { report }          (polled while generating)
     GET    /api/professor/reports/:id/download
     DELETE /api/professor/reports/:id
     POST   /api/professor/reports/:id/retry           -> { report }
     POST   /api/professor/reports/schedules           body { type, courseId, term, format, sections, frequency } -> { schedule }
     DELETE /api/professor/reports/schedules/:id
   Report   = { id, title, type, course, term, generatedAt, format, status ('ready'|'generating'|'failed'), size? }
   Schedule = { id, title, type, course, format, frequency, nextRun }
   Readiness = [{ label, pct }]
   If the server is unreachable the page runs in demo mode (local sample data, CSV download).
*/
(function () {
  "use strict";

  var LANG_KEY = "qa-lang";
  var LOCALE_PATHS = {
    en: "/i18n/en.json",
    ar: "/i18n/ar.json",
  };

  var CONFIG = {
    base: "/api/professor/reports",
    pollMs: 3000,
    pollMax: 20,
    pageLimit: 50,
    demoGenDelayMs: 1800,
    demoRetryDelayMs: 1500,
    readiness: { goodMin: 80, warnMin: 60 },
  };

  var TYPES = {
    course: {
      fallbackLabel: "Course Quality",
      icon: "verified",
      fallbackDesc:
        "Workload, assessment quality and performance for one course.",
      fallbackSections: [
        "Executive summary",
        "Workload analysis",
        "Assessment quality",
        "Student performance",
        "Recommendations",
      ],
    },
    clo: {
      fallbackLabel: "CLO Alignment",
      icon: "checklist_rtl",
      fallbackDesc:
        "Which outcomes are taught and assessed, and where the gaps are.",
      fallbackSections: [
        "Learning outcomes",
        "Coverage gaps",
        "Assessment alignment",
        "Attainment by CLO",
      ],
    },
    exam: {
      fallbackLabel: "Exam Analysis",
      icon: "assignment_turned_in",
      fallbackDesc: "Item difficulty, discrimination and distractor analysis.",
      fallbackSections: [
        "Score distribution",
        "Item analysis",
        "Bloom balance",
        "Distractor analysis",
        "Quality flags",
      ],
    },
    risk: {
      fallbackLabel: "Student Risk",
      icon: "warning",
      fallbackDesc: "At-risk students, risk factors and interventions.",
      fallbackSections: [
        "At-risk students",
        "Risk factors",
        "Interventions",
        "Trends",
      ],
    },
    abet: {
      fallbackLabel: "ABET Summary",
      icon: "school",
      fallbackDesc:
        "Accreditation-ready summary with evidence and improvement actions.",
      fallbackSections: [
        "Student outcomes mapping",
        "Learning outcomes",
        "Continuous improvement",
        "Course summary",
      ],
    },
  };

  var FORMATS = {
    pdf: { fallbackLabel: "PDF", icon: "picture_as_pdf" },
    xlsx: { fallbackLabel: "Excel", icon: "table_view" },
    csv: { fallbackLabel: "CSV", icon: "csv" },
  };

  var FREQUENCY_KEYS = ["weekly", "monthly", "term"];

  var locales = {
    en: {
      types: {},
      formats: {},
      frequencies: {},
      statuses: {},
      messages: {},
      labels: {},
    },
    ar: {
      types: {},
      formats: {},
      frequencies: {},
      statuses: {},
      messages: {},
      labels: {},
    },
  };
  var localesPromise = null;

  var state = {
    reports: [],
    scheduled: [],
    readiness: [],
    courses: [],
    terms: [],
    demo: false,
    nextId: 500,
    polls: {},
    total: 0,
  };

  function $(id) {
    return document.getElementById(id);
  }

  var esc = window.qa.esc;
  var notify = window.qa.notify;
  var kpi = window.qa.kpi;

  function clearPoll(id) {
    if (state.polls[id]) {
      clearInterval(state.polls[id]);
      delete state.polls[id];
    }
  }

  function clearAllPolls() {
    Object.keys(state.polls).forEach(clearPoll);
  }

  function currentLang() {
    var attr = document.documentElement.getAttribute("lang");
    if (attr === "ar" || attr === "en") return attr;
    try {
      return localStorage.getItem(LANG_KEY) === "ar" ? "ar" : "en";
    } catch (e) {
      return "en";
    }
  }

  function loadLocales() {
    if (localesPromise) return localesPromise;
    localesPromise = Promise.all(
      ["en", "ar"].map(function (code) {
        return fetch(LOCALE_PATHS[code], { cache: "no-store" })
          .then(function (res) {
            return res.ok ? res.json() : {};
          })
          .then(function (data) {
            var d = (data && data.reports) || {};
            locales[code] = {
              types: d.types || {},
              formats: d.formats || {},
              frequencies: d.frequencies || {},
              statuses: d.statuses || {},
              messages: d.messages || {},
              labels: d.labels || {},
            };
          })
          .catch(function () {});
      }),
    );
    return localesPromise;
  }

  function lookupSection(section, key) {
    var lang = currentLang();
    var secCur = (locales[lang] && locales[lang][section]) || {};
    var secEn = (locales.en && locales.en[section]) || {};
    if (Object.prototype.hasOwnProperty.call(secCur, key)) return secCur[key];
    if (Object.prototype.hasOwnProperty.call(secEn, key)) return secEn[key];
    return null;
  }

  function formatTemplate(str, args) {
    if (!args || !args.length) return str;
    return str.replace(/\{(\d+)\}/g, function (_, idx) {
      var val = args[Number(idx)];
      return val != null ? String(val) : "";
    });
  }

  function msg(key, args) {
    var raw = lookupSection("messages", key);
    return formatTemplate(raw != null ? String(raw) : key, args);
  }

  function lbl(key, args) {
    var raw = lookupSection("labels", key);
    return formatTemplate(raw != null ? String(raw) : key, args);
  }

  function typeInfo(typeKey) {
    var key = typeKey && TYPES[typeKey] ? typeKey : "course";
    var meta = TYPES[key] || {
      fallbackLabel: key,
      icon: "description",
      fallbackDesc: "",
      fallbackSections: [],
    };
    var entry = lookupSection("types", key);
    var obj = entry && typeof entry === "object" ? entry : {};
    return {
      label: obj.label != null ? String(obj.label) : meta.fallbackLabel,
      desc: obj.desc != null ? String(obj.desc) : meta.fallbackDesc,
      sections: Array.isArray(obj.sections)
        ? obj.sections.map(String)
        : meta.fallbackSections,
      icon: meta.icon,
    };
  }

  function formatLabel(fmtKey) {
    var val = lookupSection("formats", fmtKey);
    if (val != null) return String(val);
    return (
      (FORMATS[fmtKey] && FORMATS[fmtKey].fallbackLabel) || String(fmtKey || "")
    );
  }

  function frequencyLabel(freqKey) {
    var val = lookupSection("frequencies", freqKey);
    return val != null ? String(val) : String(freqKey || "");
  }

  function formatDate(d) {
    if (!d) return "—";
    var date = new Date(d);
    if (isNaN(date.getTime())) return String(d);
    return date.toLocaleDateString(currentLang() === "ar" ? "ar" : "en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  }

  function courseName(id) {
    if (id === "all" || id == null || id === "") return lbl("allCourses");
    var c = state.courses.filter(function (x) {
      return String(x.id) === String(id);
    })[0];
    return c ? c.code : String(id);
  }

  function findReport(id) {
    return state.reports.filter(function (r) {
      return String(r.id) === String(id);
    })[0];
  }

  function sampleData() {
    function daysAgo(n) {
      var d = new Date();
      d.setDate(d.getDate() - n);
      return d.toISOString();
    }
    function daysAhead(n) {
      var d = new Date();
      d.setDate(d.getDate() + n);
      return d.toISOString();
    }
    return {
      courses: [
        { id: 1, code: "CS301", name: "Database Systems" },
        { id: 2, code: "CS350", name: "Software Engineering" },
      ],
      terms: ["Fall 2026", "Spring 2026", "Fall 2025"],
      reports: [
        {
          id: 1,
          title: "CS301 Course Quality Overview",
          type: "course",
          course: "CS301",
          term: "Fall 2026",
          generatedAt: daysAgo(2),
          format: "pdf",
          status: "ready",
        },
        {
          id: 2,
          title: "CLO Alignment Audit — CS301",
          type: "clo",
          course: "CS301",
          term: "Fall 2026",
          generatedAt: daysAgo(6),
          format: "xlsx",
          status: "ready",
        },
        {
          id: 3,
          title: "Midterm Exam Analysis — CS301",
          type: "exam",
          course: "CS301",
          term: "Fall 2026",
          generatedAt: daysAgo(12),
          format: "pdf",
          status: "ready",
        },
        {
          id: 4,
          title: "Student Risk Summary — CS350",
          type: "risk",
          course: "CS350",
          term: "Fall 2026",
          generatedAt: daysAgo(1),
          format: "csv",
          status: "failed",
        },
        {
          id: 5,
          title: "ABET Accreditation Summary",
          type: "abet",
          course: "All courses",
          term: "Spring 2026",
          generatedAt: daysAgo(90),
          format: "pdf",
          status: "ready",
        },
      ],
      scheduled: [
        {
          id: 1,
          title: "Weekly Student Risk Summary",
          type: "risk",
          course: "CS301",
          format: "pdf",
          frequency: "weekly",
          nextRun: daysAhead(3),
        },
        {
          id: 2,
          title: "End-of-term ABET Summary",
          type: "abet",
          course: "All courses",
          format: "pdf",
          frequency: "term",
          nextRun: daysAhead(60),
        },
      ],
      readiness: [
        { label: "CLO coverage mapped", pct: 88 },
        { label: "Assessments aligned to CLOs", pct: 74 },
        { label: "Evidence documents uploaded", pct: 61 },
        { label: "Improvement actions recorded", pct: 45 },
      ],
    };
  }

  function load() {
    return Promise.all([loadLocales(), window.api.request(CONFIG.base)])
      .then(function (results) {
        var d = results[1] || {};
        adopt(d);
        state.demo = false;
      })
      .catch(function (err) {
        if (err && err.message === "unauthorized") throw err;
        if (!(window.api && window.api.demoEnabled())) throw err;
        adopt(sampleData());
        state.demo = true;
        notify(msg("demoMode"));
      });
  }

  function adopt(d) {
    clearAllPolls();
    state.reports = d.reports || [];
    state.scheduled = d.scheduled || [];
    state.readiness = d.readiness || [];
    state.courses = d.courses || [];
    state.terms = d.terms || [];
    state.total = d.total != null ? d.total : state.reports.length;
    state.reports.forEach(function (r) {
      if (r.status === "generating") poll(r.id);
    });
  }

  function poll(id) {
    if (state.demo || state.polls[id]) return;
    var tries = 0;
    state.polls[id] = setInterval(function () {
      tries++;
      window.api
        .request(CONFIG.base + "/" + encodeURIComponent(id))
        .then(function (res) {
          var updated = res && (res.report || res);
          var r = findReport(id);
          if (r && updated && typeof updated === "object") {
            Object.keys(updated).forEach(function (k) {
              r[k] = updated[k];
            });
          }
          if (!r || r.status !== "generating" || tries >= CONFIG.pollMax) {
            clearPoll(id);
            if (r && r.status === "ready") {
              notify(msg("reportReadyTitle", [r.title]));
            }
          }
          renderAll();
        })
        .catch(function () {
          clearPoll(id);
        });
    }, CONFIG.pollMs);
  }

  function renderMeta() {
    var meta = $("meta");
    if (!meta) return;
    var ready = state.reports.filter(function (r) {
      return r.status === "ready";
    }).length;
    meta.textContent = lbl("metaSummary", [
      state.total,
      ready,
      state.scheduled.length,
    ]);
  }

  function renderKpis() {
    var el = $("kpis");
    if (!el) return;
    var ready = state.reports.filter(function (r) {
      return r.status === "ready";
    });
    var gen = state.reports.filter(function (r) {
      return r.status === "generating";
    }).length;
    var failed = state.reports.filter(function (r) {
      return r.status === "failed";
    }).length;
    var last = state.reports
      .filter(function (r) {
        return r.generatedAt && !isNaN(new Date(r.generatedAt).getTime());
      })
      .sort(function (a, b) {
        return new Date(a.generatedAt) - new Date(b.generatedAt);
      })
      .pop();
    var avgReady = state.readiness.length
      ? Math.round(
          state.readiness.reduce(function (s, x) {
            return s + (Number(x.pct) || 0);
          }, 0) / state.readiness.length,
        )
      : 0;

    el.innerHTML =
      kpi(
        "description",
        lbl("reportsKpi"),
        state.total,
        lbl("readyToDownload", [ready.length]),
        "",
      ) +
      kpi(
        "progress_activity",
        lbl("inProgressKpi"),
        gen,
        failed ? lbl("failedCount", [failed]) : lbl("noFailures"),
        failed ? "bad" : "",
      ) +
      kpi(
        "event_repeat",
        lbl("scheduledKpi"),
        state.scheduled.length,
        last
          ? lbl("lastReportDate", [formatDate(last.generatedAt)])
          : lbl("noReportsYet"),
        "",
      ) +
      kpi(
        "verified",
        lbl("accreditationReadiness"),
        avgReady + "%",
        lbl("avgAcrossCriteria"),
        avgReady < CONFIG.readiness.warnMin ? "warn" : "",
      );
  }

  function renderTemplates() {
    var el = $("templates");
    if (!el) return;
    el.innerHTML = Object.keys(TYPES)
      .map(function (k) {
        var t = typeInfo(k);
        return (
          '<button type="button" data-template="' +
          esc(k) +
          '" class="text-start p-4 rounded-xl bg-low hover:bg-high flex gap-3 transition-colors">' +
          '<span class="material-symbols-outlined text-sec" aria-hidden="true" style="font-size:28px">' +
          t.icon +
          "</span>" +
          '<span class="flex flex-col gap-0.5"><span class="font-semibold text-pri">' +
          esc(t.label) +
          "</span>" +
          '<span class="text-xs text-onv">' +
          esc(t.desc) +
          "</span></span></button>"
        );
      })
      .join("");
  }

  function statusBadge(s) {
    var styleMap = {
      ready: "bg-high text-pri",
      generating: "bg-high text-onv",
      failed: "bg-errc text-err",
    };
    var cls = styleMap[s] || "bg-high text-onv";
    var stText = lookupSection("statuses", s);
    return (
      '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold ' +
      cls +
      '">' +
      esc(stText != null ? String(stText) : s) +
      "</span>"
    );
  }

  function filtered() {
    var q = ($("repFilter") ? $("repFilter").value : "").trim().toLowerCase();
    var type = $("typeFilter") ? $("typeFilter").value : "";
    var st = $("statusFilter") ? $("statusFilter").value : "";
    return state.reports
      .filter(function (r) {
        if (type && r.type !== type) return false;
        if (st && r.status !== st) return false;
        if (
          q &&
          (r.title + " " + (r.course || "") + " " + (r.term || ""))
            .toLowerCase()
            .indexOf(q) < 0
        ) {
          return false;
        }
        return true;
      })
      .sort(function (a, b) {
        return new Date(b.generatedAt || 0) - new Date(a.generatedAt || 0);
      });
  }

  function renderTable() {
    var body = $("repRows");
    if (!body) return;
    var list = filtered();

    if (!list.length) {
      body.innerHTML =
        '<tr><td colspan="7" class="p-6 text-center text-onv">' +
        esc(msg("noReportsFound")) +
        "</td></tr>";
    } else {
      var dlLbl = esc(lbl("download"));
      var rtLbl = esc(lbl("retry"));
      var delLbl = esc(lbl("delete"));
      body.innerHTML = list
        .map(function (r) {
          var t = typeInfo(r.type);
          var fIcon =
            (FORMATS[r.format] && FORMATS[r.format].icon) || "description";
          var fLbl = formatLabel(r.format);
          var actions = "";
          if (r.status === "ready") {
            actions +=
              '<button type="button" data-dl="' +
              esc(r.id) +
              '" class="p-1.5 rounded-lg hover:bg-high" title="' +
              dlLbl +
              '" aria-label="' +
              dlLbl +
              '"><span class="material-symbols-outlined" aria-hidden="true">download</span></button>';
          }
          if (r.status === "failed") {
            actions +=
              '<button type="button" data-retry="' +
              esc(r.id) +
              '" class="p-1.5 rounded-lg hover:bg-high" title="' +
              rtLbl +
              '" aria-label="' +
              rtLbl +
              '"><span class="material-symbols-outlined" aria-hidden="true">refresh</span></button>';
          }
          actions +=
            '<button type="button" data-del="' +
            esc(r.id) +
            '" class="p-1.5 rounded-lg hover:bg-high text-err" title="' +
            delLbl +
            '" aria-label="' +
            delLbl +
            '"><span class="material-symbols-outlined" aria-hidden="true">delete</span></button>';

          return (
            '<tr class="hover:bg-low">' +
            '<td class="p-3"><div class="flex items-center gap-2"><span class="material-symbols-outlined text-sec" aria-hidden="true">' +
            t.icon +
            '</span><span class="font-semibold text-pri">' +
            esc(r.title) +
            "</span></div></td>" +
            '<td class="p-3">' +
            esc(t.label) +
            "</td>" +
            '<td class="p-3">' +
            esc(r.course || "—") +
            "</td>" +
            '<td class="p-3 whitespace-nowrap">' +
            esc(formatDate(r.generatedAt)) +
            "</td>" +
            '<td class="p-3"><span class="inline-flex items-center gap-1"><span class="material-symbols-outlined text-onv" aria-hidden="true" style="font-size:18px">' +
            fIcon +
            "</span>" +
            esc(fLbl) +
            "</span></td>" +
            '<td class="p-3">' +
            statusBadge(r.status) +
            "</td>" +
            '<td class="p-3"><div class="flex justify-end gap-1">' +
            actions +
            "</div></td></tr>"
          );
        })
        .join("");
    }
    var foot = $("tfoot");
    if (foot) {
      foot.textContent = lbl("showingReports", [list.length, state.total]);
    }
    renderMore();
  }

  function renderMore() {
    var foot = $("tfoot");
    if (!foot) return;
    var oldBtn = foot.querySelector("[data-load-more]");
    if (oldBtn) oldBtn.remove();
    if (state.reports.length >= state.total) return;

    var btn = document.createElement("button");
    btn.type = "button";
    btn.setAttribute("data-load-more", "1");
    btn.className =
      "ms-3 px-3 py-1 rounded-lg bg-high text-pri text-xs font-semibold hover:opacity-80";
    btn.textContent = lbl("loadMore");
    btn.addEventListener("click", loadMore);
    foot.appendChild(btn);
  }

  function loadMore() {
    window.api
      .request(
        CONFIG.base +
          "?limit=" +
          CONFIG.pageLimit +
          "&offset=" +
          state.reports.length,
      )
      .then(function (d) {
        state.reports = state.reports.concat((d && d.reports) || []);
        state.total = d && d.total != null ? d.total : state.reports.length;
        renderAll();
      })
      .catch(function () {
        notify(msg("loadMoreFailed"));
      });
  }

  function renderBuilderOptions() {
    var course = $("repCourse");
    if (course) {
      var prevCourse = course.value;
      course.innerHTML =
        '<option value="all">' +
        esc(lbl("allCourses")) +
        "</option>" +
        state.courses
          .map(function (c) {
            return (
              '<option value="' +
              esc(c.id) +
              '">' +
              esc(c.code + " — " + c.name) +
              "</option>"
            );
          })
          .join("");
      if (prevCourse) course.value = prevCourse;
    }
    var term = $("repTerm");
    if (term) {
      var prevTerm = term.value;
      term.innerHTML =
        '<option value="">' +
        esc(lbl("allTerms")) +
        "</option>" +
        state.terms
          .map(function (t) {
            return '<option value="' + esc(t) + '">' + esc(t) + "</option>";
          })
          .join("");
      if (prevTerm && state.terms.indexOf(prevTerm) >= 0) {
        term.value = prevTerm;
      }
    }
  }

  function renderSections(preserveSelection) {
    var el = $("repSections");
    if (!el) return;
    var unchecked = {};
    if (preserveSelection) {
      Array.prototype.forEach.call(
        el.querySelectorAll("[data-section]"),
        function (cb) {
          if (!cb.checked) unchecked[cb.getAttribute("data-section")] = true;
        },
      );
    }
    var type = $("repType") ? $("repType").value : "course";
    var list = typeInfo(type).sections;
    var keys = (TYPES[type] || TYPES.course).fallbackSections;
    el.innerHTML =
      '<div class="text-xs font-semibold text-onv">' +
      esc(lbl("includeSections")) +
      "</div>" +
      list
        .map(function (s, i) {
          var key = keys[i];
          var isChecked = !unchecked[key];
          return (
            '<label class="flex items-center gap-2 cursor-pointer"><input type="checkbox" data-section="' +
            esc(key) +
            '" class="w-4 h-4 accent-[rgb(var(--sec))]"' +
            (isChecked ? " checked" : "") +
            "/>" +
            "<span>" +
            esc(s) +
            "</span></label>"
          );
        })
        .join("");
  }

  function renderScheduled() {
    var count = $("schedCount");
    if (count) count.textContent = state.scheduled.length;
    var el = $("scheduled");
    if (!el) return;
    if (!state.scheduled.length) {
      el.innerHTML =
        '<p class="text-sm text-onv">' +
        esc(msg("noScheduledReports")) +
        "</p>";
      return;
    }

    var rmLbl = esc(lbl("removeSchedule"));
    el.innerHTML = state.scheduled
      .map(function (s) {
        return (
          '<div class="flex items-center gap-2 p-3 rounded-lg bg-low text-sm">' +
          '<span class="material-symbols-outlined text-sec" aria-hidden="true">event_repeat</span>' +
          '<div class="flex-1 min-w-0"><div class="font-semibold text-pri truncate">' +
          esc(s.title) +
          "</div>" +
          '<div class="text-[11px] text-onv">' +
          esc(frequencyLabel(s.frequency)) +
          " · " +
          esc(formatLabel(s.format)) +
          " · " +
          esc(lbl("nextRunPrefix", [formatDate(s.nextRun)])) +
          "</div></div>" +
          '<button type="button" data-unsched="' +
          esc(s.id) +
          '" class="p-1.5 rounded-lg hover:bg-high text-err" title="' +
          rmLbl +
          '" aria-label="' +
          rmLbl +
          '"><span class="material-symbols-outlined" aria-hidden="true">close</span></button></div>'
        );
      })
      .join("");
  }

  function renderReadiness() {
    var el = $("readiness");
    if (!el) return;
    if (!state.readiness.length) {
      el.innerHTML =
        '<p class="text-sm text-onv">' + esc(msg("noReadinessData")) + "</p>";
      return;
    }
    el.innerHTML = state.readiness
      .map(function (x) {
        var pct = Number(x.pct) || 0;
        var bar =
          pct >= CONFIG.readiness.goodMin
            ? "bg-sec"
            : pct >= CONFIG.readiness.warnMin
              ? "bg-acc"
              : "bg-err";
        return (
          '<div><div class="flex justify-between text-xs font-semibold mb-1"><span class="text-pri">' +
          esc(x.label) +
          '</span><span class="text-onv">' +
          esc(pct) +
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
    renderMeta();
    renderKpis();
    renderTable();
    renderScheduled();
    renderReadiness();
  }

  function builderConfig() {
    var type = $("repType") ? $("repType").value : "course";
    var sections = Array.prototype.slice
      .call(document.querySelectorAll("#repSections [data-section]"))
      .filter(function (c) {
        return c.checked;
      })
      .map(function (c) {
        return c.getAttribute("data-section");
      });
    return {
      type: type,
      courseId: $("repCourse") ? $("repCourse").value : "all",
      term: $("repTerm") ? $("repTerm").value : "",
      format: $("repFormat") ? $("repFormat").value : "pdf",
      sections: sections,
    };
  }

  function titleFor(cfg) {
    var t = typeInfo(cfg.type);
    var base =
      t.label +
      (cfg.courseId && cfg.courseId !== "all"
        ? " — " + courseName(cfg.courseId)
        : " — " + lbl("allCourses"));
    return cfg.term ? base + " (" + cfg.term + ")" : base;
  }

  function generate() {
    var cfg = builderConfig();
    if (!cfg.sections.length) {
      notify(msg("selectOneSection"));
      return;
    }

    var btn = $("generate");
    if (btn) btn.disabled = true;

    if (state.demo) {
      var rep = {
        id: state.nextId++,
        title: titleFor(cfg),
        type: cfg.type,
        course: courseName(cfg.courseId),
        term: cfg.term,
        generatedAt: new Date().toISOString(),
        format: cfg.format,
        status: "generating",
        sections: cfg.sections,
      };
      state.reports.unshift(rep);
      state.total++;
      renderAll();
      notify(msg("generatingReport"));
      setTimeout(function () {
        rep.status = "ready";
        if (btn) btn.disabled = false;
        renderAll();
        notify(msg("reportReadyTitle", [rep.title]));
      }, CONFIG.demoGenDelayMs);
      return;
    }

    window.api
      .request(CONFIG.base, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cfg),
      })
      .then(function (res) {
        var rep = res && (res.report || res);
        if (!rep) return;
        state.reports.unshift(rep);
        state.total++;
        if (rep.status === "generating") poll(rep.id);
        notify(
          rep.status === "ready" ? msg("reportReady") : msg("generatingReport"),
        );
      })
      .catch(function (err) {
        notify((err && err.message) || msg("generateFailed"));
      })
      .then(function () {
        if (btn) btn.disabled = false;
        renderAll();
      });
  }

  function saveBlob(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1000);
  }

  function safeExt(fmt) {
    var clean = String(fmt || "bin")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
    return clean || "bin";
  }

  function download(id) {
    var r = findReport(id);
    if (!r) return;

    if (state.demo) {
      var lines = [
        "Report," + JSON.stringify(r.title),
        "Course," + JSON.stringify(r.course || ""),
        "Term," + JSON.stringify(r.term || ""),
        "Generated," + JSON.stringify(r.generatedAt || ""),
        "",
        "Section",
      ].concat(
        (r.sections || typeInfo(r.type).sections).map(function (s) {
          return JSON.stringify(s);
        }),
      );
      saveBlob(
        new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" }),
        r.title.replace(/[^\p{L}\p{N}\-]+/gu, "_") + ".csv",
      );
      notify(msg("demoCsvDownloaded"));
      return;
    }

    window.api
      .download(
        CONFIG.base + "/" + encodeURIComponent(id) + "/download",
        r.title.replace(/[^\p{L}\p{N}\-]+/gu, "_") + "." + safeExt(r.format),
      )
      .catch(function (err) {
        if (err && err.status === 422 && r.format === "pdf") {
          window.open(
            CONFIG.base + "/" + encodeURIComponent(id) + "/print",
            "_blank",
          );
          return;
        }
        notify(msg("downloadFailed"));
      });
  }

  function retry(id) {
    var r = findReport(id);
    if (!r) return;
    if (state.demo) {
      r.status = "generating";
      renderAll();
      setTimeout(function () {
        r.status = "ready";
        r.generatedAt = new Date().toISOString();
        renderAll();
        notify(msg("reportReadyTitle", [r.title]));
      }, CONFIG.demoRetryDelayMs);
      return;
    }
    window.api
      .request(CONFIG.base + "/" + encodeURIComponent(id) + "/retry", {
        method: "POST",
      })
      .then(function (res) {
        var u = res && (res.report || res);
        if (u && typeof u === "object") {
          Object.keys(u).forEach(function (k) {
            r[k] = u[k];
          });
        }
        if (r.status === "generating") poll(r.id);
      })
      .catch(function () {
        notify(msg("retryFailed"));
      })
      .then(renderAll);
  }

  function remove(id) {
    var r = findReport(id);
    if (!r || !window.confirm(msg("confirmDelete", [r.title]))) return;
    var done = function () {
      clearPoll(id);
      state.reports = state.reports.filter(function (x) {
        return String(x.id) !== String(id);
      });
      if (state.total > 0) state.total--;
      renderAll();
      notify(msg("reportDeleted"));
    };
    if (state.demo) return done();
    window.api
      .request(CONFIG.base + "/" + encodeURIComponent(id), {
        method: "DELETE",
      })
      .then(done)
      .catch(function () {
        notify(msg("deleteFailed"));
      });
  }

  function removeSchedule(id) {
    var done = function () {
      state.scheduled = state.scheduled.filter(function (x) {
        return String(x.id) !== String(id);
      });
      renderAll();
      notify(msg("scheduleRemoved"));
    };
    if (state.demo) return done();
    window.api
      .request(CONFIG.base + "/schedules/" + encodeURIComponent(id), {
        method: "DELETE",
      })
      .then(done)
      .catch(function () {
        notify(msg("removeScheduleFailed"));
      });
  }

  function nextRunFor(freq) {
    var d = new Date();
    if (freq === "weekly") d.setDate(d.getDate() + 7);
    else if (freq === "monthly") d.setMonth(d.getMonth() + 1);
    else d.setMonth(d.getMonth() + 3);
    return d.toISOString();
  }

  function openScheduleModal() {
    var cfg = builderConfig();
    if (!cfg.sections.length) {
      notify(msg("selectSectionForSchedule"));
      return;
    }

    var wrap = document.createElement("div");
    wrap.className =
      "fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4";
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-modal", "true");
    wrap.innerHTML =
      '<div class="bg-card rounded-xl w-full max-w-md p-6 flex flex-col gap-3 shadow-xl">' +
      '<div class="flex justify-between items-center"><h3 class="text-lg font-semibold text-pri">' +
      esc(lbl("scheduleReportTitle")) +
      "</h3>" +
      '<button type="button" data-x class="p-1 rounded-lg hover:bg-high" aria-label="' +
      esc(lbl("close")) +
      '"><span class="material-symbols-outlined" aria-hidden="true">close</span></button></div>' +
      '<p class="text-sm text-onv">' +
      esc(titleFor(cfg)) +
      " · " +
      esc(formatLabel(cfg.format)) +
      "</p>" +
      '<select data-freq class="bg-low rounded-lg px-3 py-2 text-sm font-semibold focus:outline-none">' +
      FREQUENCY_KEYS.map(function (k) {
        return (
          '<option value="' + k + '">' + esc(frequencyLabel(k)) + "</option>"
        );
      }).join("") +
      "</select>" +
      '<div class="flex justify-end gap-2 pt-2"><button type="button" data-x class="px-4 py-2 rounded-lg bg-high text-pri text-sm font-semibold hover:opacity-80">' +
      esc(lbl("cancel")) +
      "</button>" +
      '<button type="button" data-ok class="px-4 py-2 rounded-lg bg-pri text-onpri text-sm font-semibold hover:opacity-90">' +
      esc(lbl("schedule")) +
      "</button></div></div>";
    document.body.appendChild(wrap);

    function close() {
      wrap.remove();
      document.removeEventListener("keydown", onKey);
    }
    function onKey(e) {
      if (e.key === "Escape") close();
    }
    document.addEventListener("keydown", onKey);

    wrap.addEventListener("click", function (e) {
      if (e.target === wrap || e.target.closest("[data-x]")) return close();
      if (!e.target.closest("[data-ok]")) return;

      var freq = wrap.querySelector("[data-freq]").value;
      var sched = {
        title: frequencyLabel(freq) + " " + titleFor(cfg),
        type: cfg.type,
        course: courseName(cfg.courseId),
        format: cfg.format,
        frequency: freq,
        nextRun: nextRunFor(freq),
      };

      var added = function (s) {
        state.scheduled.push(s);
        renderAll();
        notify(msg("reportScheduled"));
        close();
      };
      if (state.demo) {
        sched.id = state.nextId++;
        return added(sched);
      }

      var payload = Object.assign({}, cfg, { frequency: freq });
      window.api
        .request(CONFIG.base + "/schedules", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })
        .then(function (res) {
          added((res && (res.schedule || res)) || sched);
        })
        .catch(function () {
          notify(msg("scheduleFailed"));
        });
    });
    wrap.querySelector("[data-freq]").focus();
  }

  function init() {
    var tpl = $("templates");
    if (tpl) {
      tpl.addEventListener("click", function (e) {
        var b = e.target.closest("[data-template]");
        if (!b) return;
        var type = $("repType");
        if (type) {
          type.value = b.getAttribute("data-template");
          renderSections(false);
          type.scrollIntoView({ behavior: "smooth", block: "center" });
          type.focus();
        }
      });
    }

    var rows = $("repRows");
    if (rows) {
      rows.addEventListener("click", function (e) {
        var dl = e.target.closest("[data-dl]");
        if (dl) return download(dl.getAttribute("data-dl"));
        var rt = e.target.closest("[data-retry]");
        if (rt) return retry(rt.getAttribute("data-retry"));
        var dx = e.target.closest("[data-del]");
        if (dx) return remove(dx.getAttribute("data-del"));
      });
    }

    var sch = $("scheduled");
    if (sch) {
      sch.addEventListener("click", function (e) {
        var b = e.target.closest("[data-unsched]");
        if (b) removeSchedule(b.getAttribute("data-unsched"));
      });
    }

    ["repFilter"].forEach(function (id) {
      var el = $(id);
      if (el) el.addEventListener("input", renderTable);
    });
    ["typeFilter", "statusFilter"].forEach(function (id) {
      var el = $(id);
      if (el) el.addEventListener("change", renderTable);
    });

    var type = $("repType");
    if (type) {
      type.addEventListener("change", function () {
        renderSections(false);
      });
    }

    var gen = $("generate");
    if (gen) gen.addEventListener("click", generate);

    var nr = $("newReport");
    if (nr) {
      nr.addEventListener("click", function () {
        var t = $("repType");
        if (t) {
          t.scrollIntoView({ behavior: "smooth", block: "center" });
          t.focus();
        }
      });
    }

    var sb = $("scheduleBtn");
    if (sb) sb.addEventListener("click", openScheduleModal);

    window.addEventListener("qa:prefs", function () {
      loadLocales().then(function () {
        renderSections(true);
        renderTemplates();
        renderBuilderOptions();
        renderAll();
      });
    });

    window.addEventListener("beforeunload", clearAllPolls);

    renderSections(false);
    renderTemplates();
    load()
      .then(function () {
        renderBuilderOptions();
        renderAll();
      })
      .catch(function (err) {
        window.api.showLoadError(err);
      });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
