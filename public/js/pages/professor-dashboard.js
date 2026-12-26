/* Smart QA - public/js/pages/professor-dashboard.js
	Professor dashboard: KPIs, 16-week workload heatmap, workload curve,
	course quality cards, CLO coverage, alerts and top recommendation.
		chart, chartStats, courseCards, clos, alerts, alertCount, reco
*/
(function () {
  "use strict";

  var CONFIG = {
    endpoint: "/api/professor/dashboard",
    userKey: "qa-user",
    weeks: 16,
    useSampleOnError: !!(window.api && window.api.demoEnabled()),
  };

  var state = { data: null, course: "all", refreshSeq: 0 };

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

  function currentUser() {
    try {
      return JSON.parse(readStore(CONFIG.userKey) || "null") || {};
    } catch (e) {
      return {};
    }
  }

  function safeHref(href, fallback) {
    var val = String(href || "").trim();
    if (!val) return fallback;
    if (
      /^(https?:\/\/|\/|\.\/|\.\.\/|[a-zA-Z0-9_-]+\.html([?#].*)?$)/i.test(val)
    ) {
      return val;
    }
    return fallback;
  }

  function peakOf(curve) {
    var peak = 0;
    var peakWeek = 1;
    for (var i = 0; i < curve.length; i++) {
      var v = Number(curve[i]) || 0;
      if (v > peak) {
        peak = v;
        peakWeek = i + 1;
      }
    }
    return { peak: peak, peakWeek: peakWeek };
  }

  function sampleData() {
    var load = [22, 30, 38, 42, 48, 55, 62, 88, 52, 40, 46, 70, 78, 84, 58, 36];
    return {
      term: "Fall 2026",
      courses: [
        {
          id: 1,
          code: "CS301",
          name: "Database Systems",
          students: 48,
          quality: 82,
          workload: load,
          topics: [
            { name: "Relational model & keys", week: 2, coverage: 96 },
            { name: "SQL queries & joins", week: 4, coverage: 90 },
          ],
          clos: [
            { code: "CLO1", pct: 92 },
            { code: "CLO2", pct: 78 },
            { code: "CLO3", pct: 64 },
            { code: "CLO4", pct: 41 },
          ],
        },
        {
          id: 2,
          code: "CS350",
          name: "Software Engineering",
          students: 52,
          quality: 74,
          workload: load.map(function (v) {
            return window.qa.clamp(v + 6, 0, 100);
          }),
          topics: [{ name: "Requirements engineering", week: 2, coverage: 85 }],
          clos: [
            { code: "CLO1", pct: 88 },
            { code: "CLO2", pct: 70 },
            { code: "CLO3", pct: 55 },
            { code: "CLO4", pct: 60 },
          ],
        },
      ],
      alerts: [
        {
          severity: "high",
          title: "Week 8 congestion",
          text: "Assignment 3 and the midterm fall within 48 hours.",
        },
        {
          severity: "medium",
          title: "CLO4 under-assessed",
          text: "Only one question assesses CLO4 in Database Systems.",
        },
      ],
      recommendation: {
        title: "Move Assignment 3 to Week 9",
        text: "Reduces peak workload from 92 to 62.",
        href: "recommendations.html",
      },
      atRisk: 7,
    };
  }

  function normalize(raw) {
    raw = raw || {};
    var courses = (raw.courses || []).map(function (c) {
      var w = c.workload || c.weekly || [];
      return {
        id: c.id,
        code: c.code || c.courseCode || "",
        name: c.name || c.title || "",
        term: c.term || raw.term || "",
        termStart: c.termStart || c.term_start || "",
        room: c.room || "",
        credits: Number(c.credits || 3),
        schedule: Array.isArray(c.schedule) ? c.schedule : [],
        students: Number(c.students || c.studentCount || 0),
        quality: Number(c.quality != null ? c.quality : c.qualityScore || 0),
        workload: w.map(function (v) {
          var n = Number(v);
          return isNaN(n) ? 0 : n;
        }),
        topics: c.topics || [],
        clos: c.clos || [],
        joinCode: c.joinCode || "",
        level: c.level || null,
        sessionsPerWeek: c.sessionsPerWeek || 2,
        ali: c.ali || null,
        risk: c.risk || null,
        atRisk: Number(c.atRisk || 0),
      };
    });
    return {
      term: raw.term || "",
      courses: courses,
      alerts: raw.alerts || [],
      recommendation: raw.recommendation || null,
      atRisk: Number(raw.atRisk || raw.atRiskCount || 0),
    };
  }

  function load(courseId) {
    return window.api
      .get(CONFIG.endpoint, { course: courseId })
      .then(normalize)
      .catch(function (err) {
        if (err && err.message === "unauthorized") throw err;
        if (!CONFIG.useSampleOnError) throw err;
        notify("Showing sample data (server not reachable).");
        return normalize(sampleData());
      });
  }

  function selectedCourses() {
    var all = (state.data && state.data.courses) || [];
    if (state.course === "all") return all;
    return all.filter(function (c) {
      return String(c.id) === String(state.course);
    });
  }

  function filteredAlerts() {
    var list = (state.data && state.data.alerts) || [];
    if (state.course === "all") return list;
    return list.filter(function (a) {
      var cid = a && (a.courseId != null ? a.courseId : a.course_id);
      return cid == null || String(cid) === String(state.course);
    });
  }

  function averageWorkload(courses) {
    var out = [];
    for (var w = 0; w < CONFIG.weeks; w++) {
      var sum = 0,
        n = 0;
      courses.forEach(function (c) {
        if (c.workload[w] != null && !isNaN(c.workload[w])) {
          sum += c.workload[w];
          n++;
        }
      });
      out.push(n ? Math.round(sum / n) : 0);
    }
    return out;
  }

  function avg(list) {
    if (!list.length) return 0;
    return Math.round(
      list.reduce(function (a, b) {
        return a + b;
      }, 0) / list.length,
    );
  }

  function renderHeader() {
    var user = currentUser();
    var title = $("title");
    if (title)
      title.textContent = user.name
        ? "Welcome, " + user.name
        : "Professor Dashboard";

    var badge = $("termBadge");
    if (badge) badge.textContent = state.data.term || "";

    var meta = $("meta");
    if (meta) {
      var cs = selectedCourses();
      var students = cs.reduce(function (s, c) {
        return s + c.students;
      }, 0);
      meta.textContent =
        cs.length +
        " course" +
        (cs.length === 1 ? "" : "s") +
        " · " +
        students +
        " students";
    }

    var sel = $("courseSelect");
    if (sel) {
      var nextHtml =
        '<option value="all">All courses</option>' +
        state.data.courses
          .map(function (c) {
            return (
              '<option value="' +
              esc(c.id) +
              '" data-user>' +
              esc(c.code + " — " + c.name) +
              "</option>"
            );
          })
          .join("");
      if (sel.dataset.optionsHtml !== nextHtml) {
        sel.innerHTML = nextHtml;
        sel.dataset.optionsHtml = nextHtml;
      }
      sel.value = state.course;
    }
  }

  function renderKpis() {
    var el = $("kpis");
    if (!el) return;
    var cs = selectedCourses();
    var curve = averageWorkload(cs);
    var peak = peakOf(curve).peak;
    var quality = avg(
      cs.map(function (c) {
        return c.quality;
      }),
    );
    var students = cs.reduce(function (s, c) {
      return s + c.students;
    }, 0);
    var sumAtRisk = cs.reduce(function (s, c) {
      return s + c.atRisk;
    }, 0);
    var atRisk =
      sumAtRisk > 0
        ? sumAtRisk
        : state.course === "all" && state.data
          ? state.data.atRisk
          : 0;

    el.innerHTML =
      kpi(
        "verified",
        "Quality score",
        quality + "%",
        "Average across courses",
        quality < 60 ? "bad" : quality < 75 ? "warn" : "",
      ) +
      kpi(
        "speed",
        "Peak workload",
        peak + "/100",
        "Highest week",
        peak >= 75 ? "bad" : peak >= 50 ? "warn" : "",
      ) +
      kpi("groups", "Students", students, "Enrolled in selected courses", "") +
      kpi(
        "warning",
        "At-risk students",
        atRisk,
        "Needs follow-up",
        atRisk > 0 ? "bad" : "",
      );
  }

  function heatClass(v) {
    if (v >= 75) return "bg-err text-white";
    if (v >= 50) return "bg-amber-400 text-slate-900";
    if (v >= 30) return "bg-sec/30 text-pri";
    return "bg-high text-onv";
  }

  function renderHeat() {
    var el = $("heat");
    if (!el) return;
    var cs = selectedCourses();
    var html = "<div></div>";
    for (var w = 1; w <= CONFIG.weeks; w++)
      html += '<div class="font-semibold text-onv">W' + w + "</div>";

    cs.forEach(function (c) {
      html +=
        '<div class="text-start font-semibold text-onv truncate" title="' +
        esc(c.name) +
        '">' +
        esc(c.code) +
        "</div>";
      for (var i = 0; i < CONFIG.weeks; i++) {
        var v = c.workload[i] != null ? c.workload[i] : 0;
        html +=
          '<div class="h-8 rounded flex items-center justify-center ' +
          heatClass(v) +
          '" title="' +
          esc(c.code + " · Week " + (i + 1) + ": " + v) +
          '">' +
          Math.round(v) +
          "</div>";
      }
    });
    el.style.gridTemplateColumns = "56px repeat(" + CONFIG.weeks + ",1fr)";
    el.innerHTML = html;

    var warn = $("heatWarn");
    if (warn) {
      var curve = averageWorkload(cs);
      var hot = [];
      curve.forEach(function (v, i) {
        if (v >= 75) hot.push(i + 1);
      });
      warn.innerHTML = hot.length
        ? '<div class="flex gap-2 p-3 rounded-lg bg-errc text-err text-sm"><span class="material-symbols-outlined" aria-hidden="true">warning</span>' +
          "<div><b>Overload in week" +
          (hot.length > 1 ? "s " : " ") +
          hot.join(", ") +
          "</b>" +
          '<p class="text-xs">Consider moving or splitting assessments in these weeks.</p></div></div>'
        : "";
    }
  }

  function renderChart() {
    var svg = $("chart");
    if (!svg) return;
    var curve = averageWorkload(selectedCourses());
    var S = window.qa.size(svg, 800, 200),
      W = S.W,
      H = S.H,
      pad = 12;
    var denom = Math.max(1, CONFIG.weeks - 1);
    var step = (W - pad * 2) / denom;

    var pts = curve.map(function (v, i) {
      return [
        pad + i * step,
        H - pad - (window.qa.clamp(v, 0, 100) / 100) * (H - pad * 2),
      ];
    });
    var line = pts
      .map(function (p) {
        return p[0].toFixed(1) + "," + p[1].toFixed(1);
      })
      .join(" ");
    var area =
      pad + "," + (H - pad) + " " + line + " " + (W - pad) + "," + (H - pad);

    svg.innerHTML =
      '<polygon points="' +
      area +
      '" fill="currentColor" class="text-sec" opacity="0.12"></polygon>' +
      '<polyline points="' +
      line +
      '" fill="none" stroke="currentColor" class="text-sec" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"></polyline>' +
      pts
        .map(function (p, i) {
          return (
            '<circle cx="' +
            p[0].toFixed(1) +
            '" cy="' +
            p[1].toFixed(1) +
            '" r="3.5" fill="currentColor" class="text-sec"><title>Week ' +
            (i + 1) +
            ": " +
            curve[i] +
            "</title></circle>"
          );
        })
        .join("");

    var stats = $("chartStats");
    if (stats) {
      var pk = peakOf(curve);
      var mean = avg(curve);
      var heavy = curve.filter(function (v) {
        return v >= 75;
      }).length;
      stats.innerHTML = [
        ["Peak", pk.peak + " (W" + pk.peakWeek + ")"],
        ["Average", mean + ""],
        ["Overloaded weeks", heavy + ""],
      ]
        .map(function (s) {
          return (
            '<div class="p-3 rounded-lg bg-low"><div class="text-[11px] uppercase text-onv font-semibold">' +
            s[0] +
            '</div><div class="text-lg font-bold text-pri">' +
            esc(s[1]) +
            "</div></div>"
          );
        })
        .join("");
    }
  }

  function qualityBadge(q) {
    if (q >= 75)
      return '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-100 text-emerald-900">Good</span>';
    if (q >= 60)
      return '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-100 text-amber-900">Review</span>';
    return '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-errc text-err">Needs work</span>';
  }

  function actionButtons(id) {
    var items = [
      ["grade", "Enter grades", true],
      ["edit", "Edit course"],
      ["students", "Students"],
      ["attendance", "Attendance"],
      ["assessment", "Add assessment"],
      ["clos", "Set CLOs"],
      ["topics", "Set topics"],
      ["settings", "Settings"],
      ["announce", "Announce"],
      ["resources", "Resources"],
      ["exam", "Import exam"],
      ["community", "Community"],
      ["delassess", "Manage assessments"],
      ["remove", "Delete"],
      ["precheck", "Check exam draft"],
    ];
    return (
      '<div class="flex flex-wrap gap-2 pt-1">' +
      items
        .map(function (it) {
          var cls = it[2]
            ? "bg-pri text-onpri hover:opacity-90"
            : it[0] === "remove"
              ? "bg-errc text-err hover:opacity-80"
              : "bg-high text-pri hover:opacity-80";
          return (
            '<button type="button" data-act="' +
            it[0] +
            '" data-id="' +
            esc(id) +
            '" class="px-3 py-1.5 rounded-lg text-xs font-semibold ' +
            cls +
            '">' +
            it[1] +
            "</button>"
          );
        })
        .join("") +
      "</div>"
    );
  }

  function riskLine(c) {
    if (!c.ali) return "";
    var hot = c.ali.band === "critical" || c.ali.band === "high";
    var tone = hot
      ? "text-err"
      : c.ali.band === "moderate"
        ? "text-amber-600"
        : "text-emerald-600";
    var factors = ((c.risk && c.risk.factors) || []).join("; ");
    var tip =
      "Rule-based estimate, not a trained model" +
      (factors ? ": " + factors : "");
    return (
      '<div class="flex justify-between text-xs"><span class="font-semibold ' +
      tone +
      '">ALI ' +
      esc(c.ali.value) +
      " · " +
      esc(c.ali.band) +
      "</span>" +
      (c.risk
        ? '<span class="text-onv" title="' +
          esc(tip) +
          '">Estimated fail risk ~' +
          esc(c.risk.pct) +
          "%</span>"
        : "") +
      "</div>"
    );
  }

  function renderCourses() {
    var el = $("courseCards");
    if (!el) return;
    var cs = selectedCourses();
    if (!cs.length) {
      el.innerHTML = '<p class="text-sm text-onv">No courses found.</p>';
      return;
    }

    el.innerHTML = cs
      .map(function (c) {
        return (
          '<div class="p-4 rounded-xl bg-low flex flex-col gap-2">' +
          '<div class="flex justify-between items-start gap-2">' +
          '<div><div class="text-[11px] font-semibold text-onv">' +
          esc(c.code) +
          "</div>" +
          '<div class="font-semibold text-pri" data-user>' +
          esc(c.name) +
          "</div></div>" +
          qualityBadge(c.quality) +
          "</div>" +
          '<div class="h-2 rounded-full bg-high overflow-hidden"><div class="h-full rounded-full bg-sec" style="width:' +
          window.qa.clamp(c.quality, 0, 100) +
          '%"></div></div>' +
          '<div class="flex justify-between text-xs text-onv"><span>Quality ' +
          esc(c.quality) +
          "%</span><span>" +
          esc(c.students) +
          " students</span></div>" +
          riskLine(c) +
          (c.joinCode
            ? '<div class="text-xs text-onv">Join code: <b class="text-pri select-all">' +
              esc(c.joinCode) +
              "</b></div>"
            : "") +
          actionButtons(c.id) +
          "</div>"
        );
      })
      .join("");
  }

  function renderClos() {
    var el = $("clos");
    if (!el) return;
    var map = {};
    selectedCourses().forEach(function (c) {
      (c.clos || []).forEach(function (x) {
        if (!map[x.code]) map[x.code] = [];
        map[x.code].push(Number(x.pct) || 0);
      });
    });
    var codes = Object.keys(map).sort();
    if (!codes.length) {
      el.innerHTML = '<p class="text-sm text-onv">No CLO data yet.</p>';
      return;
    }

    el.innerHTML = codes
      .map(function (code) {
        var pct = window.qa.clamp(avg(map[code]), 0, 100);
        var bar =
          pct >= 75 ? "bg-emerald-500" : pct >= 50 ? "bg-amber-400" : "bg-err";
        return (
          '<div><div class="flex justify-between text-xs font-semibold mb-1"><span class="text-pri">' +
          esc(code) +
          '</span><span class="text-onv">' +
          pct +
          "%</span></div>" +
          '<div class="h-2 rounded-full bg-high overflow-hidden"><div class="h-full rounded-full ' +
          bar +
          '" style="width:' +
          pct +
          '%"></div></div></div>'
        );
      })
      .join("");
  }

  function renderAlerts() {
    var el = $("alerts");
    var count = $("alertCount");
    var list = filteredAlerts();
    if (count) count.textContent = String(list.length);
    if (!el) return;
    if (!list.length) {
      el.innerHTML = '<p class="text-sm text-onv">No alerts. All good.</p>';
      return;
    }

    el.innerHTML = list
      .map(function (a) {
        var tone =
          a.severity === "high"
            ? "bg-errc text-err"
            : "bg-amber-100 text-amber-900";
        return (
          '<div class="flex gap-2 p-3 rounded-lg ' +
          tone +
          ' text-sm"><span class="material-symbols-outlined" aria-hidden="true">' +
          (a.severity === "high" ? "error" : "warning") +
          "</span><div><b data-user>" +
          esc(a.title) +
          '</b><p class="text-xs" data-user>' +
          esc(a.text) +
          "</p></div></div>"
        );
      })
      .join("");
  }

  function renderReco() {
    var el = $("reco");
    if (!el) return;
    var r = state.data && state.data.recommendation;
    if (!r) {
      el.innerHTML =
        '<p class="text-sm text-slate-300">No recommendations right now.</p>';
      return;
    }
    var href = safeHref(r.href, "recommendations.html");
    el.innerHTML =
      '<div class="flex justify-between text-[11px]"><span class="px-2 py-0.5 rounded-full bg-white/15 font-semibold">Smart Recommendation</span>' +
      '<span class="material-symbols-outlined" aria-hidden="true">auto_awesome</span></div>' +
      '<div class="text-lg font-semibold" data-user>' +
      esc(r.title) +
      "</div>" +
      '<p class="text-sm text-slate-300" data-user>' +
      esc(r.text) +
      "</p>" +
      '<a href="' +
      esc(href) +
      '" class="self-start px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-sm font-semibold">View all</a>';
  }

  function renderAll() {
    renderHeader();
    renderKpis();
    renderHeat();
    renderChart();
    renderCourses();
    renderClos();
    renderAlerts();
    renderReco();
  }

  function refresh(showToast) {
    var seq = ++state.refreshSeq;
    var btn = $("syncBtn");
    if (btn) btn.disabled = true;

    return load("all")
      .then(function (data) {
        if (seq !== state.refreshSeq) return;
        state.data = data;
        if (
          state.course !== "all" &&
          !data.courses.some(function (c) {
            return String(c.id) === String(state.course);
          })
        ) {
          state.course = "all";
        }
        renderAll();
        if (showToast) notify("Dashboard updated.");
      })
      .catch(function (err) {
        if (seq !== state.refreshSeq) return;
        window.api.showLoadError(err, function () {
          refresh(false);
        });
      })
      .finally(function () {
        if (seq === state.refreshSeq && btn) btn.disabled = false;
      });
  }

  window.qaDashboard = {
    refresh: refresh,
    courses: function () {
      return state.data ? state.data.courses : [];
    },
  };

  document.addEventListener("DOMContentLoaded", function () {
    var sel = $("courseSelect");
    if (sel) {
      sel.addEventListener("change", function () {
        state.course = sel.value;
        if (state.data) renderAll();
      });
    }

    var sync = $("syncBtn");
    if (sync) {
      sync.addEventListener("click", function () {
        refresh(true);
      });
    }

    var exp = $("export");
    if (exp) {
      exp.addEventListener("click", function () {
        window.print();
      });
    }

    window.qa.onResize(function () {
      if (state.data) renderChart();
    });

    refresh(false);
  });
})();
