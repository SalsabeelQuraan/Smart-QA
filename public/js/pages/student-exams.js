/* Smart QA - public/js/pages/student-exams.js
	Student exams: course filter, KPIs, exam-conflict warning, upcoming exams & quizzes
	(countdown, topics, readiness), past results table, score trend vs. class average,
	next-exam card, strengths & weak topics, learning outcomes performance, study tips,
	and schedule export (.ics).

	Matches student/exams.html (IDs: meta, courseSelect, export, kpis, conflictWarn, examTabs,
	upcomingList, examFilter, pastRows, tfoot, chart, chartLegend, nextExam, topicBars, clos,
	tipCount, tips).

		GET /api/student/exams -> {
		term?,
		courses: [{ id, code, name }],
		upcoming: [{ id, title, course (code), type ('exam'|'quiz'), date (ISO), weight (%),
						duration (min), hours?, room?, readiness? (0-100),
						topics: [{ name, mastery (0-100) }] }],
		overdue?: [{ id, title, course (code), type ('exam'|'quiz'), date (ISO), weight (%),
						duration (min), hours?, room?, readiness? (0-100),
						topics: [{ name, mastery (0-100) }] }],
		past: [{ id, title, course (code), type, date, weight, score (0-100), classAvg (0-100) }],
		topics?: [{ name, course, pct }],      (falls back to topics of upcoming exams)
		clos?: [{ code, course, text, pct }],
		tips?: [{ text }]                      (generated here when missing)
		}
	If the server is unreachable the page runs in demo mode with sample data.
*/
(function () {
  "use strict";

  var CONFIG = {
    endpoint: "/api/student/exams",
    langKey: "qa-lang",
    conflictHours: 48,
    useSampleOnError: !!(window.api && window.api.demoEnabled()),
  };

  var i18n = null;
  var prefsSeq = 0;
  var state = { data: null, course: "all", tab: "all", demo: false };

  function $(id) {
    return document.getElementById(id);
  }

  var esc = window.qa.esc;
  var notify = window.qa.notify;
  var kpi = window.qa.kpi;
  var read = window.qaStore.read;

  function t(key, params) {
    if (!i18n || typeof i18n.t !== "function") return key;
    return i18n.t(key, params);
  }

  function typeLabel(type) {
    return type === "quiz" ? t("exams.typeQuiz") : t("exams.typeExam");
  }

  function formatDate(d, withTime) {
    var date = new Date(d);
    if (isNaN(date.getTime())) return "";
    var opts = { day: "2-digit", month: "short" };
    if (withTime) {
      opts.hour = "2-digit";
      opts.minute = "2-digit";
    } else opts.year = "numeric";
    return date.toLocaleString(
      document.documentElement.lang === "ar" ? "ar" : "en-GB",
      opts,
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

  function countdown(d) {
    var n = daysUntil(d);
    if (n == null) return "";
    if (n < 0) return t("exams.countPast");
    if (n === 0) return t("exams.countToday");
    if (n === 1) return t("exams.countTomorrow");
    return t("exams.countInDays", { days: n });
  }

  function sampleData() {
    function at(n, h) {
      var d = new Date();
      d.setDate(d.getDate() + n);
      d.setHours(h, 0, 0, 0);
      return d.toISOString();
    }
    return {
      term: "Fall 2026",
      courses: [
        { id: 1, code: "CS301", name: "Database Systems" },
        { id: 2, code: "CS350", name: "Software Engineering" },
        { id: 3, code: "CS320", name: "Computer Networks" },
        { id: 4, code: "MATH240", name: "Discrete Mathematics" },
      ],
      upcoming: [
        {
          id: 1,
          title: "Quiz 2",
          course: "CS350",
          type: "quiz",
          date: at(3, 11),
          weight: 5,
          duration: 30,
          room: "IT-110",
          topics: [
            { name: "Design patterns", mastery: 72 },
            { name: "Unit testing", mastery: 55 },
          ],
        },
        {
          id: 2,
          title: "Midterm Exam",
          course: "CS320",
          type: "exam",
          date: at(8, 13),
          weight: 25,
          duration: 90,
          room: "IT-305",
          topics: [
            { name: "OSI & TCP/IP", mastery: 82 },
            { name: "Routing", mastery: 48 },
            { name: "Subnetting", mastery: 60 },
            { name: "Network security", mastery: 40 },
          ],
        },
        {
          id: 3,
          title: "Midterm Exam",
          course: "CS301",
          type: "exam",
          date: at(9, 9),
          weight: 25,
          duration: 90,
          room: "IT-204",
          topics: [
            { name: "Relational model", mastery: 94 },
            { name: "SQL queries", mastery: 78 },
            { name: "Normalization", mastery: 81 },
            { name: "Indexing", mastery: 52 },
          ],
        },
        {
          id: 4,
          title: "Quiz 3",
          course: "MATH240",
          type: "quiz",
          date: at(14, 9),
          weight: 5,
          duration: 30,
          room: "SC-102",
          topics: [
            { name: "Counting techniques", mastery: 85 },
            { name: "Graph basics", mastery: 70 },
          ],
        },
      ],
      overdue: [],
      past: [
        {
          id: 11,
          title: "Quiz 1",
          course: "CS301",
          type: "quiz",
          date: at(-35, 9),
          weight: 5,
          score: 90,
          classAvg: 76,
        },
        {
          id: 12,
          title: "Quiz 1",
          course: "CS350",
          type: "quiz",
          date: at(-30, 11),
          weight: 5,
          score: 72,
          classAvg: 74,
        },
        {
          id: 13,
          title: "Quiz 1",
          course: "CS320",
          type: "quiz",
          date: at(-24, 13),
          weight: 5,
          score: 64,
          classAvg: 70,
        },
        {
          id: 14,
          title: "Quiz 2",
          course: "CS301",
          type: "quiz",
          date: at(-16, 9),
          weight: 5,
          score: 82,
          classAvg: 73,
        },
        {
          id: 15,
          title: "Quiz 1",
          course: "MATH240",
          type: "quiz",
          date: at(-12, 9),
          weight: 5,
          score: 93,
          classAvg: 80,
        },
        {
          id: 16,
          title: "Quiz 2",
          course: "CS320",
          type: "quiz",
          date: at(-6, 13),
          weight: 5,
          score: 70,
          classAvg: 68,
        },
      ],
      topics: [],
      clos: [
        {
          code: "CLO1",
          course: "CS301",
          text: "Explain core database concepts",
          pct: 92,
        },
        {
          code: "CLO4",
          course: "CS301",
          text: "Compare relational and NoSQL models",
          pct: 48,
        },
        {
          code: "CLO3",
          course: "CS350",
          text: "Design and run test plans",
          pct: 58,
        },
        {
          code: "CLO2",
          course: "CS320",
          text: "Configure basic routing",
          pct: 52,
        },
        {
          code: "CLO1",
          course: "MATH240",
          text: "Use propositional and predicate logic",
          pct: 94,
        },
      ],
      tips: [],
    };
  }

  function normalize(raw) {
    raw = raw || {};
    function fix(e) {
      return {
        id: e.id,
        title: e.title || e.name || "",
        course: e.course || e.courseCode || "",
        type: e.type === "quiz" ? "quiz" : "exam",
        date: e.date || e.dueAt || "",
        weight: Number(e.weight) || 0,
        duration: Number(e.duration) || 0,
        hours: Number(e.hours) || 0,
        room: e.room || "",
        readiness: e.readiness != null ? Number(e.readiness) : null,
        topics: (e.topics || []).map(function (tp) {
          return {
            name: tp.name || "",
            mastery: Number(tp.mastery != null ? tp.mastery : tp.pct) || 0,
          };
        }),
        score: e.score != null ? Number(e.score) : null,
        classAvg: e.classAvg != null ? Number(e.classAvg) : null,
      };
    }
    return {
      term: raw.term || "",
      courses: raw.courses || [],
      upcoming: (raw.upcoming || []).map(fix),
      overdue: (raw.overdue || []).map(fix),
      past: (raw.past || []).map(fix),
      topics: raw.topics || [],
      clos: raw.clos || [],
      tips: raw.tips || [],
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
        if (!state.demo) notify(t("exams.demoMode"));
        state.demo = true;
        return normalize(sampleData());
      });
  }

  function inCourse(item) {
    return state.course === "all" || item.course === state.course;
  }

  function upcomingAll() {
    return state.data.upcoming
      .filter(inCourse)
      .filter(function (e) {
        var n = daysUntil(e.date);
        return n == null || n >= 0;
      })
      .sort(function (a, b) {
        return new Date(a.date) - new Date(b.date);
      });
  }

  function overdueAll() {
    return (state.data.overdue || []).filter(inCourse).sort(function (a, b) {
      return new Date(b.date) - new Date(a.date);
    });
  }

  function upcomingShown() {
    return upcomingAll().filter(function (e) {
      return state.tab === "all" || e.type === state.tab;
    });
  }

  function overdueShown() {
    return overdueAll().filter(function (e) {
      return state.tab === "all" || e.type === state.tab;
    });
  }

  function pastAll() {
    return state.data.past.filter(inCourse).sort(function (a, b) {
      return new Date(a.date) - new Date(b.date);
    });
  }

  function readinessOf(e) {
    if (e.readiness != null)
      return window.qa.clamp(Math.round(e.readiness), 0, 100);
    return e.topics.length
      ? Math.round(
          window.qa.mean(
            e.topics.map(function (tp) {
              return tp.mastery;
            }),
          ),
        )
      : 0;
  }

  function topicPool() {
    var base = state.data.topics.filter(inCourse).map(function (tp) {
      return { name: tp.name, course: tp.course, pct: Number(tp.pct) || 0 };
    });
    if (base.length) return base;
    var map = {};
    upcomingAll().forEach(function (e) {
      e.topics.forEach(function (tp) {
        var key = e.course + "|" + tp.name;
        map[key] = { name: tp.name, course: e.course, pct: tp.mastery };
      });
    });
    return Object.keys(map).map(function (k) {
      return map[k];
    });
  }

  function conflicts() {
    var list = upcomingAll().filter(function (e) {
      return !isNaN(new Date(e.date).getTime());
    });
    var out = [];
    for (var i = 0; i < list.length - 1; i++) {
      var gap = (new Date(list[i + 1].date) - new Date(list[i].date)) / 3600000;
      if (gap <= CONFIG.conflictHours)
        out.push([list[i], list[i + 1], Math.max(Math.round(gap), 0)]);
    }
    return out;
  }

  function resultOf(p) {
    if (p.score == null || p.classAvg == null) return "none";
    var diff = p.score - p.classAvg;
    if (diff >= 3) return "above";
    if (diff <= -3) return "below";
    return "near";
  }

  function renderHeader() {
    document.title = t("exams.pageTitle");

    var sel = $("courseSelect");
    if (sel) {
      sel.innerHTML =
        '<option value="all">' +
        esc(t("exams.allCourses")) +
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
    var meta = $("meta");
    if (meta) {
      var up = upcomingAll();
      var next = up[0];
      meta.textContent = [
        state.data.term,
        t("exams.metaSummary", { upcoming: up.length }),
        next
          ? t("exams.metaNext", {
              title: next.title,
              course: next.course,
              when: countdown(next.date),
            })
          : t("exams.nothingScheduled"),
      ]
        .filter(Boolean)
        .join(" · ");
    }
  }

  function renderKpis() {
    var el = $("kpis");
    if (!el) return;
    var up = upcomingAll();
    var past = pastAll().filter(function (p) {
      return p.score != null;
    });
    var next = up[0];
    var avg = past.length
      ? Math.round(
          window.qa.mean(
            past.map(function (p) {
              return p.score;
            }),
          ),
        )
      : null;
    var withAvg = past.filter(function (p) {
      return p.classAvg != null;
    });
    var diff = withAvg.length
      ? Math.round(
          window.qa.mean(
            withAvg.map(function (p) {
              return p.score - p.classAvg;
            }),
          ),
        )
      : null;
    var ready = up.length
      ? Math.round(window.qa.mean(up.map(readinessOf)))
      : null;

    el.innerHTML =
      kpi(
        "event_upcoming",
        t("exams.kpiUpcomingTitle"),
        up.length,
        next
          ? t("exams.kpiNextWhen", { when: countdown(next.date) })
          : t("exams.nothingScheduled"),
        "",
      ) +
      kpi(
        "percent",
        t("exams.kpiAvgTitle"),
        avg != null ? avg + "%" : "—",
        t(
          past.length === 1
            ? "exams.kpiPastSubSingular"
            : "exams.kpiPastSubPlural",
          { count: past.length },
        ),
        avg != null && avg < 65 ? "bad" : avg >= 85 ? "good" : "",
      ) +
      kpi(
        "compare_arrows",
        t("exams.kpiDiffTitle"),
        diff != null
          ? t("exams.ptsSuffix", { val: (diff > 0 ? "+" : "") + diff })
          : "—",
        t("exams.kpiDiffSub"),
        diff != null && diff < 0 ? "warn" : diff > 0 ? "good" : "",
      ) +
      kpi(
        "task_alt",
        t("exams.kpiReadyTitle"),
        ready != null ? ready + "%" : "—",
        t("exams.kpiReadySub"),
        ready != null && ready < 60 ? "warn" : "",
      );
  }

  function renderConflicts() {
    var el = $("conflictWarn");
    if (!el) return;
    var list = conflicts();
    el.innerHTML = list.length
      ? list
          .map(function (c) {
            return (
              '<div class="flex gap-2 p-3 rounded-lg bg-errc text-err text-sm"><span class="material-symbols-outlined">warning</span>' +
              "<div><b>" +
              esc(
                t("exams.conflictTitle", {
                  courseA: c[0].course,
                  titleA: c[0].title,
                  courseB: c[1].course,
                  titleB: c[1].title,
                  hours: c[2],
                }),
              ) +
              "</b>" +
              '<p class="text-xs">' +
              esc(t("exams.conflictDesc")) +
              "</p></div></div>"
            );
          })
          .join("")
      : "";
  }

  function renderTabs() {
    var el = $("examTabs");
    if (!el) return;
    var all = upcomingAll().concat(overdueAll());
    var tabs = [
      { key: "all", label: t("exams.tabAll"), count: all.length },
      {
        key: "exam",
        label: t("exams.tabExams"),
        count: all.filter(function (e) {
          return e.type === "exam";
        }).length,
      },
      {
        key: "quiz",
        label: t("exams.tabQuizzes"),
        count: all.filter(function (e) {
          return e.type === "quiz";
        }).length,
      },
    ];
    el.innerHTML = tabs
      .map(function (tabItem) {
        var on = state.tab === tabItem.key;
        return (
          '<button type="button" data-tab="' +
          tabItem.key +
          '" aria-pressed="' +
          (on ? "true" : "false") +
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

  function renderUpcoming() {
    var el = $("upcomingList");
    if (!el) return;
    var ovList = overdueShown();
    var list = upcomingShown();
    if (!ovList.length && !list.length) {
      el.innerHTML =
        '<div class="p-8 text-center text-onv text-sm">' +
        esc(t("exams.noUpcomingAssessments")) +
        "</div>";
      return;
    }

    var awaitingLabel = t("exams.awaitingGrade");

    var overdueHtml = ovList
      .map(function (e) {
        return (
          '<article class="p-4 rounded-xl bg-errc text-err border border-err/30 flex flex-col gap-3 border-s-4 border-s-err">' +
          '<div class="flex items-start justify-between gap-3"><div class="min-w-0">' +
          '<div class="text-[11px] font-semibold opacity-90">' +
          esc(e.course) +
          " · " +
          esc(typeLabel(e.type)) +
          (e.weight
            ? " · " + esc(t("exams.weightOfGrade", { weight: e.weight }))
            : "") +
          '</div><h3 class="font-semibold" data-user>' +
          esc(e.title) +
          "</h3>" +
          '<div class="text-xs opacity-90 flex flex-wrap gap-x-3 gap-y-0.5 mt-0.5">' +
          '<span class="inline-flex items-center gap-1"><span class="material-symbols-outlined" style="font-size:16px">event</span>' +
          formatDate(e.date, true) +
          "</span>" +
          (e.duration
            ? '<span class="inline-flex items-center gap-1"><span class="material-symbols-outlined" style="font-size:16px">timer</span>' +
              esc(t("exams.durationMin", { min: e.duration })) +
              "</span>"
            : "") +
          (e.hours
            ? '<span class="inline-flex items-center gap-1"><span class="material-symbols-outlined" style="font-size:16px">schedule</span>' +
              esc(t("exams.prepHours", { hours: e.hours })) +
              "</span>"
            : "") +
          (e.room
            ? '<span class="inline-flex items-center gap-1"><span class="material-symbols-outlined" style="font-size:16px">location_on</span>' +
              esc(e.room) +
              "</span>"
            : "") +
          "</div></div>" +
          '<span class="px-2.5 py-1 rounded-lg text-xs font-bold whitespace-nowrap bg-err text-white">' +
          esc(awaitingLabel) +
          "</span></div></article>"
        );
      })
      .join("");

    var upcomingHtml = list
      .map(function (e) {
        var n = daysUntil(e.date);
        var soon = n != null && n <= 3;
        var r = readinessOf(e);
        var rBar =
          r >= 75 ? "bg-emerald-500" : r >= 55 ? "bg-amber-400" : "bg-err";
        var chips = e.topics
          .slice(0, 5)
          .map(function (tp) {
            var cls =
              tp.mastery >= 75
                ? "bg-emerald-100 text-emerald-900"
                : tp.mastery >= 55
                  ? "bg-amber-100 text-amber-900"
                  : "bg-errc text-err";
            return (
              '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold ' +
              cls +
              '" title="' +
              esc(t("exams.masteryTitle", { pct: tp.mastery })) +
              '" data-user>' +
              esc(tp.name) +
              "</span>"
            );
          })
          .join("");
        return (
          '<article class="p-4 rounded-xl bg-low flex flex-col gap-3 ' +
          (soon ? "border-s-4 border-err" : "") +
          '">' +
          '<div class="flex items-start justify-between gap-3"><div class="min-w-0">' +
          '<div class="text-[11px] font-semibold text-onv">' +
          esc(e.course) +
          " · " +
          esc(typeLabel(e.type)) +
          (e.weight
            ? " · " + esc(t("exams.weightOfGrade", { weight: e.weight }))
            : "") +
          '</div><h3 class="font-semibold text-pri" data-user>' +
          esc(e.title) +
          "</h3>" +
          '<div class="text-xs text-onv flex flex-wrap gap-x-3 gap-y-0.5 mt-0.5">' +
          '<span class="inline-flex items-center gap-1"><span class="material-symbols-outlined" style="font-size:16px">event</span>' +
          formatDate(e.date, true) +
          "</span>" +
          (e.duration
            ? '<span class="inline-flex items-center gap-1"><span class="material-symbols-outlined" style="font-size:16px">timer</span>' +
              esc(t("exams.durationMin", { min: e.duration })) +
              "</span>"
            : "") +
          (e.hours
            ? '<span class="inline-flex items-center gap-1"><span class="material-symbols-outlined" style="font-size:16px">schedule</span>' +
              esc(t("exams.prepHours", { hours: e.hours })) +
              "</span>"
            : "") +
          (e.room
            ? '<span class="inline-flex items-center gap-1"><span class="material-symbols-outlined" style="font-size:16px">location_on</span>' +
              esc(e.room) +
              "</span>"
            : "") +
          "</div></div>" +
          '<span class="px-2 py-1 rounded-lg text-xs font-bold whitespace-nowrap ' +
          (soon ? "bg-errc text-err" : "bg-high text-pri") +
          '">' +
          esc(countdown(e.date)) +
          "</span></div>" +
          (chips
            ? '<div class="flex flex-wrap gap-1.5">' + chips + "</div>"
            : "") +
          '<div><div class="flex justify-between text-[11px] font-semibold mb-1"><span class="text-onv">' +
          esc(t("exams.readinessLabel")) +
          '</span><span class="text-pri">' +
          r +
          "%</span></div>" +
          '<div class="h-2 rounded-full bg-high overflow-hidden"><div class="h-full rounded-full ' +
          rBar +
          '" style="width:' +
          r +
          '%"></div></div></div>' +
          '<div class="flex justify-end"><a href="planner.html" class="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-pri text-onpri text-sm font-semibold hover:opacity-90">' +
          '<span class="material-symbols-outlined" style="font-size:18px">event_note</span>' +
          esc(t("exams.planStudyBtn")) +
          "</a></div></article>"
        );
      })
      .join("");

    el.innerHTML = overdueHtml + upcomingHtml;
  }

  function resultBadge(p) {
    var r = resultOf(p);
    var map = {
      above: ["bg-emerald-100 text-emerald-900", t("exams.resAbove")],
      near: ["bg-high text-onv", t("exams.resNear")],
      below: ["bg-amber-100 text-amber-900", t("exams.resBelow")],
      none: ["bg-high text-onv", "—"],
    };
    return (
      '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold ' +
      map[r][0] +
      '">' +
      esc(map[r][1]) +
      "</span>"
    );
  }

  function renderPast() {
    var body = $("pastRows");
    if (!body) return;
    var q = ($("examFilter") ? $("examFilter").value : "").trim().toLowerCase();
    var all = pastAll().slice().reverse();
    var list = all.filter(function (p) {
      return (
        !q ||
        (p.title + " " + p.course + " " + typeLabel(p.type))
          .toLowerCase()
          .indexOf(q) >= 0
      );
    });

    if (!list.length) {
      body.innerHTML =
        '<tr><td colspan="8" class="p-6 text-center text-onv">' +
        esc(t("exams.noPastResults")) +
        "</td></tr>";
    } else {
      body.innerHTML = list
        .map(function (p) {
          var sCls =
            p.score == null
              ? "text-onv"
              : p.score >= 85
                ? "text-emerald-600"
                : p.score >= 65
                  ? "text-pri"
                  : "text-err";
          return (
            '<tr class="hover:bg-low">' +
            '<td class="p-3"><div class="font-semibold text-pri" data-user>' +
            esc(p.title) +
            '</div><div class="text-[11px] text-onv">' +
            esc(typeLabel(p.type)) +
            "</div></td>" +
            '<td class="p-3">' +
            esc(p.course) +
            "</td>" +
            '<td class="p-3 whitespace-nowrap">' +
            formatDate(p.date) +
            "</td>" +
            '<td class="p-3">' +
            (p.weight ? p.weight + "%" : "—") +
            "</td>" +
            '<td class="p-3 font-bold ' +
            sCls +
            '">' +
            (p.score != null ? Math.round(p.score) + "%" : "—") +
            "</td>" +
            '<td class="p-3">' +
            (p.classAvg != null ? Math.round(p.classAvg) + "%" : "—") +
            "</td>" +
            '<td class="p-3">' +
            resultBadge(p) +
            '</td><td class="p-3 text-end"><button type="button" data-past="' +
            esc(p.id) +
            '" class="p-1.5 rounded-lg hover:bg-high" title="' +
            esc(t("exams.summaryTitle")) +
            '" aria-label="' +
            esc(t("exams.summaryTitle")) +
            '"><span class="material-symbols-outlined">insights</span></button></td></tr>'
          );
        })
        .join("");
    }
    var foot = $("tfoot");
    if (foot) {
      foot.textContent = t("exams.showingResults", {
        shown: list.length,
        total: all.length,
      });
    }
  }

  function renderChart() {
    var svg = $("chart");
    var legend = $("chartLegend");
    var list = pastAll().filter(function (p) {
      return p.score != null;
    });

    if (svg) {
      var S = window.qa.size(svg, 800, 200),
        W = Math.max(80, S.W),
        H = Math.max(60, S.H),
        pad = 16;
      if (list.length < 1) {
        svg.innerHTML =
          '<text x="' +
          W / 2 +
          '" y="' +
          H / 2 +
          '" text-anchor="middle" fill="currentColor" class="text-onv" font-size="14">' +
          esc(t("exams.noChartResults")) +
          "</text>";
      } else {
        var step = list.length > 1 ? (W - pad * 2) / (list.length - 1) : 0;
        var xAt = function (i) {
          return list.length > 1 ? pad + i * step : W / 2;
        };
        var yAt = function (v) {
          return H - pad - (window.qa.clamp(v, 0, 100) / 100) * (H - pad * 2);
        };

        var grid = [25, 50, 75]
          .map(function (v) {
            return (
              '<line x1="' +
              pad +
              '" x2="' +
              (W - pad) +
              '" y1="' +
              yAt(v) +
              '" y2="' +
              yAt(v) +
              '" stroke="currentColor" class="text-out" stroke-dasharray="3 5" opacity="0.35"></line>'
            );
          })
          .join("");

        var you = list
          .map(function (p, i) {
            return xAt(i).toFixed(1) + "," + yAt(p.score).toFixed(1);
          })
          .join(" ");
        var avgPts = list
          .map(function (p, i) {
            return p.classAvg != null
              ? xAt(i).toFixed(1) + "," + yAt(p.classAvg).toFixed(1)
              : null;
          })
          .filter(Boolean)
          .join(" ");

        svg.innerHTML =
          grid +
          (avgPts
            ? '<polyline points="' +
              avgPts +
              '" fill="none" stroke="currentColor" class="text-onv" stroke-width="2" stroke-dasharray="6 5" opacity="0.8"></polyline>'
            : "") +
          '<polyline points="' +
          you +
          '" fill="none" stroke="currentColor" class="text-sec" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"></polyline>' +
          list
            .map(function (p, i) {
              var cls =
                p.classAvg != null && p.score < p.classAvg - 2
                  ? "text-amber-500"
                  : "text-sec";
              var pointTitle =
                t("exams.chartPointTitle", {
                  course: p.course,
                  title: p.title,
                  score: Math.round(p.score),
                }) +
                (p.classAvg != null
                  ? t("exams.chartClassAvgPart", {
                      avg: Math.round(p.classAvg),
                    })
                  : "");
              return (
                '<circle cx="' +
                xAt(i).toFixed(1) +
                '" cy="' +
                yAt(p.score).toFixed(1) +
                '" r="4" fill="currentColor" class="' +
                cls +
                '"><title>' +
                esc(pointTitle) +
                "</title></circle>"
              );
            })
            .join("");
      }
    }
    if (legend) {
      legend.innerHTML =
        '<span class="flex items-center gap-1"><i class="w-4 h-0.5 bg-sec"></i>' +
        esc(t("exams.legendYourScore")) +
        '</span><span class="flex items-center gap-1"><i class="w-4 h-0.5 bg-out"></i>' +
        esc(t("exams.legendClassAvg")) +
        '</span><span class="flex items-center gap-1"><i class="w-2.5 h-2.5 rounded-full bg-amber-400"></i>' +
        esc(t("exams.legendBelowAvg")) +
        "</span>";
    }
  }

  function renderNext() {
    var el = $("nextExam");
    if (!el) return;
    var e = upcomingAll()[0];
    if (!e) {
      el.innerHTML =
        '<div class="flex justify-between text-[11px]"><span class="px-2 py-0.5 rounded-full bg-white/15 font-semibold">' +
        esc(t("exams.nextBadge", { type: t("exams.typeExam") })) +
        "</span>" +
        '<span class="material-symbols-outlined">celebration</span></div>' +
        '<div class="text-lg font-semibold">' +
        esc(t("exams.nextNothingTitle")) +
        "</div>" +
        '<p class="text-sm text-slate-300">' +
        esc(t("exams.nextNothingDesc")) +
        "</p>";
      return;
    }
    var n = daysUntil(e.date);
    var weak = e.topics.slice().sort(function (a, b) {
      return a.mastery - b.mastery;
    })[0];
    var dayText =
      n === 0
        ? t("exams.countToday")
        : n === 1
          ? t("exams.countSingleDay")
          : t("exams.countInDays", { days: n });
    el.innerHTML =
      '<div class="flex justify-between text-[11px]"><span class="px-2 py-0.5 rounded-full bg-white/15 font-semibold">' +
      esc(t("exams.nextBadge", { type: typeLabel(e.type) })) +
      "</span>" +
      '<span class="material-symbols-outlined">alarm</span></div>' +
      '<div class="text-4xl font-bold">' +
      esc(dayText) +
      '</div><div><div class="text-lg font-semibold" data-user>' +
      esc(e.title) +
      '</div><div class="text-sm text-slate-300">' +
      esc(e.course) +
      " · " +
      formatDate(e.date, true) +
      "</div></div>" +
      (weak
        ? '<p class="text-sm text-slate-300">' +
          esc(
            t("exams.focusWeakTopic", {
              name: weak.name,
              pct: weak.mastery,
            }),
          ) +
          "</p>"
        : "") +
      '<a href="planner.html" class="self-start px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-sm font-semibold">' +
      esc(t("exams.planStudyTimeBtn")) +
      "</a>";
  }

  function renderTopics() {
    var el = $("topicBars");
    if (!el) return;
    var pool = topicPool().sort(function (a, b) {
      return a.pct - b.pct;
    });
    if (!pool.length) {
      el.innerHTML =
        '<p class="text-sm text-onv">' + esc(t("exams.noTopicData")) + "</p>";
      return;
    }

    var weak = pool.slice(0, 3);
    var strong = pool
      .slice(-3)
      .reverse()
      .filter(function (tp) {
        return weak.indexOf(tp) < 0;
      });
    var row = function (tp) {
      var bar =
        tp.pct >= 75
          ? "bg-emerald-500"
          : tp.pct >= 55
            ? "bg-amber-400"
            : "bg-err";
      return (
        '<div><div class="flex justify-between gap-2 text-xs font-semibold mb-1"><span class="text-pri truncate" data-user>' +
        esc(tp.name) +
        ' <span class="text-onv font-normal">' +
        esc(tp.course) +
        '</span></span><span class="text-onv">' +
        Math.round(tp.pct) +
        "%</span></div>" +
        '<div class="h-2 rounded-full bg-high overflow-hidden"><div class="h-full rounded-full ' +
        bar +
        '" style="width:' +
        window.qa.clamp(tp.pct, 0, 100) +
        '%"></div></div></div>'
      );
    };
    el.innerHTML =
      '<div class="text-[11px] uppercase font-semibold text-err">' +
      esc(t("exams.needsWorkLabel")) +
      "</div>" +
      weak.map(row).join("") +
      (strong.length
        ? '<div class="text-[11px] uppercase font-semibold text-emerald-600 pt-1">' +
          esc(t("exams.strengthsLabel")) +
          "</div>" +
          strong.map(row).join("")
        : "");
  }

  function renderClos() {
    var el = $("clos");
    if (!el) return;
    var list = state.data.clos
      .filter(inCourse)
      .map(function (c) {
        return {
          code: c.code,
          course: c.course,
          text: c.text,
          pct: Number(c.pct) || 0,
        };
      })
      .sort(function (a, b) {
        return a.pct - b.pct;
      })
      .slice(0, 6);
    if (!list.length) {
      el.innerHTML =
        '<p class="text-sm text-onv">' + esc(t("exams.noClosData")) + "</p>";
      return;
    }

    el.innerHTML = list
      .map(function (c) {
        var bar =
          c.pct >= 75
            ? "bg-emerald-500"
            : c.pct >= 50
              ? "bg-amber-400"
              : "bg-err";
        return (
          '<div><div class="flex justify-between gap-2 text-xs font-semibold mb-1"><span class="text-pri">' +
          esc(c.course + " · " + c.code) +
          ' <span class="text-onv font-normal" data-user>' +
          esc(c.text) +
          '</span></span><span class="text-onv">' +
          c.pct +
          "%</span></div>" +
          '<div class="h-2 rounded-full bg-high overflow-hidden"><div class="h-full rounded-full ' +
          bar +
          '" style="width:' +
          window.qa.clamp(c.pct, 0, 100) +
          '%"></div></div></div>'
        );
      })
      .join("");
  }

  function buildTips() {
    var server = state.data.tips
      .map(function (tp) {
        return typeof tp === "string" ? tp : tp.text;
      })
      .filter(Boolean);
    if (server.length) return server;

    var tips = [];
    var up = upcomingAll();
    var next = up[0];
    var pool = topicPool().sort(function (a, b) {
      return a.pct - b.pct;
    });
    if (conflicts().length) tips.push(t("exams.tipConflict"));
    if (pool[0] && pool[0].pct < 60) {
      tips.push(
        t("exams.tipWeakTopic", {
          name: pool[0].name,
          course: pool[0].course,
          pct: Math.round(pool[0].pct),
        }),
      );
    }
    if (next && daysUntil(next.date) <= 3) {
      tips.push(
        t("exams.tipSoonExam", {
          course: next.course,
          title: next.title,
          when: countdown(next.date),
        }),
      );
    }
    var below = pastAll().filter(function (p) {
      return resultOf(p) === "below";
    });
    if (below.length) {
      tips.push(
        t(
          below.length === 1
            ? "exams.tipBelowAvgSingular"
            : "exams.tipBelowAvgPlural",
          { count: below.length },
        ),
      );
    }
    tips.push(t("exams.tipStudyHabit"));
    return tips.slice(0, 5);
  }

  function renderTips() {
    var tips = buildTips();
    var count = $("tipCount");
    if (count) count.textContent = tips.length;
    var el = $("tips");
    if (!el) return;
    el.innerHTML = tips
      .map(function (tipText) {
        return (
          '<div class="flex gap-2 p-3 rounded-lg bg-low text-sm"><span class="material-symbols-outlined text-sec">lightbulb</span><span class="text-onv" data-user>' +
          esc(tipText) +
          "</span></div>"
        );
      })
      .join("");
  }

  function renderAll() {
    renderHeader();
    renderKpis();
    renderConflicts();
    renderTabs();
    renderUpcoming();
    renderPast();
    renderChart();
    renderNext();
    renderTopics();
    renderClos();
    renderTips();
  }

  function icsDate(d) {
    var date = d instanceof Date ? d : new Date(d);
    if (isNaN(date.getTime())) return "";
    return date
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(/\.\d{3}/, "");
  }

  function icsEscape(s) {
    return String(s || "")
      .replace(/\\/g, "\\\\")
      .replace(/;/g, "\\;")
      .replace(/,/g, "\\,")
      .replace(/\r?\n/g, "\\n");
  }

  function exportSchedule() {
    var list = upcomingAll();
    if (!list.length) {
      notify(t("exams.noExportItems"));
      return;
    }
    var now = icsDate(new Date());
    var lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Smart QA//Exams//EN",
      "CALSCALE:GREGORIAN",
    ];
    var exportedCount = 0;
    list.forEach(function (e, i) {
      var start = new Date(e.date);
      if (isNaN(start.getTime())) return;
      exportedCount++;
      var durMs = (Number(e.duration) || 60) * 60000;
      var end = new Date(start.getTime() + durMs);
      var summary =
        (e.course ? e.course + " " : "") + (e.title || typeLabel(e.type));
      lines.push(
        "BEGIN:VEVENT",
        "UID:smart-qa-exam-" + (e.id != null ? e.id : i) + "@smartqa.local",
        "DTSTAMP:" + now,
        "DTSTART:" + icsDate(start),
        "DTEND:" + icsDate(end),
        "SUMMARY:" + icsEscape(summary),
      );
      if (e.room) lines.push("LOCATION:" + icsEscape(e.room));
      if (e.weight) {
        lines.push(
          "DESCRIPTION:" +
            icsEscape(t("exams.icsWeightDesc", { weight: e.weight })),
        );
      }
      lines.push("END:VEVENT");
    });
    if (!exportedCount) {
      notify(t("exams.noExportItems"));
      return;
    }
    lines.push("END:VCALENDAR");

    var blob = new Blob([lines.join("\r\n")], {
      type: "text/calendar;charset=utf-8",
    });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download =
      "smart-qa-exams" +
      (state.course !== "all" ? "-" + state.course.toLowerCase() : "") +
      ".ics";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1000);
    notify(t("exams.exportedToast", { count: exportedCount }));
  }

  function loadAndRender() {
    return load()
      .then(function (d) {
        state.data = d;
        renderAll();
      })
      .catch(function (err) {
        window.api.showLoadError(err, loadAndRender);
      });
  }

  async function init() {
    var savedLang = read(CONFIG.langKey) === "ar" ? "ar" : "en";
    if (window.qaI18n && typeof window.qaI18n.init === "function") {
      i18n = await window.qaI18n.init(savedLang);
    }

    var courseSel = $("courseSelect");
    if (courseSel) {
      courseSel.addEventListener("change", function () {
        state.course = courseSel.value || "all";
        if (state.data) renderAll();
      });
    }

    var tabs = $("examTabs");
    if (tabs) {
      tabs.addEventListener("click", function (e) {
        var b = e.target.closest("[data-tab]");
        if (!b) return;
        state.tab = b.getAttribute("data-tab");
        renderTabs();
        renderUpcoming();
      });
    }

    var filter = $("examFilter");
    if (filter) {
      filter.addEventListener("input", function () {
        if (state.data) renderPast();
      });
    }

    var exp = $("export");
    if (exp) exp.addEventListener("click", exportSchedule);

    var pastBody = $("pastRows");
    if (pastBody) {
      pastBody.addEventListener("click", function (e) {
        var b = e.target.closest("[data-past]");
        if (!b || !state.data) return;
        var item = state.data.past.filter(function (x) {
          return String(x.id) === b.getAttribute("data-past");
        })[0];
        if (!item) return;
        var diff =
          item.score != null && item.classAvg != null
            ? Math.round(item.score - item.classAvg)
            : null;
        var scoreStr = item.score != null ? Math.round(item.score) + "%" : "—";
        var avgStr =
          item.classAvg != null
            ? t("exams.pastSummaryAvg", { pct: Math.round(item.classAvg) })
            : "—";
        var diffPart =
          diff != null
            ? t("exams.pastSummaryDiff", {
                diff: (diff > 0 ? "+" : "") + diff,
              })
            : "";
        notify(
          t("exams.pastSummaryToast", {
            course: item.course,
            title: item.title,
            score: scoreStr,
            avg: avgStr,
            diffPart: diffPart,
          }),
        );
      });
    }

    window.qa.onResize(function () {
      if (state.data) renderChart();
    });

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
