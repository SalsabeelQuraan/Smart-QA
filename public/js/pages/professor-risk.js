/* Smart QA - public/js/pages/professor-risk.js
	Student workload & risk: KPIs, workload-vs-performance scatter, average workload curve,
	at-risk students table (search + level filter), risk distribution donut, top risk factors,
	early warning alerts, interventions, notify / export.

	Matches professor/risk.html (IDs: meta, riskCourse, export, notifyAll, kpis, scatter, chart,
	chartStats, stFilter, riskLevel, stRows, tfoot, reco, donut, stCount, legend, factors,
	alertCount, alerts, intCount, interventions).

		GET  /api/professor/risk?course=<id>        -> { courses, students, weeklyWorkload, factors, alerts, interventions }
		POST /api/professor/risk/notify             body { studentIds: [...] }          -> { notified: n }
		POST /api/professor/risk/interventions      body { studentId, type }            -> { intervention }
	Student = { id, name, studentId, course, risk (0-100), grade (0-100), attendance (0-100),
				workload (hours/week), trend (signed change in grade), notified? }
	Factor = { label, pct }    Alert = { severity, title, text }
	Intervention = { id, student, type, status ('planned'|'done'), date }
	If the server is unreachable the page runs in demo mode with sample data.
*/
(function () {
  "use strict";

  var CONFIG = {
    base: "/api/professor/risk",
    weeks: 16,
    maxHours: 40,
    levels: { high: 70, medium: 40 },
  };

  var LEVELS = {
    high: { label: "High", color: "err", badge: "bg-errc text-err" },
    medium: {
      label: "Medium",
      color: "amber-400",
      badge: "bg-amber-100 text-amber-900",
    },
    low: {
      label: "Low",
      color: "emerald-500",
      badge: "bg-emerald-100 text-emerald-900",
    },
  };

  var INTERVENTIONS = {
    email: "Email check-in",
    meeting: "Advising meeting",
    tutoring: "Tutoring referral",
  };

  var state = { data: null, course: "all", demo: false, nextId: 900 };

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

  function mean(a) {
    return Array.isArray(a) && a.length
      ? a.reduce(function (s, v) {
          return s + Number(v || 0);
        }, 0) / a.length
      : 0;
  }

  function formatDate(d) {
    var date = new Date(d);
    if (isNaN(date.getTime())) return "";
    return date.toLocaleDateString(
      document.documentElement.lang === "ar" ? "ar" : "en-GB",
      { day: "2-digit", month: "short" },
    );
  }

  function levelOf(risk) {
    risk = Number(risk) || 0;
    if (risk >= CONFIG.levels.high) return "high";
    if (risk >= CONFIG.levels.medium) return "medium";
    return "low";
  }

  function sampleData() {
    var rand = window.qa.rng(7);
    var names = [
      "Ahmad Khalil",
      "Lina Haddad",
      "Omar Nasser",
      "Sara Mansour",
      "Yousef Barakat",
      "Rana Qasem",
      "Khaled Saleh",
      "Noor Abdallah",
      "Tariq Zidan",
      "Dana Odeh",
      "Layth Hamdan",
      "Maya Jaber",
      "Zaid Rimawi",
      "Hiba Ayyad",
      "Fadi Masri",
      "Salma Tawil",
      "Amr Shaheen",
      "Reem Daoud",
    ];
    var students = names.map(function (n, i) {
      var workload = window.qa.round(8 + rand() * 26, 1);
      var attendance = Math.round(
        window.qa.clamp(96 - rand() * 45 - (workload > 24 ? 8 : 0), 40, 100),
      );
      var grade = Math.round(
        window.qa.clamp(
          92 -
            (workload - 8) * 1.1 -
            (100 - attendance) * 0.5 +
            (rand() - 0.5) * 14,
          30,
          98,
        ),
      );
      var risk = Math.round(
        window.qa.clamp(
          (100 - grade) * 0.9 +
            (100 - attendance) * 0.5 +
            (workload - 15) * 0.8,
          4,
          99,
        ),
      );
      return {
        id: i + 1,
        name: n,
        studentId: "2023" + (1000 + i * 37),
        course: i % 3 === 2 ? "CS350" : "CS301",
        risk: risk,
        grade: grade,
        attendance: attendance,
        workload: workload,
        trend: Math.round((rand() - 0.6) * 14),
        notified: false,
      };
    });
    return {
      courses: [
        { id: 1, code: "CS301", name: "Database Systems" },
        { id: 2, code: "CS350", name: "Software Engineering" },
      ],
      students: students,
      weeklyWorkload: [
        24, 30, 36, 42, 48, 55, 63, 86, 58, 44, 50, 70, 78, 84, 60, 38,
      ],
      factors: [
        { label: "Heavy weekly workload", pct: 74 },
        { label: "Low attendance", pct: 61 },
        { label: "Declining grade trend", pct: 52 },
        { label: "Missed deadlines", pct: 38 },
        { label: "Low quiz scores", pct: 29 },
      ],
      alerts: [
        {
          severity: "high",
          title: "Week 8 workload spike",
          text: "Average student workload reaches 86/100 during the midterm week.",
        },
        {
          severity: "medium",
          title: "Attendance dropping",
          text: "Attendance fell below 70% for several students over the last 3 weeks.",
        },
      ],
      interventions: [
        {
          id: 1,
          student: "Omar Nasser",
          type: "meeting",
          status: "planned",
          date: new Date(Date.now() + 2 * 86400000).toISOString(),
        },
        {
          id: 2,
          student: "Rana Qasem",
          type: "email",
          status: "done",
          date: new Date(Date.now() - 4 * 86400000).toISOString(),
        },
      ],
    };
  }

  function normalize(raw) {
    raw = raw || {};
    return {
      courses: raw.courses || [],
      students: (raw.students || []).map(function (s) {
        return {
          id: s.id,
          name: s.name || "",
          studentId: s.studentId || s.universityId || "",
          course: s.course || s.courseCode || "",
          risk: Number(s.risk != null ? s.risk : s.riskScore) || 0,
          grade: Number(s.grade != null ? s.grade : s.gradeAvg) || 0,
          attendance: s.attendance == null ? null : Number(s.attendance),
          workload: Number(s.workload) || 0,
          trend: Number(s.trend) || 0,
          notified: !!s.notified,
        };
      }),
      weeklyWorkload: (raw.weeklyWorkload || raw.workloadCurve || []).map(
        Number,
      ),
      factors: raw.factors || [],
      alerts: raw.alerts || [],
      interventions: raw.interventions || [],
    };
  }

  function load() {
    var url =
      CONFIG.base +
      (state.course !== "all"
        ? "?course=" + encodeURIComponent(state.course)
        : "");
    return request(url)
      .then(function (d) {
        state.data = normalize(d);
        state.demo = false;
      })
      .catch(function (err) {
        if (err && err.message === "unauthorized") throw err;
        if (!(window.api && window.api.demoEnabled())) throw err;
        if (!state.data || !state.demo)
          notify("Demo mode: server not reachable.");
        state.data = normalize(sampleData());
        state.demo = true;
      });
  }

  function courseStudents() {
    var list = state.data.students;
    if (!state.demo || state.course === "all") return list;
    var c = state.data.courses.filter(function (x) {
      return String(x.id) === String(state.course);
    })[0];
    return c
      ? list.filter(function (s) {
          return s.course === c.code;
        })
      : list;
  }

  function findStudent(id) {
    return state.data.students.filter(function (s) {
      return String(s.id) === String(id);
    })[0];
  }

  function counts(list) {
    var c = { high: 0, medium: 0, low: 0 };
    list.forEach(function (s) {
      c[levelOf(s.risk)]++;
    });
    return c;
  }

  function renderCourseSelect() {
    var sel = $("riskCourse");
    if (!sel || sel.dataset.ready) return;
    sel.innerHTML =
      '<option value="all">All courses</option>' +
      state.data.courses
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
    sel.dataset.ready = "1";
  }

  function renderMeta(list) {
    var meta = $("meta");
    if (!meta) return;
    var c = counts(list);
    meta.textContent =
      list.length +
      " students · " +
      c.high +
      " high risk · " +
      c.medium +
      " medium";
    var btn = $("notifyAll");
    if (btn) btn.disabled = !c.high;
  }

  function renderKpis(list) {
    var el = $("kpis");
    if (!el) return;
    var c = counts(list);
    var atRiskPct = list.length
      ? Math.round(((c.high + c.medium) / list.length) * 100)
      : 0;
    var avgWork = window.qa.round(
      mean(
        list.map(function (s) {
          return s.workload;
        }),
      ),
      1,
    );
    var attList = list
      .filter(function (s) {
        return s.attendance != null;
      })
      .map(function (s) {
        return s.attendance;
      });
    var avgAtt = attList.length ? Math.round(mean(attList)) : null;

    el.innerHTML =
      kpi(
        "warning",
        "High risk",
        c.high,
        "Need immediate follow-up",
        c.high ? "bad" : "",
      ) +
      kpi(
        "groups",
        "At-risk share",
        atRiskPct + "%",
        c.high + c.medium + " of " + list.length + " students",
        atRiskPct >= 40 ? "bad" : atRiskPct >= 25 ? "warn" : "",
      ) +
      kpi(
        "schedule",
        "Avg. workload",
        avgWork + " h",
        "Hours per week",
        avgWork >= 24 ? "warn" : "",
      ) +
      kpi(
        "event_available",
        "Avg. attendance",
        avgAtt != null ? avgAtt + "%" : "—",
        avgAtt != null ? "Across selected students" : "No attendance data",
        avgAtt != null && avgAtt < 75 ? "warn" : "",
      );
  }

  function renderScatter(list) {
    var svg = $("scatter");
    if (!svg) return;
    var S = window.qa.size(svg, 800, 260),
      W = S.W,
      H = S.H,
      padL = 20,
      padR = 20,
      padT = 26,
      padB = 26;
    function x(h) {
      return (
        padL + window.qa.clamp(h / CONFIG.maxHours, 0, 1) * (W - padL - padR)
      );
    }
    function y(g) {
      return H - padB - window.qa.clamp(g / 100, 0, 1) * (H - padT - padB);
    }

    var html =
      '<rect x="' +
      x(24) +
      '" y="' +
      y(60) +
      '" width="' +
      (x(CONFIG.maxHours) - x(24)) +
      '" height="' +
      (y(0) - y(60)) +
      '" fill="currentColor" class="text-err" opacity="0.08" rx="6"></rect>' +
      '<line x1="' +
      padL +
      '" x2="' +
      (W - padR) +
      '" y1="' +
      y(50) +
      '" y2="' +
      y(50) +
      '" stroke="currentColor" class="text-out" stroke-dasharray="4 4" opacity="0.5"></line>';

    list.forEach(function (s) {
      var lv = levelOf(s.risk);
      html +=
        '<g class="text-' +
        LEVELS[lv].color +
        '"><circle cx="' +
        x(s.workload).toFixed(1) +
        '" cy="' +
        y(s.grade).toFixed(1) +
        '" r="6" fill="currentColor" opacity="0.85"><title>' +
        esc(
          LEVELS[lv].label +
            " · " +
            s.name +
            " — " +
            s.workload +
            " h/week, grade " +
            s.grade +
            "%, risk " +
            s.risk,
        ) +
        "</title></circle></g>";
    });
    svg.innerHTML = html;
  }

  function renderChart() {
    var svg = $("chart");
    if (!svg) return;
    var curve = state.data.weeklyWorkload;
    var n = CONFIG.weeks;
    var S = window.qa.size(svg, 800, 200),
      W = S.W,
      H = S.H,
      pad = 14;
    var step = (W - pad * 2) / (n - 1);

    var pts = curve.map(function (v, i) {
      return [
        pad + i * step,
        H - pad - (window.qa.clamp(v, 0, 100) / 100) * (H - pad * 2),
      ];
    });
    if (pts.length) {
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
            return (
              '<circle cx="' +
              p[0].toFixed(1) +
              '" cy="' +
              p[1].toFixed(1) +
              '" r="3.5" fill="currentColor" class="' +
              (curve[i] >= 75 ? "text-err" : "text-sec") +
              '"><title>Week ' +
              (i + 1) +
              ": " +
              curve[i] +
              "</title></circle>"
            );
          })
          .join("");
    } else {
      svg.innerHTML = "";
    }

    var stats = $("chartStats");
    if (stats) {
      var peak = curve.length ? Math.max.apply(null, curve) : 0;
      var peakWeek = curve.indexOf(peak) + 1;
      var over = curve.filter(function (v) {
        return v >= 75;
      }).length;
      stats.innerHTML = [
        ["Peak", peak + (peakWeek ? " (W" + peakWeek + ")" : "")],
        ["Average", Math.round(mean(curve)) + ""],
        ["Critical weeks", over + ""],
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

  function filteredStudents(list) {
    var q = ($("stFilter") ? $("stFilter").value : "").trim().toLowerCase();
    var lv = $("riskLevel") ? $("riskLevel").value : "";
    return list
      .filter(function (s) {
        if (lv && levelOf(s.risk) !== lv) return false;
        if (q && (s.name + " " + s.studentId).toLowerCase().indexOf(q) < 0)
          return false;
        return true;
      })
      .sort(function (a, b) {
        return b.risk - a.risk;
      });
  }

  function trendCell(t) {
    if (t > 0)
      return (
        '<span class="inline-flex items-center gap-0.5 text-emerald-600 font-semibold"><span class="material-symbols-outlined" style="font-size:18px">trending_up</span>+' +
        t +
        "</span>"
      );
    if (t < 0)
      return (
        '<span class="inline-flex items-center gap-0.5 text-err font-semibold"><span class="material-symbols-outlined" style="font-size:18px">trending_down</span>' +
        t +
        "</span>"
      );
    return '<span class="text-onv">—</span>';
  }

  function renderTable(list) {
    var body = $("stRows");
    if (!body) return;
    var rows = filteredStudents(list);

    if (!rows.length) {
      body.innerHTML =
        '<tr><td colspan="8" class="p-6 text-center text-onv">No students match your filters.</td></tr>';
    } else {
      body.innerHTML = rows
        .map(function (s) {
          var lv = levelOf(s.risk);
          var wCls =
            s.workload >= 24
              ? "text-err"
              : s.workload >= 18
                ? "text-amber-600"
                : "text-pri";
          var aCls =
            s.attendance == null
              ? "text-onv"
              : s.attendance < 65
                ? "text-err"
                : s.attendance < 80
                  ? "text-amber-600"
                  : "text-pri";
          return (
            '<tr class="hover:bg-low">' +
            '<td class="p-3"><div class="font-semibold text-pri" data-user>' +
            esc(s.name) +
            '</div><div class="text-[11px] text-onv"><span data-user>' +
            esc(s.studentId) +
            "</span>" +
            (s.course ? " · " + esc(s.course) : "") +
            "</div></td>" +
            '<td class="p-3"><div class="flex items-center gap-2"><span class="font-bold text-pri w-7">' +
            esc(s.risk) +
            "</span>" +
            '<div class="h-1.5 w-16 rounded-full bg-high overflow-hidden"><div class="h-full rounded-full bg-' +
            LEVELS[lv].color +
            '" style="width:' +
            window.qa.clamp(s.risk, 0, 100) +
            '%"></div></div></div></td>' +
            '<td class="p-3 font-semibold">' +
            esc(s.grade) +
            "%</td>" +
            '<td class="p-3 font-semibold ' +
            aCls +
            '">' +
            (s.attendance == null ? "—" : esc(s.attendance) + "%") +
            "</td>" +
            '<td class="p-3 font-semibold ' +
            wCls +
            '">' +
            esc(s.workload) +
            " h</td>" +
            '<td class="p-3">' +
            trendCell(s.trend) +
            "</td>" +
            '<td class="p-3"><span class="px-2 py-0.5 rounded-md text-[11px] font-semibold ' +
            LEVELS[lv].badge +
            '">' +
            LEVELS[lv].label +
            "</span></td>" +
            '<td class="p-3"><div class="flex justify-end gap-1">' +
            '<button data-notify="' +
            esc(s.id) +
            '" class="p-1.5 rounded-lg hover:bg-high' +
            (s.notified ? " text-emerald-600" : "") +
            '" title="' +
            (s.notified ? "Notified" : "Notify student") +
            '" aria-label="Notify student"><span class="material-symbols-outlined">' +
            (s.notified ? "mark_email_read" : "mail") +
            "</span></button>" +
            '<button data-intervene="' +
            esc(s.id) +
            '" class="p-1.5 rounded-lg hover:bg-high" title="Plan intervention" aria-label="Plan intervention"><span class="material-symbols-outlined">support_agent</span></button>' +
            "</div></td></tr>"
          );
        })
        .join("");
    }
    var foot = $("tfoot");
    if (foot)
      foot.textContent =
        "Showing " + rows.length + " of " + list.length + " students";
  }

  function renderDonut(list) {
    var c = counts(list);
    var keys = ["high", "medium", "low"].filter(function (k) {
      return c[k] > 0;
    });

    var sc = $("stCount");
    if (sc) sc.textContent = list.length;

    window.qa.donut(
      $("donut"),
      keys.map(function (k) {
        return {
          value: c[k],
          color: LEVELS[k].color,
          title: LEVELS[k].label + ": " + c[k],
        };
      }),
    );

    var legend = $("legend");
    if (!legend) return;
    legend.innerHTML = keys.length
      ? keys
          .map(function (k) {
            return (
              '<div class="flex items-center justify-between"><span class="flex items-center gap-2"><i class="w-2.5 h-2.5 rounded-sm bg-' +
              LEVELS[k].color +
              '"></i>' +
              esc(LEVELS[k].label) +
              '</span><span class="font-semibold text-pri">' +
              c[k] +
              "</span></div>"
            );
          })
          .join("")
      : '<p class="text-sm text-onv">No students.</p>';
  }

  function renderFactors() {
    var el = $("factors");
    if (!el) return;
    var list = state.data.factors;
    if (!list.length) {
      el.innerHTML =
        '<p class="text-sm text-onv">No risk factors detected.</p>';
      return;
    }
    el.innerHTML = list
      .map(function (f) {
        var bar =
          f.pct >= 60 ? "bg-err" : f.pct >= 40 ? "bg-amber-400" : "bg-sec";
        return (
          '<div><div class="flex justify-between text-xs font-semibold mb-1"><span class="text-pri">' +
          esc(f.label) +
          '</span><span class="text-onv">' +
          esc(f.pct) +
          "%</span></div>" +
          '<div class="h-2 rounded-full bg-high overflow-hidden"><div class="h-full rounded-full ' +
          bar +
          '" style="width:' +
          window.qa.clamp(f.pct, 0, 100) +
          '%"></div></div></div>'
        );
      })
      .join("");
  }

  function renderAlerts() {
    var list = state.data.alerts;
    var count = $("alertCount");
    if (count) count.textContent = list.length;
    var el = $("alerts");
    if (!el) return;
    if (!list.length) {
      el.innerHTML = '<p class="text-sm text-onv">No active alerts.</p>';
      return;
    }
    el.innerHTML = list
      .map(function (a) {
        var high = a.severity === "high";
        return (
          '<div class="flex gap-2 p-3 rounded-lg ' +
          (high ? "bg-errc text-err" : "bg-amber-100 text-amber-900") +
          ' text-sm">' +
          '<span class="material-symbols-outlined">' +
          (high ? "error" : "warning") +
          "</span>" +
          "<div><b>" +
          esc(a.title) +
          '</b><p class="text-xs">' +
          esc(a.text) +
          "</p></div></div>"
        );
      })
      .join("");
  }

  function renderInterventions() {
    var list = state.data.interventions;
    var count = $("intCount");
    if (count) count.textContent = list.length;
    var el = $("interventions");
    if (!el) return;
    if (!list.length) {
      el.innerHTML = '<p class="text-sm text-onv">No interventions yet.</p>';
      return;
    }
    el.innerHTML = list
      .map(function (i) {
        var done = i.status === "done";
        return (
          '<div class="flex items-center gap-2 p-3 rounded-lg bg-low text-sm">' +
          '<span class="material-symbols-outlined ' +
          (done ? "text-emerald-600" : "text-sec") +
          '">' +
          (done ? "check_circle" : "schedule") +
          "</span>" +
          '<div class="flex-1 min-w-0"><div class="font-semibold text-pri truncate" data-user>' +
          esc(i.student) +
          "</div>" +
          '<div class="text-[11px] text-onv">' +
          esc(INTERVENTIONS[i.type] || i.type) +
          (i.date ? " · " + formatDate(i.date) : "") +
          "</div></div>" +
          (done
            ? ""
            : '<button data-int-done="' +
              esc(i.id) +
              '" class="px-2 py-1 rounded-lg bg-high text-pri text-xs font-semibold hover:opacity-80">Mark done</button>') +
          '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold ' +
          (done
            ? "bg-emerald-100 text-emerald-900"
            : "bg-amber-100 text-amber-900") +
          '">' +
          (done ? "Done" : "Planned") +
          "</span></div>"
        );
      })
      .join("");
  }

  function renderReco(list) {
    var el = $("reco");
    if (!el) return;
    var c = counts(list);
    var pending = list.filter(function (s) {
      return levelOf(s.risk) === "high" && !s.notified;
    });
    var title, text;

    if (pending.length) {
      title =
        "Reach out to " +
        pending.length +
        " high-risk student" +
        (pending.length > 1 ? "s" : "");
      text =
        "<span data-user>" +
        pending
          .slice(0, 3)
          .map(function (s) {
            return esc(s.name);
          })
          .join(", ") +
        "</span>" +
        (pending.length > 3 ? " and others" : "") +
        " have not been contacted yet.";
    } else if (c.high) {
      title = "Follow up on planned interventions";
      text =
        "All high-risk students were notified. Track their progress over the next two weeks.";
    } else {
      title = "No students at high risk";
      text = "Keep monitoring workload peaks to catch problems early.";
    }
    el.innerHTML =
      '<div class="flex justify-between text-[11px]"><span class="px-2 py-0.5 rounded-full bg-white/15 font-semibold">Recommendation</span>' +
      '<span class="material-symbols-outlined">auto_awesome</span></div>' +
      '<div class="text-lg font-semibold">' +
      esc(title) +
      "</div>" +
      '<p class="text-sm text-slate-300">' +
      text +
      "</p>" +
      '<div class="text-xs text-slate-400">' +
      c.high +
      " high · " +
      c.medium +
      " medium · " +
      c.low +
      " low</div>";
  }

  function renderAll() {
    if (!state.data) return;
    var list = courseStudents();
    renderCourseSelect();
    renderMeta(list);
    renderKpis(list);
    renderScatter(list);
    renderChart();
    renderTable(list);
    renderDonut(list);
    renderFactors();
    renderAlerts();
    renderInterventions();
    renderReco(list);
  }

  function notifyStudents(ids) {
    var targets = ids.map(findStudent).filter(Boolean);
    if (!targets.length) return Promise.resolve(0);

    var mark = function () {
      targets.forEach(function (s) {
        s.notified = true;
      });
    };
    if (state.demo) {
      mark();
      return Promise.resolve(targets.length);
    }
    return request(CONFIG.base + "/notify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        studentIds: targets.map(function (s) {
          return s.id;
        }),
      }),
    }).then(function (res) {
      var sent = res && typeof res.notified === "number" ? res.notified : 0;
      if (!sent) throw new Error("No email was sent.");
      return load().then(function () {
        if (res.failed && res.failed.length)
          notify("Could not email: " + res.failed.join(", "));
        return sent;
      });
    });
  }

  function notifyHighRisk() {
    var targets = courseStudents().filter(function (s) {
      return levelOf(s.risk) === "high" && !s.notified;
    });
    if (!targets.length) {
      notify("All high-risk students were already notified.");
      return;
    }
    if (
      !window.confirm(
        "Send a notification to " +
          targets.length +
          " high-risk student" +
          (targets.length > 1 ? "s" : "") +
          "?",
      )
    )
      return;

    var btn = $("notifyAll");
    if (btn) btn.disabled = true;
    notifyStudents(
      targets.map(function (s) {
        return s.id;
      }),
    )
      .then(function (sent) {
        notify(sent + " student" + (sent === 1 ? "" : "s") + " notified.");
      })
      .catch(function (e) {
        notify(e.message || "Could not send the notification.");
      })
      .then(renderAll);
  }

  function openInterventionModal(student) {
    var wrap = document.createElement("div");
    wrap.className =
      "fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4";
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-modal", "true");
    wrap.innerHTML =
      '<div class="bg-card rounded-xl w-full max-w-md p-6 flex flex-col gap-3 shadow-xl">' +
      '<div class="flex justify-between items-center"><h3 class="text-lg font-semibold text-pri">Plan intervention</h3>' +
      '<button data-x class="p-1 rounded-lg hover:bg-high" aria-label="Close"><span class="material-symbols-outlined">close</span></button></div>' +
      '<p class="text-sm text-onv"><span data-user>' +
      esc(student.name) +
      "</span> · risk " +
      esc(student.risk) +
      "</p>" +
      '<select data-type class="bg-low rounded-lg px-3 py-2 text-sm font-semibold focus:outline-none">' +
      Object.keys(INTERVENTIONS)
        .map(function (k) {
          return (
            '<option value="' + k + '">' + esc(INTERVENTIONS[k]) + "</option>"
          );
        })
        .join("") +
      "</select>" +
      '<div class="flex justify-end gap-2 pt-2"><button data-x class="px-4 py-2 rounded-lg bg-high text-pri text-sm font-semibold hover:opacity-80">Cancel</button>' +
      '<button data-ok class="px-4 py-2 rounded-lg bg-pri text-onpri text-sm font-semibold hover:opacity-90">Save</button></div></div>';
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

      var type = wrap.querySelector("[data-type]").value;
      var added = function (i) {
        state.data.interventions.unshift(i);
        renderAll();
        notify("Intervention saved.");
        close();
      };

      if (state.demo) {
        return added({
          id: state.nextId++,
          student: student.name,
          type: type,
          status: "planned",
          date: new Date().toISOString(),
        });
      }
      request(CONFIG.base + "/interventions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studentId: student.id, type: type }),
      })
        .then(function (res) {
          added(res.intervention || res);
        })
        .catch(function () {
          notify("Could not save the intervention.");
        });
    });
    wrap.querySelector("[data-type]").focus();
  }

  function exportCsv() {
    var rows = filteredStudents(courseStudents());
    if (!rows.length) {
      notify("Nothing to export.");
      return;
    }
    var q = window.api.csvCell;
    var lines = [
      [
        "Name",
        "Student ID",
        "Course",
        "Risk score",
        "Level",
        "Grade avg %",
        "Attendance %",
        "Workload h/week",
        "Grade trend",
      ]
        .map(q)
        .join(","),
    ];
    rows.forEach(function (s) {
      lines.push(
        [
          s.name,
          s.studentId,
          s.course,
          s.risk,
          LEVELS[levelOf(s.risk)].label,
          s.grade,
          s.attendance,
          s.workload,
          s.trend,
        ]
          .map(q)
          .join(","),
      );
    });
    var blob = new Blob(["\ufeff" + lines.join("\n")], {
      type: "text/csv;charset=utf-8",
    });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "risk-report.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1000);
    notify("Risk report exported.");
  }

  function init() {
    var sel = $("riskCourse");
    if (sel)
      sel.addEventListener("change", function () {
        state.course = sel.value;
        if (state.demo) return renderAll();
        load()
          .then(renderAll)
          .catch(function (err) {
            window.api.showLoadError(err);
          });
      });

    var f = $("stFilter");
    if (f)
      f.addEventListener("input", function () {
        if (state.data) renderTable(courseStudents());
      });
    var lv = $("riskLevel");
    if (lv)
      lv.addEventListener("change", function () {
        if (state.data) renderTable(courseStudents());
      });

    var body = $("stRows");
    if (body)
      body.addEventListener("click", function (e) {
        var n = e.target.closest("[data-notify]");
        if (n) {
          var s = findStudent(n.getAttribute("data-notify"));
          if (!s) return;
          if (s.notified) {
            notify(s.name + " was already notified.");
            return;
          }
          n.disabled = true;
          notifyStudents([s.id])
            .then(function () {
              notify("Notification sent to " + s.name + ".");
            })
            .catch(function (e) {
              notify(e.message || "Could not send the notification.");
            })
            .then(renderAll);
          return;
        }
        var i = e.target.closest("[data-intervene]");
        if (i) {
          var st = findStudent(i.getAttribute("data-intervene"));
          if (st) openInterventionModal(st);
        }
      });

    var intBox = $("interventions");
    if (intBox)
      intBox.addEventListener("click", function (e) {
        var b = e.target.closest("[data-int-done]");
        if (!b) return;
        var id = b.getAttribute("data-int-done");
        var item = state.data.interventions.filter(function (x) {
          return String(x.id) === String(id);
        })[0];
        if (!item) return;
        var finish = function () {
          item.status = "done";
          renderAll();
          notify("Intervention marked as done.");
        };
        if (state.demo) return finish();
        request(CONFIG.base + "/interventions/" + encodeURIComponent(id), {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "done" }),
        })
          .then(finish)
          .catch(function () {
            notify("Could not update the intervention.");
          });
      });

    var allBtn = $("notifyAll");
    if (allBtn) allBtn.addEventListener("click", notifyHighRisk);

    var exp = $("export");
    if (exp) exp.addEventListener("click", exportCsv);

    load()
      .then(renderAll)
      .catch(function (err) {
        window.api.showLoadError(err);
      });
  }

  document.addEventListener("DOMContentLoaded", init);
  if (window.qa && typeof window.qa.onResize === "function") {
    window.qa.onResize(function () {
      if (state.data) {
        var list = courseStudents();
        renderScatter(list);
        renderChart();
      }
    });
  }
})();
