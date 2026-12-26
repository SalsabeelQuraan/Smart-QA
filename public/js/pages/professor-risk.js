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

  var LANG_KEY = "qa-lang";
  var LOCALE_PATHS = {
    en: "/i18n/en.json",
    ar: "/i18n/ar.json",
  };

  var CONFIG = {
    base: "/api/professor/risk",
    weeks: 16,
    maxHours: 40,
    criticalLoad: 75,
    heavyWorkload: 24,
    warnWorkload: 18,
    warnAttendance: 75,
    msPerDay: 86400000,
    levels: { high: 70, medium: 40 },
  };

  var LEVELS = {
    high: {
      fallbackLabel: "High",
      color: "err",
      badge: "bg-errc text-err",
    },
    medium: {
      fallbackLabel: "Medium",
      color: "amber-400",
      badge: "bg-amber-100 text-amber-900",
    },
    low: {
      fallbackLabel: "Low",
      color: "emerald-500",
      badge: "bg-emerald-100 text-emerald-900",
    },
  };

  var INTERVENTION_KEYS = ["email", "meeting", "tutoring"];

  var locales = {
    en: {
      levels: {},
      interventions: {},
      statuses: {},
      messages: {},
      labels: {},
    },
    ar: {
      levels: {},
      interventions: {},
      statuses: {},
      messages: {},
      labels: {},
    },
  };
  var localesPromise = null;

  var state = {
    data: null,
    course: "all",
    demo: false,
    nextId: 900,
    busyInts: {},
  };

  function $(id) {
    return document.getElementById(id);
  }

  var esc = window.qa.esc;
  var notify = window.qa.notify;
  var kpi = window.qa.kpi;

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
            var d = (data && data.risk) || {};
            locales[code] = {
              levels: d.levels || {},
              interventions: d.interventions || {},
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

  function levelLabel(lvKey) {
    var val = lookupSection("levels", lvKey);
    if (val != null) return String(val);
    return (
      (LEVELS[lvKey] && LEVELS[lvKey].fallbackLabel) || String(lvKey || "")
    );
  }

  function interventionLabel(typeKey) {
    var val = lookupSection("interventions", typeKey);
    return val != null ? String(val) : String(typeKey || "");
  }

  function statusLabel(stKey) {
    var val = lookupSection("statuses", stKey);
    return val != null ? String(val) : String(stKey || "");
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
    return date.toLocaleDateString(currentLang() === "ar" ? "ar" : "en-GB", {
      day: "2-digit",
      month: "short",
    });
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
        window.qa.clamp(
          96 - rand() * 45 - (workload > CONFIG.heavyWorkload ? 8 : 0),
          40,
          100,
        ),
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
          date: new Date(Date.now() + 2 * CONFIG.msPerDay).toISOString(),
        },
        {
          id: 2,
          student: "Rana Qasem",
          type: "email",
          status: "done",
          date: new Date(Date.now() - 4 * CONFIG.msPerDay).toISOString(),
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
    return Promise.all([loadLocales(), window.api.request(url)])
      .then(function (results) {
        var d = results[1] || {};
        state.data = normalize(d);
        state.demo = false;
      })
      .catch(function (err) {
        if (err && err.message === "unauthorized") throw err;
        if (!(window.api && window.api.demoEnabled())) throw err;
        if (!state.data || !state.demo) {
          notify(msg("demoMode"));
        }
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
    if (!sel) return;
    var prev = sel.value;
    sel.innerHTML =
      '<option value="all">' +
      esc(lbl("allCourses")) +
      "</option>" +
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
    if (prev) sel.value = prev;
    sel.dataset.ready = "1";
  }

  function renderMeta(list) {
    var meta = $("meta");
    if (!meta) return;
    var c = counts(list);
    meta.textContent = lbl("metaSummary", [list.length, c.high, c.medium]);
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
        lbl("highRiskKpi"),
        c.high,
        lbl("immediateFollowUp"),
        c.high ? "bad" : "",
      ) +
      kpi(
        "groups",
        lbl("atRiskShare"),
        atRiskPct + "%",
        lbl("ofStudentsCount", [c.high + c.medium, list.length]),
        atRiskPct >= 40 ? "bad" : atRiskPct >= 25 ? "warn" : "",
      ) +
      kpi(
        "schedule",
        lbl("avgWorkload"),
        avgWork + " " + lbl("hoursSuffix"),
        lbl("hoursPerWeek"),
        avgWork >= CONFIG.heavyWorkload ? "warn" : "",
      ) +
      kpi(
        "event_available",
        lbl("avgAttendance"),
        avgAtt != null ? avgAtt + "%" : "—",
        avgAtt != null
          ? lbl("acrossSelectedStudents")
          : lbl("noAttendanceData"),
        avgAtt != null && avgAtt < CONFIG.warnAttendance ? "warn" : "",
      );
  }

  function renderScatter(list) {
    var svg = $("scatter");
    if (!svg) return;
    var S = window.qa.size(svg, 800, 260),
      W = Math.max(100, S.W),
      H = Math.max(80, S.H),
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

    var zoneX = x(CONFIG.heavyWorkload);
    var zoneY = y(60);
    var zoneW = Math.max(0, x(CONFIG.maxHours) - zoneX);
    var zoneH = Math.max(0, y(0) - zoneY);

    var html =
      '<rect x="' +
      zoneX +
      '" y="' +
      zoneY +
      '" width="' +
      zoneW +
      '" height="' +
      zoneH +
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
          levelLabel(lv) +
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
    var n = Math.max(2, CONFIG.weeks);
    var S = window.qa.size(svg, 800, 200),
      W = Math.max(80, S.W),
      H = Math.max(60, S.H),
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
              (curve[i] >= CONFIG.criticalLoad ? "text-err" : "text-sec") +
              '"><title>' +
              esc(lbl("weekPrefix", [i + 1])) +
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
      var peakWeek = curve.length ? curve.indexOf(peak) + 1 : 0;
      var over = curve.filter(function (v) {
        return v >= CONFIG.criticalLoad;
      }).length;
      stats.innerHTML = [
        [lbl("peak"), peak + (peakWeek ? " (W" + peakWeek + ")" : "")],
        [lbl("average"), Math.round(mean(curve)) + ""],
        [lbl("criticalWeeks"), over + ""],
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

  function filteredStudents(list) {
    var q = ($("stFilter") ? $("stFilter").value : "").trim().toLowerCase();
    var lv = $("riskLevel") ? $("riskLevel").value : "";
    return list
      .filter(function (s) {
        if (lv && levelOf(s.risk) !== lv) return false;
        if (q && (s.name + " " + s.studentId).toLowerCase().indexOf(q) < 0) {
          return false;
        }
        return true;
      })
      .sort(function (a, b) {
        return b.risk - a.risk;
      });
  }

  function trendCell(t) {
    if (t > 0) {
      return (
        '<span class="inline-flex items-center gap-0.5 text-emerald-600 font-semibold"><span class="material-symbols-outlined" aria-hidden="true" style="font-size:18px">trending_up</span>+' +
        t +
        "</span>"
      );
    }
    if (t < 0) {
      return (
        '<span class="inline-flex items-center gap-0.5 text-err font-semibold"><span class="material-symbols-outlined" aria-hidden="true" style="font-size:18px">trending_down</span>' +
        t +
        "</span>"
      );
    }
    return '<span class="text-onv">—</span>';
  }

  function renderTable(list) {
    var body = $("stRows");
    if (!body) return;
    var rows = filteredStudents(list);

    if (!rows.length) {
      body.innerHTML =
        '<tr><td colspan="8" class="p-6 text-center text-onv">' +
        esc(msg("noStudentsMatch")) +
        "</td></tr>";
    } else {
      var hrSuffix = " " + esc(lbl("hoursSuffix"));
      var planLbl = esc(lbl("planIntervention"));
      body.innerHTML = rows
        .map(function (s) {
          var lv = levelOf(s.risk);
          var wCls =
            s.workload >= CONFIG.heavyWorkload
              ? "text-err"
              : s.workload >= CONFIG.warnWorkload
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
          var nTitle = esc(s.notified ? lbl("notified") : lbl("notifyStudent"));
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
            hrSuffix +
            "</td>" +
            '<td class="p-3">' +
            trendCell(s.trend) +
            "</td>" +
            '<td class="p-3"><span class="px-2 py-0.5 rounded-md text-[11px] font-semibold ' +
            LEVELS[lv].badge +
            '">' +
            esc(levelLabel(lv)) +
            "</span></td>" +
            '<td class="p-3"><div class="flex justify-end gap-1">' +
            '<button type="button" data-notify="' +
            esc(s.id) +
            '" class="p-1.5 rounded-lg hover:bg-high' +
            (s.notified ? " text-emerald-600" : "") +
            '" title="' +
            nTitle +
            '" aria-label="' +
            nTitle +
            '"><span class="material-symbols-outlined" aria-hidden="true">' +
            (s.notified ? "mark_email_read" : "mail") +
            "</span></button>" +
            '<button type="button" data-intervene="' +
            esc(s.id) +
            '" class="p-1.5 rounded-lg hover:bg-high" title="' +
            planLbl +
            '" aria-label="' +
            planLbl +
            '"><span class="material-symbols-outlined" aria-hidden="true">support_agent</span></button>' +
            "</div></td></tr>"
          );
        })
        .join("");
    }
    var foot = $("tfoot");
    if (foot) {
      foot.textContent = lbl("showingStudents", [rows.length, list.length]);
    }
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
          title: levelLabel(k) + ": " + c[k],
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
              esc(levelLabel(k)) +
              '</span><span class="font-semibold text-pri">' +
              c[k] +
              "</span></div>"
            );
          })
          .join("")
      : '<p class="text-sm text-onv">' + esc(msg("noStudents")) + "</p>";
  }

  function renderFactors() {
    var el = $("factors");
    if (!el) return;
    var list = state.data.factors;
    if (!list.length) {
      el.innerHTML =
        '<p class="text-sm text-onv">' + esc(msg("noFactorsDetected")) + "</p>";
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
      el.innerHTML =
        '<p class="text-sm text-onv">' + esc(msg("noActiveAlerts")) + "</p>";
      return;
    }
    el.innerHTML = list
      .map(function (a) {
        var high = a.severity === "high";
        return (
          '<div class="flex gap-2 p-3 rounded-lg ' +
          (high ? "bg-errc text-err" : "bg-amber-100 text-amber-900") +
          ' text-sm">' +
          '<span class="material-symbols-outlined" aria-hidden="true">' +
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
      el.innerHTML =
        '<p class="text-sm text-onv">' +
        esc(msg("noInterventionsYet")) +
        "</p>";
      return;
    }
    var doneBtnLbl = esc(lbl("markDone"));
    el.innerHTML = list
      .map(function (i) {
        var done = i.status === "done";
        var busy = !!state.busyInts[String(i.id)];
        return (
          '<div class="flex items-center gap-2 p-3 rounded-lg bg-low text-sm">' +
          '<span class="material-symbols-outlined ' +
          (done ? "text-emerald-600" : "text-sec") +
          '" aria-hidden="true">' +
          (done ? "check_circle" : "schedule") +
          "</span>" +
          '<div class="flex-1 min-w-0"><div class="font-semibold text-pri truncate" data-user>' +
          esc(i.student) +
          "</div>" +
          '<div class="text-[11px] text-onv">' +
          esc(interventionLabel(i.type)) +
          (i.date ? " · " + formatDate(i.date) : "") +
          "</div></div>" +
          (done
            ? ""
            : '<button type="button" data-int-done="' +
              esc(i.id) +
              '"' +
              (busy ? " disabled" : "") +
              ' class="px-2 py-1 rounded-lg bg-high text-pri text-xs font-semibold hover:opacity-80 disabled:opacity-50">' +
              doneBtnLbl +
              "</button>") +
          '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold ' +
          (done
            ? "bg-emerald-100 text-emerald-900"
            : "bg-amber-100 text-amber-900") +
          '">' +
          esc(statusLabel(done ? "done" : "planned")) +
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
      '<div class="flex justify-between text-[11px]"><span class="px-2 py-0.5 rounded-full bg-white/15 font-semibold">' +
      esc(lbl("recommendation")) +
      "</span>" +
      '<span class="material-symbols-outlined" aria-hidden="true">auto_awesome</span></div>' +
      '<div class="text-lg font-semibold">' +
      esc(title) +
      "</div>" +
      '<p class="text-sm text-slate-300">' +
      text +
      "</p>" +
      '<div class="text-xs text-slate-400">' +
      c.high +
      " " +
      esc(levelLabel("high")) +
      " · " +
      c.medium +
      " " +
      esc(levelLabel("medium")) +
      " · " +
      c.low +
      " " +
      esc(levelLabel("low")) +
      "</div>";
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
    return window.api
      .request(CONFIG.base + "/notify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentIds: targets.map(function (s) {
            return s.id;
          }),
        }),
      })
      .then(function (res) {
        var sent = res && typeof res.notified === "number" ? res.notified : 0;
        if (!sent) throw new Error(msg("noEmailSent"));
        return load()
          .then(function () {
            mark();
            if (res.failed && res.failed.length) {
              notify(msg("couldNotEmail", [res.failed.join(", ")]));
            }
            return sent;
          })
          .catch(function () {
            mark();
            return sent;
          });
      });
  }

  function notifyHighRisk() {
    var targets = courseStudents().filter(function (s) {
      return levelOf(s.risk) === "high" && !s.notified;
    });
    if (!targets.length) {
      notify(msg("allHighAlreadyNotified"));
      return;
    }
    var confirmText = msg(
      targets.length > 1
        ? "confirmNotifyHighPlural"
        : "confirmNotifyHighSingular",
      [targets.length],
    );
    if (!window.confirm(confirmText)) {
      return;
    }

    var btn = $("notifyAll");
    if (btn) btn.disabled = true;
    notifyStudents(
      targets.map(function (s) {
        return s.id;
      }),
    )
      .then(function (sent) {
        notify(
          msg(sent === 1 ? "notifiedCountSingular" : "notifiedCountPlural", [
            sent,
          ]),
        );
      })
      .catch(function (e) {
        notify((e && e.message) || msg("notifyFailed"));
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
      '<div class="flex justify-between items-center"><h3 class="text-lg font-semibold text-pri">' +
      esc(lbl("planInterventionTitle")) +
      "</h3>" +
      '<button type="button" data-x class="p-1 rounded-lg hover:bg-high" aria-label="' +
      esc(lbl("close")) +
      '"><span class="material-symbols-outlined" aria-hidden="true">close</span></button></div>' +
      '<p class="text-sm text-onv"><span data-user>' +
      esc(student.name) +
      "</span> · " +
      esc(lbl("riskLabel", [student.risk])) +
      "</p>" +
      '<select data-type class="bg-low rounded-lg px-3 py-2 text-sm font-semibold focus:outline-none">' +
      INTERVENTION_KEYS.map(function (k) {
        return (
          '<option value="' + k + '">' + esc(interventionLabel(k)) + "</option>"
        );
      }).join("") +
      "</select>" +
      '<div class="flex justify-end gap-2 pt-2"><button type="button" data-x class="px-4 py-2 rounded-lg bg-high text-pri text-sm font-semibold hover:opacity-80">' +
      esc(lbl("cancel")) +
      "</button>" +
      '<button type="button" data-ok class="px-4 py-2 rounded-lg bg-pri text-onpri text-sm font-semibold hover:opacity-90">' +
      esc(lbl("save")) +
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
      var okBtn = e.target.closest("[data-ok]");
      if (!okBtn || okBtn.disabled) return;
      okBtn.disabled = true;

      var type = wrap.querySelector("[data-type]").value;
      var fallbackItem = {
        id: state.nextId++,
        student: student.name,
        type: type,
        status: "planned",
        date: new Date().toISOString(),
      };
      var added = function (i) {
        var item = Object.assign({}, fallbackItem, i || {});
        state.data.interventions.unshift(item);
        renderAll();
        notify(msg("interventionSaved"));
        close();
      };

      if (state.demo) {
        return added(fallbackItem);
      }
      window.api
        .request(CONFIG.base + "/interventions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ studentId: student.id, type: type }),
        })
        .then(function (res) {
          added((res && (res.intervention || res)) || {});
        })
        .catch(function () {
          okBtn.disabled = false;
          notify(msg("saveInterventionFailed"));
        });
    });
    wrap.querySelector("[data-type]").focus();
  }

  function markInterventionDone(id) {
    var key = String(id);
    if (state.busyInts[key]) return;
    var list = (state.data && state.data.interventions) || [];
    var item = list.filter(function (x) {
      return String(x.id) === key;
    })[0];
    if (!item) return;

    state.busyInts[key] = true;
    renderInterventions();

    var finish = function () {
      item.status = "done";
      delete state.busyInts[key];
      renderInterventions();
      notify(msg("interventionMarkedDone"));
    };

    if (state.demo) return finish();

    window.api
      .request(CONFIG.base + "/interventions/" + encodeURIComponent(id), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "done" }),
      })
      .then(finish)
      .catch(function () {
        delete state.busyInts[key];
        renderInterventions();
        notify(msg("updateInterventionFailed"));
      });
  }

  function fallbackCsvCell(cell) {
    var s = String(cell == null ? "" : cell);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function exportCsv() {
    var rows = state.data ? filteredStudents(courseStudents()) : [];
    if (!rows.length) {
      notify(msg("nothingToExport"));
      return;
    }
    var q =
      window.api && typeof window.api.csvCell === "function"
        ? window.api.csvCell
        : fallbackCsvCell;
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
          levelLabel(levelOf(s.risk)),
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
    notify(msg("reportExported"));
  }

  function init() {
    var sel = $("riskCourse");
    if (sel) {
      sel.addEventListener("change", function () {
        state.course = sel.value;
        if (state.demo) return renderAll();
        load()
          .then(renderAll)
          .catch(function (err) {
            window.api.showLoadError(err);
          });
      });
    }

    var f = $("stFilter");
    if (f) {
      f.addEventListener("input", function () {
        if (state.data) renderTable(courseStudents());
      });
    }
    var lv = $("riskLevel");
    if (lv) {
      lv.addEventListener("change", function () {
        if (state.data) renderTable(courseStudents());
      });
    }

    var body = $("stRows");
    if (body) {
      body.addEventListener("click", function (e) {
        var n = e.target.closest("[data-notify]");
        if (n) {
          var s = findStudent(n.getAttribute("data-notify"));
          if (!s) return;
          if (s.notified) {
            notify(msg("alreadyNotified", [s.name]));
            return;
          }
          n.disabled = true;
          notifyStudents([s.id])
            .then(function () {
              notify(msg("notificationSentTo", [s.name]));
            })
            .catch(function (err) {
              notify((err && err.message) || msg("notifyFailed"));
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
    }

    var intBox = $("interventions");
    if (intBox) {
      intBox.addEventListener("click", function (e) {
        var doneBtn = e.target.closest("[data-int-done]");
        if (doneBtn)
          markInterventionDone(doneBtn.getAttribute("data-int-done"));
      });
    }

    var allBtn = $("notifyAll");
    if (allBtn) allBtn.addEventListener("click", notifyHighRisk);

    var expBtn = $("export");
    if (expBtn) expBtn.addEventListener("click", exportCsv);

    window.addEventListener("qa:prefs", function () {
      loadLocales().then(renderAll);
    });

    load()
      .then(renderAll)
      .catch(function (err) {
        window.api.showLoadError(err);
      });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
