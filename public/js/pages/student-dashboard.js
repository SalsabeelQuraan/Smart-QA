/* Smart QA - public/js/pages/student-dashboard.js
	Student dashboard: welcome header, KPIs, 16-week workload heatmap, performance trend,
	course progress cards, smart recommendation, upcoming deadlines, current grades,
	study time by course (donut) and latest achievements.

	Matches student/dashboard.html (IDs: title, termBadge, meta, syncBtn, kpis, heat, heatWarn,
	chart, chartStats, courseCards, reco, deadlineCount, deadlines, gradeBars, donut,
	hoursTotal, legend, achievements).

		GET /api/student/dashboard -> {
		term, week (current week 1-16),
		courses: [{ id, code, name, progress (0-100), grade (0-100), hoursPerWeek,
					workload: [16 numbers = study/assessment hours per week] }],
		trend: [up to 16 numbers 0-100 = weekly performance, null/missing for future weeks],
		deadlines: [{ id, course (code), title, due (ISO), type ('assignment'|'quiz'|'exam') }],
		achievements: [{ id, name, icon, points, earnedAt }]
		}
	If the server is unreachable the page runs in demo mode with sample data.
*/
(function () {
  "use strict";

  var CONFIG = {
    endpoint: "/api/student/dashboard",
    userKey: "qa-user",
    langKey: "qa-lang",
    weeks: 16,
    heavyWeekHours: 24,
    useSampleOnError: !!(window.api && window.api.demoEnabled()),
  };

  var COLORS = [
    "sec",
    "emerald-500",
    "amber-400",
    "violet-500",
    "err",
    "slate-400",
  ];

  var i18n = null;
  var state = { data: null, demo: false };
  var refreshSeq = 0;

  function $(id) {
    return document.getElementById(id);
  }

  var esc = window.qa.esc;
  var notify = window.qa.notify;
  var kpi = window.qa.kpi;
  var sum = window.qa.sum;
  var read = window.qaStore.read;

  function t(key, params) {
    if (!i18n || typeof i18n.t !== "function") return key;
    return i18n.t(key, params);
  }

  function currentUser() {
    var raw = read(CONFIG.userKey) || read(CONFIG.userKey, sessionStorage);
    if (!raw) return {};
    try {
      return JSON.parse(raw) || {};
    } catch (e) {
      return {};
    }
  }

  function formatDate(d) {
    var date = new Date(d);
    if (isNaN(date.getTime())) return "";
    return date.toLocaleDateString(
      document.documentElement.lang === "ar" ? "ar" : "en-GB",
      { day: "2-digit", month: "short" },
    );
  }

  function daysUntil(d) {
    var date = new Date(d);
    if (isNaN(date.getTime())) return null;
    var today = new Date();
    today.setHours(0, 0, 0, 0);
    date.setHours(0, 0, 0, 0);
    return Math.round((date - today) / 86400000);
  }

  function gradeLetter(g) {
    if (g == null) return "—";
    if (g >= 90) return "A";
    if (g >= 85) return "B+";
    if (g >= 80) return "B";
    if (g >= 75) return "C+";
    if (g >= 70) return "C";
    if (g >= 60) return "D";
    return "F";
  }

  function sampleData() {
    var rand = window.qa.rng(5);
    function hours(base, spikes) {
      var out = [];
      for (var w = 0; w < CONFIG.weeks; w++) {
        var v = base + rand() * 2.5;
        if (spikes.indexOf(w + 1) >= 0) v += 4 + rand() * 3;
        out.push(Math.round(v * 10) / 10);
      }
      return out;
    }
    function ahead(n, h) {
      var d = new Date();
      d.setDate(d.getDate() + n);
      d.setHours(h || 23, 59, 0, 0);
      return d.toISOString();
    }
    function ago(n) {
      var d = new Date();
      d.setDate(d.getDate() - n);
      return d.toISOString();
    }

    return {
      term: "Fall 2026",
      week: 11,
      courses: [
        {
          id: 1,
          code: "CS301",
          name: "Database Systems",
          progress: 68,
          grade: 84,
          hoursPerWeek: 7,
          workload: hours(3, [8, 13]),
        },
        {
          id: 2,
          code: "CS350",
          name: "Software Engineering",
          progress: 61,
          grade: 78,
          hoursPerWeek: 6,
          workload: hours(2.5, [8, 12]),
        },
        {
          id: 3,
          code: "CS320",
          name: "Computer Networks",
          progress: 55,
          grade: 71,
          hoursPerWeek: 5,
          workload: hours(2, [8, 14]),
        },
        {
          id: 4,
          code: "MATH240",
          name: "Discrete Mathematics",
          progress: 72,
          grade: 90,
          hoursPerWeek: 4,
          workload: hours(1.5, [9, 13]),
        },
      ],
      trend: [74, 76, 75, 79, 81, 80, 78, 72, 76, 80, 82],
      deadlines: [
        {
          id: 1,
          course: "CS301",
          title: "Assignment 3: Normalization",
          due: ahead(2),
          type: "assignment",
        },
        {
          id: 2,
          course: "CS350",
          title: "Quiz 2",
          due: ahead(4, 11),
          type: "quiz",
        },
        {
          id: 3,
          course: "CS320",
          title: "Midterm Exam",
          due: ahead(8, 13),
          type: "exam",
        },
        {
          id: 4,
          course: "MATH240",
          title: "Problem Set 5",
          due: ahead(11),
          type: "assignment",
        },
      ],
      achievements: [
        {
          id: 1,
          name: "Early Bird",
          icon: "alarm_on",
          points: 120,
          earnedAt: ago(5),
        },
        {
          id: 2,
          name: "Top Scorer",
          icon: "emoji_events",
          points: 200,
          earnedAt: ago(12),
        },
        {
          id: 3,
          name: "Week Warrior",
          icon: "local_fire_department",
          points: 150,
          earnedAt: ago(25),
        },
      ],
    };
  }

  function normalize(raw) {
    raw = raw || {};
    return {
      term: raw.term || "",
      week: Number(raw.week || raw.currentWeek) || 0,
      courses: (raw.courses || []).map(function (c) {
        var rawWork = Array.isArray(c.workload || c.weekly)
          ? c.workload || c.weekly
          : [];
        return {
          id: c.id,
          code: c.code || "",
          name: c.name || c.title || "",
          progress: window.qa.clamp(Number(c.progress) || 0, 0, 100),
          grade: c.grade != null ? Number(c.grade) : null,
          hoursPerWeek:
            Number(c.hoursPerWeek != null ? c.hoursPerWeek : c.hours) || 0,
          workload: rawWork.map(function (v) {
            var n = Number(v);
            return isNaN(n) ? 0 : n;
          }),
        };
      }),
      trend: Array.isArray(raw.trend || raw.performance)
        ? raw.trend || raw.performance
        : [],
      deadlines: Array.isArray(raw.deadlines) ? raw.deadlines : [],
      achievements: Array.isArray(raw.achievements) ? raw.achievements : [],
    };
  }

  function load() {
    return window.api
      .get(CONFIG.endpoint)
      .then(function (d) {
        state.demo = false;
        return normalize(d);
      })
      .catch(function (err) {
        if (err && err.message === "unauthorized") throw err;
        if (!CONFIG.useSampleOnError) throw err;
        if (!state.demo) notify(t("dashboard.demoMode"));
        state.demo = true;
        return normalize(sampleData());
      });
  }

  function weeklyTotals() {
    var out = [];
    for (var w = 0; w < CONFIG.weeks; w++) {
      out.push(
        Math.round(
          sum(
            state.data.courses.map(function (c) {
              return c.workload[w] || 0;
            }),
          ) * 10,
        ) / 10,
      );
    }
    return out;
  }

  function trendValues() {
    return (state.data.trend || [])
      .filter(function (v) {
        return v != null && !isNaN(v);
      })
      .map(Number);
  }

  function upcoming() {
    return state.data.deadlines
      .filter(function (d) {
        var n = daysUntil(d.due);
        return n != null && n >= 0;
      })
      .sort(function (a, b) {
        return new Date(a.due) - new Date(b.due);
      });
  }

  function currentGpaPct() {
    var g = state.data.courses
      .filter(function (c) {
        return c.grade != null;
      })
      .map(function (c) {
        return c.grade;
      });
    return g.length ? Math.round(window.qa.mean(g)) : null;
  }

  function renderHeader() {
    document.title = t("dashboard.pageTitle");

    var user = currentUser();
    var title = $("title");
    if (title) {
      title.textContent = user.name
        ? t("dashboard.welcomeBack", {
            name: String(user.name).split(" ")[0],
          })
        : t("dashboard.defaultTitle");
    }
    var badge = $("termBadge");
    if (badge) {
      var parts = [];
      if (state.data.term) parts.push(state.data.term);
      if (state.data.week) {
        parts.push(t("dashboard.weekPrefix", { week: state.data.week }));
      }
      badge.textContent = parts.join(" · ");
    }
    var meta = $("meta");
    if (meta) {
      var n = upcoming().filter(function (d) {
        return daysUntil(d.due) <= 7;
      }).length;
      meta.textContent = t(
        n === 1
          ? "dashboard.metaSummarySingular"
          : "dashboard.metaSummaryPlural",
        {
          courses: state.data.courses.length,
          count: n,
        },
      );
    }
  }

  function renderKpis() {
    var el = $("kpis");
    if (!el) return;
    var gpa = currentGpaPct();
    var up = upcoming();
    var week = state.data.week || 1;
    var thisWeek =
      weeklyTotals()[window.qa.clamp(week, 1, CONFIG.weeks) - 1] || 0;
    var progress = Math.round(
      window.qa.mean(
        state.data.courses.map(function (c) {
          return c.progress;
        }),
      ),
    );
    var soon = up.filter(function (d) {
      return daysUntil(d.due) <= 7;
    }).length;
    var gpaTone = gpa == null ? "" : gpa >= 85 ? "good" : gpa < 70 ? "bad" : "";

    el.innerHTML =
      kpi(
        "grade",
        t("dashboard.kpiGradeTitle"),
        gpa != null ? gpa + "%" : "—",
        gpa != null
          ? t("dashboard.kpiGradeSub", { grade: gradeLetter(gpa) })
          : t("dashboard.kpiNoGrades"),
        gpaTone,
      ) +
      kpi(
        "schedule",
        t("dashboard.kpiWeekTitle"),
        t("dashboard.kpiHoursVal", { hours: thisWeek }),
        t("dashboard.kpiWeekSub"),
        thisWeek >= CONFIG.heavyWeekHours ? "warn" : "",
      ) +
      kpi(
        "event_upcoming",
        t("dashboard.kpiDueTitle"),
        soon,
        up[0]
          ? t("dashboard.kpiNextDue", { title: up[0].title })
          : t("dashboard.kpiNothingDue"),
        soon >= 3 ? "warn" : "",
      ) +
      kpi(
        "trending_up",
        t("dashboard.kpiProgressTitle"),
        progress + "%",
        t("dashboard.kpiProgressSub"),
        "",
      );
  }

  function heatClass(h) {
    if (h > 9) return "bg-err text-white";
    if (h >= 6) return "bg-amber-400 text-slate-900";
    if (h >= 3) return "bg-sec/30 text-pri";
    return "bg-high text-onv";
  }

  function renderHeat() {
    var el = $("heat");
    if (!el) return;
    var html = "<div></div>";
    for (var w = 1; w <= CONFIG.weeks; w++) {
      html +=
        '<div class="font-semibold ' +
        (w === state.data.week ? "text-sec" : "text-onv") +
        '">' +
        esc(t("dashboard.weekPrefix", { week: w })) +
        "</div>";
    }
    state.data.courses.forEach(function (c) {
      html +=
        '<div class="text-start font-semibold text-onv truncate" title="' +
        esc(c.name) +
        '" data-user>' +
        esc(c.code) +
        "</div>";
      for (var i = 0; i < CONFIG.weeks; i++) {
        var v = c.workload[i] != null ? c.workload[i] : 0;
        html +=
          '<div class="h-8 rounded flex items-center justify-center ' +
          heatClass(v) +
          (i + 1 === state.data.week ? " ring-1 ring-sec" : "") +
          '" title="' +
          esc(
            t("dashboard.heatCellTitle", {
              code: c.code,
              week: i + 1,
              hours: v,
            }),
          ) +
          '">' +
          Math.round(v) +
          "</div>";
      }
    });
    el.style.gridTemplateColumns = "56px repeat(" + CONFIG.weeks + ",1fr)";
    el.innerHTML = html;

    var warn = $("heatWarn");
    if (warn) {
      var totals = weeklyTotals();
      var hot = [];
      totals.forEach(function (v, i) {
        if (v >= CONFIG.heavyWeekHours && i + 1 >= (state.data.week || 1))
          hot.push(i + 1);
      });
      warn.innerHTML = hot.length
        ? '<div class="flex gap-2 p-3 rounded-lg bg-errc text-err text-sm"><span class="material-symbols-outlined">warning</span>' +
          "<div><b>" +
          esc(
            t(
              hot.length > 1
                ? "dashboard.heavyWeeksPlural"
                : "dashboard.heavyWeeksSingular",
              { weeks: hot.join(", ") },
            ),
          ) +
          "</b>" +
          '<p class="text-xs">' +
          esc(t("dashboard.heavyWeeksDesc", { hours: CONFIG.heavyWeekHours })) +
          "</p></div></div>"
        : "";
    }
  }

  function renderChart() {
    var svg = $("chart");
    var values = trendValues();
    if (svg) {
      var S = window.qa.size(svg, 800, 200),
        W = Math.max(80, S.W),
        H = Math.max(60, S.H),
        pad = 14;
      var step = (W - pad * 2) / Math.max(1, CONFIG.weeks - 1);
      function pt(v, i) {
        return [
          pad + i * step,
          H - pad - (window.qa.clamp(v, 0, 100) / 100) * (H - pad * 2),
        ];
      }

      if (values.length) {
        var pts = values.map(pt);
        var line = pts
          .map(function (p) {
            return p[0].toFixed(1) + "," + p[1].toFixed(1);
          })
          .join(" ");
        svg.innerHTML =
          '<polygon points="' +
          pad +
          "," +
          (H - pad) +
          " " +
          line +
          " " +
          pts[pts.length - 1][0].toFixed(1) +
          "," +
          (H - pad) +
          '" fill="currentColor" class="text-sec" opacity="0.12"></polygon>' +
          '<polyline points="' +
          line +
          '" fill="none" stroke="currentColor" class="text-sec" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"></polyline>' +
          pts
            .map(function (p, i) {
              var cls =
                values[i] >= 85
                  ? "text-emerald-500"
                  : values[i] >= 70
                    ? "text-sec"
                    : "text-amber-500";
              return (
                '<circle cx="' +
                p[0].toFixed(1) +
                '" cy="' +
                p[1].toFixed(1) +
                '" r="3.5" fill="currentColor" class="' +
                cls +
                '"><title>' +
                esc(
                  t("dashboard.chartPointTitle", {
                    week: i + 1,
                    pct: values[i],
                  }),
                ) +
                "</title></circle>"
              );
            })
            .join("");
      } else {
        svg.innerHTML = "";
      }
    }

    var stats = $("chartStats");
    if (stats) {
      var last = values.length ? values[values.length - 1] : null;
      var best = values.length ? Math.max.apply(null, values) : null;
      var change = values.length > 1 ? last - values[0] : 0;
      stats.innerHTML = [
        [t("dashboard.statLatest"), last != null ? last + "%" : "—"],
        [t("dashboard.statBestWeek"), best != null ? best + "%" : "—"],
        [
          t("dashboard.statChangeW1"),
          t("dashboard.statPts", { val: (change > 0 ? "+" : "") + change }),
        ],
      ]
        .map(function (s) {
          return (
            '<div class="p-3 rounded-lg bg-low"><div class="text-[11px] uppercase text-onv font-semibold">' +
            esc(s[0]) +
            '</div><div class="text-lg font-bold text-pri">' +
            esc(s[1]) +
            "</div></div>"
          );
        })
        .join("");
    }
  }

  function renderCourses() {
    var el = $("courseCards");
    if (!el) return;
    var list = state.data.courses;
    if (!list.length) {
      el.innerHTML =
        '<p class="text-sm text-onv">' +
        esc(t("dashboard.noCoursesTerm")) +
        "</p>";
      return;
    }

    el.innerHTML = list
      .map(function (c, i) {
        var gCls =
          c.grade == null
            ? "text-onv"
            : c.grade >= 85
              ? "text-emerald-600"
              : c.grade >= 70
                ? "text-pri"
                : "text-err";
        return (
          '<a href="courses.html" class="p-4 rounded-xl bg-low hover:bg-high flex flex-col gap-2 transition-colors">' +
          '<div class="flex justify-between items-start gap-2"><div class="min-w-0">' +
          '<div class="text-[11px] font-semibold text-onv">' +
          esc(c.code) +
          "</div>" +
          '<div class="font-semibold text-pri truncate" data-user>' +
          esc(c.name) +
          "</div></div>" +
          '<div class="text-end"><div class="text-xl font-bold ' +
          gCls +
          '">' +
          (c.grade != null ? Math.round(c.grade) + "%" : "—") +
          "</div>" +
          '<div class="text-[10px] uppercase text-onv">' +
          esc(gradeLetter(c.grade)) +
          "</div></div></div>" +
          '<div class="h-2 rounded-full bg-high overflow-hidden"><div class="h-full rounded-full bg-' +
          COLORS[i % COLORS.length] +
          '" style="width:' +
          c.progress +
          '%"></div></div>' +
          '<div class="flex justify-between text-xs text-onv"><span>' +
          esc(t("dashboard.completePct", { pct: c.progress })) +
          "</span><span>" +
          esc(t("dashboard.hoursPerWeek", { hours: c.hoursPerWeek })) +
          "</span></div></a>"
        );
      })
      .join("");
  }

  function renderReco() {
    var el = $("reco");
    if (!el) return;
    var up = upcoming();
    var totals = weeklyTotals();
    var week = state.data.week || 1;
    var nextHeavy = null;
    for (var i = week - 1; i < totals.length; i++) {
      if (totals[i] >= CONFIG.heavyWeekHours) {
        nextHeavy = i + 1;
        break;
      }
    }
    var weakest = state.data.courses
      .filter(function (c) {
        return c.grade != null;
      })
      .sort(function (a, b) {
        return a.grade - b.grade;
      })[0];
    var urgent = up.filter(function (d) {
      return daysUntil(d.due) <= 3;
    })[0];
    var title, text;

    if (urgent) {
      var n = daysUntil(urgent.due);
      title = t(
        n === 0
          ? "dashboard.recoDueToday"
          : n === 1
            ? "dashboard.recoDueTomorrow"
            : "dashboard.recoDueInDays",
        { title: urgent.title, days: n },
      );
      text = t("dashboard.recoUrgentDesc", { course: urgent.course });
    } else if (nextHeavy) {
      title = t("dashboard.recoHeavyTitle", { week: nextHeavy });
      text = t("dashboard.recoHeavyDesc", { hours: totals[nextHeavy - 1] });
    } else if (weakest && weakest.grade < 75) {
      title = t("dashboard.recoWeakTitle", {
        code: weakest.code,
        grade: Math.round(weakest.grade),
      });
      text = t("dashboard.recoWeakDesc");
    } else {
      title = t("dashboard.recoOnTrackTitle");
      text = t("dashboard.recoOnTrackDesc");
    }
    el.innerHTML =
      '<div class="flex justify-between text-[11px]"><span class="px-2 py-0.5 rounded-full bg-white/15 font-semibold">' +
      esc(t("dashboard.recoBadge")) +
      "</span>" +
      '<span class="material-symbols-outlined">auto_awesome</span></div>' +
      '<div class="text-lg font-semibold" data-user>' +
      esc(title) +
      "</div>" +
      '<p class="text-sm text-slate-300">' +
      esc(text) +
      '</p><a href="planner.html" class="self-start px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-sm font-semibold">' +
      esc(t("dashboard.openPlannerBtn")) +
      "</a>";
  }

  function renderDeadlines() {
    var list = upcoming();
    var count = $("deadlineCount");
    if (count) count.textContent = list.length;
    var el = $("deadlines");
    if (!el) return;
    if (!list.length) {
      el.innerHTML =
        '<p class="text-sm text-onv">' +
        esc(t("dashboard.noUpcomingDeadlines")) +
        "</p>";
      return;
    }

    var icons = { assignment: "assignment", quiz: "quiz", exam: "school" };
    el.innerHTML = list
      .slice(0, 5)
      .map(function (d) {
        var n = daysUntil(d.due);
        var urgent = n <= 2;
        var when =
          n === 0
            ? t("dashboard.dueToday")
            : n === 1
              ? t("dashboard.dueTomorrow")
              : t("dashboard.dueInDays", { days: n });
        return (
          '<div class="flex items-center gap-2 p-3 rounded-lg ' +
          (urgent ? "bg-errc text-err" : "bg-low") +
          ' text-sm">' +
          '<span class="material-symbols-outlined ' +
          (urgent ? "" : "text-sec") +
          '">' +
          (icons[d.type] || "event") +
          "</span>" +
          '<div class="flex-1 min-w-0"><div class="font-semibold truncate ' +
          (urgent ? "" : "text-pri") +
          '" data-user>' +
          esc(d.title) +
          "</div>" +
          '<div class="text-[11px] ' +
          (urgent ? "" : "text-onv") +
          '">' +
          esc(d.course) +
          " · " +
          formatDate(d.due) +
          "</div></div>" +
          '<span class="text-[11px] font-bold whitespace-nowrap">' +
          esc(when) +
          "</span></div>"
        );
      })
      .join("");
  }

  function renderGrades() {
    var el = $("gradeBars");
    if (!el) return;
    var list = state.data.courses
      .filter(function (c) {
        return c.grade != null;
      })
      .sort(function (a, b) {
        return b.grade - a.grade;
      });
    if (!list.length) {
      el.innerHTML =
        '<p class="text-sm text-onv">' +
        esc(t("dashboard.noGradesYet")) +
        "</p>";
      return;
    }

    el.innerHTML = list
      .map(function (c) {
        var bar =
          c.grade >= 85
            ? "bg-emerald-500"
            : c.grade >= 70
              ? "bg-sec"
              : "bg-amber-400";
        return (
          '<div><div class="flex justify-between text-xs font-semibold mb-1"><span class="text-pri">' +
          esc(c.code) +
          '</span><span class="text-onv">' +
          Math.round(c.grade) +
          "% · " +
          esc(gradeLetter(c.grade)) +
          "</span></div>" +
          '<div class="h-2 rounded-full bg-high overflow-hidden"><div class="h-full rounded-full ' +
          bar +
          '" style="width:' +
          window.qa.clamp(c.grade, 0, 100) +
          '%"></div></div></div>'
        );
      })
      .join("");
  }

  function renderDonut() {
    var list = state.data.courses.filter(function (c) {
      return c.hoursPerWeek > 0;
    });
    var total = sum(
      list.map(function (c) {
        return c.hoursPerWeek;
      }),
    );
    var ht = $("hoursTotal");
    if (ht) ht.textContent = Math.round(total * 10) / 10;

    window.qa.donut(
      $("donut"),
      list.map(function (c, i) {
        return {
          value: c.hoursPerWeek,
          color: COLORS[i % COLORS.length],
          title: t("dashboard.donutPointTitle", {
            code: c.code,
            hours: c.hoursPerWeek,
          }),
        };
      }),
    );

    var legend = $("legend");
    if (legend) {
      legend.innerHTML =
        list.length && total > 0
          ? list
              .map(function (c, i) {
                return (
                  '<div class="flex items-center justify-between"><span class="flex items-center gap-2"><i class="w-2.5 h-2.5 rounded-sm bg-' +
                  COLORS[i % COLORS.length] +
                  '"></i>' +
                  esc(c.code) +
                  '</span><span class="font-semibold text-pri">' +
                  esc(t("dashboard.donutHoursVal", { hours: c.hoursPerWeek })) +
                  ' <span class="text-onv font-normal">' +
                  esc(
                    t("dashboard.donutSharePct", {
                      pct: Math.round((c.hoursPerWeek / total) * 100),
                    }),
                  ) +
                  "</span></span></div>"
                );
              })
              .join("")
          : '<p class="text-sm text-onv">' +
            esc(t("dashboard.noStudyTime")) +
            "</p>";
    }
  }

  function renderAchievements() {
    var el = $("achievements");
    if (!el) return;
    var list = (state.data.achievements || [])
      .slice()
      .sort(function (a, b) {
        return new Date(b.earnedAt) - new Date(a.earnedAt);
      })
      .slice(0, 3);
    if (!list.length) {
      el.innerHTML =
        '<p class="text-sm text-onv">' +
        esc(t("dashboard.noAchievements")) +
        "</p>";
      return;
    }

    el.innerHTML = list
      .map(function (a) {
        return (
          '<div class="flex items-center gap-2 p-3 rounded-lg bg-low text-sm">' +
          '<span class="w-9 h-9 rounded-lg bg-sec text-onpri flex items-center justify-center"><span class="material-symbols-outlined">' +
          esc(a.icon || "military_tech") +
          "</span></span>" +
          '<div class="flex-1 min-w-0"><div class="font-semibold text-pri truncate" data-user>' +
          esc(a.name) +
          "</div>" +
          '<div class="text-[11px] text-onv">' +
          formatDate(a.earnedAt) +
          "</div></div>" +
          '<span class="text-xs font-bold text-emerald-600">' +
          esc(t("dashboard.pointsPlus", { points: a.points || 0 })) +
          "</span></div>"
        );
      })
      .join("");
  }

  function renderAll() {
    renderHeader();
    renderKpis();
    renderHeat();
    renderChart();
    renderCourses();
    renderReco();
    renderDeadlines();
    renderGrades();
    renderDonut();
    renderAchievements();
  }

  function refresh(showToast) {
    var seq = ++refreshSeq;
    var btn = $("syncBtn");
    if (btn) btn.disabled = true;
    return load()
      .then(function (d) {
        if (seq !== refreshSeq) return;
        state.data = d;
        renderAll();
        if (showToast) notify(t("dashboard.dataRefreshed"));
      })
      .catch(function (err) {
        if (seq !== refreshSeq) return;
        window.api.showLoadError(err, function () {
          refresh(false);
        });
      })
      .finally(function () {
        if (seq === refreshSeq && btn) btn.disabled = false;
      });
  }

  async function init() {
    var savedLang = read(CONFIG.langKey) === "ar" ? "ar" : "en";
    if (window.qaI18n && typeof window.qaI18n.init === "function") {
      i18n = await window.qaI18n.init(savedLang);
    }

    var sync = $("syncBtn");
    if (sync) {
      sync.addEventListener("click", function () {
        refresh(true);
      });
    }
    window.qa.onResize(function () {
      if (state.data) renderChart();
    });

    window.addEventListener("qa:prefs", async function (e) {
      var nextLang = e && e.detail && e.detail.lang;
      if (!nextLang || !i18n || typeof i18n.setLang !== "function") return;
      var seq = ++refreshSeq;
      await i18n.setLang(nextLang);
      if (seq === refreshSeq && state.data) renderAll();
    });

    refresh(false);
  }

  document.addEventListener("DOMContentLoaded", init);
})();
