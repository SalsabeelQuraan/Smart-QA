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

  var CONFIG = {
    base: "/api/professor/reports",
    pollMs: 3000,
    pollMax: 20,
  };

  var TYPES = {
    course: {
      label: "Course Quality",
      icon: "verified",
      desc: "Workload, assessment quality and performance for one course.",
      sections: [
        "Executive summary",
        "Workload analysis",
        "Assessment quality",
        "Student performance",
        "Recommendations",
      ],
    },
    clo: {
      label: "CLO Alignment",
      icon: "checklist_rtl",
      desc: "Which outcomes are taught and assessed, and where the gaps are.",
      sections: [
        "Learning outcomes",
        "Coverage gaps",
        "Assessment alignment",
        "Attainment by CLO",
      ],
    },
    exam: {
      label: "Exam Analysis",
      icon: "assignment_turned_in",
      desc: "Item difficulty, discrimination and distractor analysis.",
      sections: [
        "Score distribution",
        "Item analysis",
        "Bloom balance",
        "Distractor analysis",
        "Quality flags",
      ],
    },
    risk: {
      label: "Student Risk",
      icon: "warning",
      desc: "At-risk students, risk factors and interventions.",
      sections: ["At-risk students", "Risk factors", "Interventions", "Trends"],
    },
    abet: {
      label: "ABET Summary",
      icon: "school",
      desc: "Accreditation-ready summary with evidence and improvement actions.",
      sections: [
        "Student outcomes mapping",
        "Learning outcomes",
        "Continuous improvement",
        "Course summary",
      ],
    },
  };

  var FORMATS = {
    pdf: { label: "PDF", icon: "picture_as_pdf" },
    xlsx: { label: "Excel", icon: "table_view" },
    csv: { label: "CSV", icon: "csv" },
  };
  var FREQUENCIES = {
    weekly: "Every week",
    monthly: "Every month",
    term: "End of term",
  };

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

  function request(url, opts) {
    opts = opts || {};
    return window.api.request(url, {
      method: opts.method,
      body: opts.body,
      headers: opts.headers,
    });
  }
  function formatDate(d) {
    if (!d) return "—";
    var date = new Date(d);
    if (isNaN(date.getTime())) return esc(d);
    return date.toLocaleDateString(
      document.documentElement.lang === "ar" ? "ar" : "en-GB",
      { day: "2-digit", month: "short", year: "numeric" },
    );
  }

  function courseName(id) {
    if (id === "all" || id == null || id === "") return "All courses";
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
    return request(CONFIG.base)
      .then(function (d) {
        adopt(d);
        state.demo = false;
      })
      .catch(function (err) {
        if (err && err.message === "unauthorized") throw err;
        if (!(window.api && window.api.demoEnabled())) throw err;
        adopt(sampleData());
        state.demo = true;
        notify("Demo mode: server not reachable.");
      });
  }

  function adopt(d) {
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
      request(CONFIG.base + "/" + encodeURIComponent(id))
        .then(function (res) {
          var updated = res.report || res;
          var r = findReport(id);
          if (r && updated)
            Object.keys(updated).forEach(function (k) {
              r[k] = updated[k];
            });
          if (!r || r.status !== "generating" || tries >= CONFIG.pollMax) {
            clearInterval(state.polls[id]);
            delete state.polls[id];
            if (r && r.status === "ready") notify("Report ready: " + r.title);
          }
          renderAll();
        })
        .catch(function () {
          clearInterval(state.polls[id]);
          delete state.polls[id];
        });
    }, CONFIG.pollMs);
  }

  function renderMeta() {
    var meta = $("meta");
    if (!meta) return;
    var ready = state.reports.filter(function (r) {
      return r.status === "ready";
    }).length;
    meta.textContent =
      state.total +
      " reports · " +
      ready +
      " ready · " +
      state.scheduled.length +
      " scheduled";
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
      .map(function (r) {
        return r.generatedAt;
      })
      .filter(Boolean)
      .sort()
      .pop();
    var avgReady = state.readiness.length
      ? Math.round(
          state.readiness.reduce(function (s, x) {
            return s + x.pct;
          }, 0) / state.readiness.length,
        )
      : 0;

    el.innerHTML =
      kpi(
        "description",
        "Reports",
        state.total,
        ready.length + " ready to download",
        "",
      ) +
      kpi(
        "progress_activity",
        "In progress",
        gen,
        failed ? failed + " failed" : "No failures",
        failed ? "bad" : "",
      ) +
      kpi(
        "event_repeat",
        "Scheduled",
        state.scheduled.length,
        last ? "Last report " + formatDate(last) : "No reports yet",
        "",
      ) +
      kpi(
        "verified",
        "Accreditation readiness",
        avgReady + "%",
        "Average across criteria",
        avgReady < 60 ? "warn" : "",
      );
  }

  function renderTemplates() {
    var el = $("templates");
    if (!el) return;
    el.innerHTML = Object.keys(TYPES)
      .map(function (k) {
        var t = TYPES[k];
        return (
          '<button data-template="' +
          k +
          '" class="text-start p-4 rounded-xl bg-low hover:bg-high flex gap-3 transition-colors">' +
          '<span class="material-symbols-outlined text-sec" style="font-size:28px">' +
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
    var map = {
      ready: ["bg-emerald-100 text-emerald-900", "Ready"],
      generating: ["bg-amber-100 text-amber-900", "Generating…"],
      failed: ["bg-errc text-err", "Failed"],
    };
    var m = map[s] || ["bg-high text-onv", esc(s)];
    return (
      '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold ' +
      m[0] +
      '">' +
      m[1] +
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
        )
          return false;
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
        '<tr><td colspan="7" class="p-6 text-center text-onv">No reports found.</td></tr>';
    } else {
      body.innerHTML = list
        .map(function (r) {
          var t = TYPES[r.type] || { label: r.type, icon: "description" };
          var f = FORMATS[r.format] || {
            label: String(r.format || "").toUpperCase(),
            icon: "description",
          };
          var actions = "";
          if (r.status === "ready")
            actions +=
              '<button data-dl="' +
              esc(r.id) +
              '" class="p-1.5 rounded-lg hover:bg-high" title="Download" aria-label="Download"><span class="material-symbols-outlined">download</span></button>';
          if (r.status === "failed")
            actions +=
              '<button data-retry="' +
              esc(r.id) +
              '" class="p-1.5 rounded-lg hover:bg-high" title="Retry" aria-label="Retry"><span class="material-symbols-outlined">refresh</span></button>';
          actions +=
            '<button data-del="' +
            esc(r.id) +
            '" class="p-1.5 rounded-lg hover:bg-high text-err" title="Delete" aria-label="Delete"><span class="material-symbols-outlined">delete</span></button>';

          return (
            '<tr class="hover:bg-low">' +
            '<td class="p-3"><div class="flex items-center gap-2"><span class="material-symbols-outlined text-sec">' +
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
            formatDate(r.generatedAt) +
            "</td>" +
            '<td class="p-3"><span class="inline-flex items-center gap-1"><span class="material-symbols-outlined text-onv" style="font-size:18px">' +
            f.icon +
            "</span>" +
            esc(f.label) +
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
    if (foot)
      foot.textContent =
        "Showing " + list.length + " of " + state.total + " reports";
    renderMore();
  }

  function renderMore() {
    var foot = $("tfoot");
    if (!foot || state.reports.length >= state.total) return;
    var oldBtn = foot.querySelector("[data-load-more]");
    if (oldBtn) oldBtn.remove();

    var btn = document.createElement("button");
    btn.type = "button";
    btn.setAttribute("data-load-more", "1");
    btn.className =
      "ms-3 px-3 py-1 rounded-lg bg-high text-pri text-xs font-semibold hover:opacity-80";
    btn.textContent = "Load more";
    btn.addEventListener("click", loadMore);
    foot.appendChild(btn);
  }

  function loadMore() {
    request(CONFIG.base + "?limit=50&offset=" + state.reports.length)
      .then(function (d) {
        state.reports = state.reports.concat(d.reports || []);
        state.total = d.total != null ? d.total : state.reports.length;
        renderAll();
      })
      .catch(function () {
        notify("Could not load more reports.");
      });
  }

  function renderBuilderOptions() {
    var course = $("repCourse");
    if (course) {
      var prevCourse = course.value;
      course.innerHTML =
        '<option value="all">All courses</option>' +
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
        '<option value="">All terms</option>' +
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

  function renderSections() {
    var el = $("repSections");
    if (!el) return;
    var type = $("repType") ? $("repType").value : "course";
    var list = (TYPES[type] || TYPES.course).sections;
    el.innerHTML =
      '<div class="text-xs font-semibold text-onv">Include sections</div>' +
      list
        .map(function (s) {
          return (
            '<label class="flex items-center gap-2 cursor-pointer"><input type="checkbox" data-section="' +
            esc(s) +
            '" class="w-4 h-4 accent-[rgb(var(--sec))]" checked/>' +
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
      el.innerHTML = '<p class="text-sm text-onv">No scheduled reports.</p>';
      return;
    }

    el.innerHTML = state.scheduled
      .map(function (s) {
        var f = FORMATS[s.format] || { label: s.format };
        return (
          '<div class="flex items-center gap-2 p-3 rounded-lg bg-low text-sm">' +
          '<span class="material-symbols-outlined text-sec">event_repeat</span>' +
          '<div class="flex-1 min-w-0"><div class="font-semibold text-pri truncate">' +
          esc(s.title) +
          "</div>" +
          '<div class="text-[11px] text-onv">' +
          esc(FREQUENCIES[s.frequency] || s.frequency) +
          " · " +
          esc(f.label) +
          " · next " +
          formatDate(s.nextRun) +
          "</div></div>" +
          '<button data-unsched="' +
          esc(s.id) +
          '" class="p-1.5 rounded-lg hover:bg-high text-err" title="Remove schedule" aria-label="Remove schedule"><span class="material-symbols-outlined">close</span></button></div>'
        );
      })
      .join("");
  }

  function renderReadiness() {
    var el = $("readiness");
    if (!el) return;
    if (!state.readiness.length) {
      el.innerHTML =
        '<p class="text-sm text-onv">No accreditation data yet.</p>';
      return;
    }
    el.innerHTML = state.readiness
      .map(function (x) {
        var bar =
          x.pct >= 80
            ? "bg-emerald-500"
            : x.pct >= 60
              ? "bg-amber-400"
              : "bg-err";
        return (
          '<div><div class="flex justify-between text-xs font-semibold mb-1"><span class="text-pri">' +
          esc(x.label) +
          '</span><span class="text-onv">' +
          esc(x.pct) +
          "%</span></div>" +
          '<div class="h-2 rounded-full bg-high overflow-hidden"><div class="h-full rounded-full ' +
          bar +
          '" style="width:' +
          window.qa.clamp(x.pct, 0, 100) +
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
    var t = TYPES[cfg.type] || { label: cfg.type };
    var base =
      t.label +
      (cfg.courseId && cfg.courseId !== "all"
        ? " — " + courseName(cfg.courseId)
        : " — All courses");
    return cfg.term ? base + " (" + cfg.term + ")" : base;
  }

  function generate() {
    var cfg = builderConfig();
    if (!cfg.sections.length) {
      notify("Select at least one section.");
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
      notify("Generating report…");
      setTimeout(function () {
        rep.status = "ready";
        renderAll();
        notify("Report ready: " + rep.title);
      }, 1800);
      if (btn) btn.disabled = false;
      return;
    }

    request(CONFIG.base, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(cfg),
    })
      .then(function (res) {
        var rep = res.report || res;
        state.reports.unshift(rep);
        state.total++;
        if (rep.status === "generating") poll(rep.id);
        notify(rep.status === "ready" ? "Report ready." : "Generating report…");
      })
      .catch(function (err) {
        notify((err && err.message) || "Could not generate the report.");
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
        (r.sections || (TYPES[r.type] || { sections: [] }).sections).map(
          function (s) {
            return JSON.stringify(s);
          },
        ),
      );
      saveBlob(
        new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" }),
        r.title.replace(/[^\p{L}\p{N}\-]+/gu, "_") + ".csv",
      );
      notify("Demo file downloaded (CSV).");
      return;
    }

    window.api
      .download(
        CONFIG.base + "/" + encodeURIComponent(id) + "/download",
        r.title.replace(/[^\p{L}\p{N}\-]+/gu, "_") + "." + r.format,
      )
      .catch(function (err) {
        if (err.status === 422 && r.format === "pdf") {
          window.open(
            CONFIG.base + "/" + encodeURIComponent(id) + "/print",
            "_blank",
          );
          return;
        }
        notify("Could not download the report.");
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
        notify("Report ready: " + r.title);
      }, 1500);
      return;
    }
    request(CONFIG.base + "/" + encodeURIComponent(id) + "/retry", {
      method: "POST",
    })
      .then(function (res) {
        var u = res.report || res;
        Object.keys(u).forEach(function (k) {
          r[k] = u[k];
        });
        if (r.status === "generating") poll(r.id);
      })
      .catch(function () {
        notify("Retry failed.");
      })
      .then(renderAll);
  }

  function remove(id) {
    var r = findReport(id);
    if (!r || !window.confirm('Delete "' + r.title + '"?')) return;
    var done = function () {
      state.reports = state.reports.filter(function (x) {
        return String(x.id) !== String(id);
      });
      state.total = Math.max(0, state.total - 1);
      renderAll();
      notify("Report deleted.");
    };
    if (state.demo) return done();
    request(CONFIG.base + "/" + encodeURIComponent(id), { method: "DELETE" })
      .then(done)
      .catch(function () {
        notify("Could not delete the report.");
      });
  }

  function removeSchedule(id) {
    var done = function () {
      state.scheduled = state.scheduled.filter(function (x) {
        return String(x.id) !== String(id);
      });
      renderAll();
      notify("Schedule removed.");
    };
    if (state.demo) return done();
    request(CONFIG.base + "/schedules/" + encodeURIComponent(id), {
      method: "DELETE",
    })
      .then(done)
      .catch(function () {
        notify("Could not remove the schedule.");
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
      notify("Select at least one section in the builder first.");
      return;
    }

    var wrap = document.createElement("div");
    wrap.className =
      "fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4";
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-modal", "true");
    wrap.innerHTML =
      '<div class="bg-card rounded-xl w-full max-w-md p-6 flex flex-col gap-3 shadow-xl">' +
      '<div class="flex justify-between items-center"><h3 class="text-lg font-semibold text-pri">Schedule report</h3>' +
      '<button data-x class="p-1 rounded-lg hover:bg-high" aria-label="Close"><span class="material-symbols-outlined">close</span></button></div>' +
      '<p class="text-sm text-onv">' +
      esc(titleFor(cfg)) +
      " · " +
      esc((FORMATS[cfg.format] || {}).label || cfg.format) +
      "</p>" +
      '<select data-freq class="bg-low rounded-lg px-3 py-2 text-sm font-semibold focus:outline-none">' +
      Object.keys(FREQUENCIES)
        .map(function (k) {
          return (
            '<option value="' + k + '">' + esc(FREQUENCIES[k]) + "</option>"
          );
        })
        .join("") +
      "</select>" +
      '<div class="flex justify-end gap-2 pt-2"><button data-x class="px-4 py-2 rounded-lg bg-high text-pri text-sm font-semibold hover:opacity-80">Cancel</button>' +
      '<button data-ok class="px-4 py-2 rounded-lg bg-pri text-onpri text-sm font-semibold hover:opacity-90">Schedule</button></div></div>';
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
        title: FREQUENCIES[freq] + " " + titleFor(cfg),
        type: cfg.type,
        course: courseName(cfg.courseId),
        format: cfg.format,
        frequency: freq,
        nextRun: nextRunFor(freq),
      };

      var added = function (s) {
        state.scheduled.push(s);
        renderAll();
        notify("Report scheduled.");
        close();
      };
      if (state.demo) {
        sched.id = state.nextId++;
        return added(sched);
      }

      var payload = Object.assign({}, cfg, { frequency: freq });
      request(CONFIG.base + "/schedules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
        .then(function (res) {
          added(res.schedule || res);
        })
        .catch(function () {
          notify("Could not schedule the report.");
        });
    });
    wrap.querySelector("[data-freq]").focus();
  }

  function init() {
    var tpl = $("templates");
    if (tpl)
      tpl.addEventListener("click", function (e) {
        var b = e.target.closest("[data-template]");
        if (!b) return;
        var type = $("repType");
        if (type) {
          type.value = b.getAttribute("data-template");
          renderSections();
          type.scrollIntoView({ behavior: "smooth", block: "center" });
          type.focus();
        }
      });

    var rows = $("repRows");
    if (rows)
      rows.addEventListener("click", function (e) {
        var dl = e.target.closest("[data-dl]");
        if (dl) return download(dl.getAttribute("data-dl"));
        var rt = e.target.closest("[data-retry]");
        if (rt) return retry(rt.getAttribute("data-retry"));
        var dx = e.target.closest("[data-del]");
        if (dx) return remove(dx.getAttribute("data-del"));
      });

    var sch = $("scheduled");
    if (sch)
      sch.addEventListener("click", function (e) {
        var b = e.target.closest("[data-unsched]");
        if (b) removeSchedule(b.getAttribute("data-unsched"));
      });

    ["repFilter"].forEach(function (id) {
      var el = $(id);
      if (el) el.addEventListener("input", renderTable);
    });
    ["typeFilter", "statusFilter"].forEach(function (id) {
      var el = $(id);
      if (el) el.addEventListener("change", renderTable);
    });

    var type = $("repType");
    if (type) type.addEventListener("change", renderSections);

    var gen = $("generate");
    if (gen) gen.addEventListener("click", generate);

    var nr = $("newReport");
    if (nr)
      nr.addEventListener("click", function () {
        var t = $("repType");
        if (t) {
          t.scrollIntoView({ behavior: "smooth", block: "center" });
          t.focus();
        }
      });

    var sb = $("scheduleBtn");
    if (sb) sb.addEventListener("click", openScheduleModal);

    renderSections();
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
