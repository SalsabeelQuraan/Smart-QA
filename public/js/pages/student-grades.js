/* Smart QA - public/js/pages/student-grades.js
	Student grades: term selector, KPIs (GPA, average, credits, best course), course grades
	table with filter, per-course grade breakdown (components), What-If calculator, GPA trend
	by semester, grade distribution (donut), learning outcomes performance, grade alerts,
	grading scale and transcript export.

	Matches student/grades.html (IDs: termSelect, export, meta, kpis, gradeFilter, gradeRows,
	tfoot, breakdownTitle, breakdownSub, courseSelect, componentRows, componentFoot, chart,
	chartStats, targetGrade, calcBtn, whatIfResult, donut, courseCount, legend, clos,
	alertCount, alerts, scale).

		GET /api/student/grades?term=<term> -> {
		terms: [...], term, gpaHistory: [{ term, gpa, credits? }],
		courses: [{ id, code, name, credits, classAvg?, trend? (signed pts),
					components: [{ name, weight (%), score (0-100) | null (not graded yet),
									max? }],
					clos?: [{ code, text, pct }] }]
		}
	Current % of a course = window.qa.sum(weight*score) / window.qa.sum(weight of graded components).
	Supports ?course=<id> from courses.html. If the server is unreachable the page runs in
	demo mode with sample data.
*/
(function () {
  "use strict";

  var CONFIG = {
    endpoint: "/api/student/grades",
    tokenKey: "qa-token",
    passMark: 60,
    maxGpa: 4,
    useSampleOnError: !!(window.api && window.api.demoEnabled()),
  };

  var COLOR_OF = {
    A: "emerald-500",
    "B+": "sec",
    B: "sec",
    "C+": "amber-400",
    C: "amber-400",
    D: "err",
    F: "err",
  };

  var SCALE = [
    { letter: "A", min: 90, points: 4.0, color: "emerald-500" },
    { letter: "B+", min: 85, points: 3.5, color: "sec" },
    { letter: "B", min: 80, points: 3.0, color: "sec" },
    { letter: "C+", min: 75, points: 2.5, color: "amber-400" },
    { letter: "C", min: 70, points: 2.0, color: "amber-400" },
    { letter: "D", min: 60, points: 1.0, color: "err" },
    { letter: "F", min: 0, points: 0.0, color: "err" },
  ];

  function applyScale(list) {
    // keep the local colors, take letters / limits / points from the server
    SCALE = list.map(function (s) {
      return {
        letter: s.letter,
        min: s.min,
        points: s.points,
        color: COLOR_OF[s.letter] || "sec",
      };
    });
  }

  var state = { data: null, term: "", course: null, demo: false };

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

  var sum = window.qa.sum;

  function scaleOf(pct) {
    if (pct == null) return null;
    for (var i = 0; i < SCALE.length; i++)
      if (pct >= SCALE[i].min) return SCALE[i];
    return SCALE[SCALE.length - 1];
  }

  function letter(pct) {
    var s = scaleOf(pct);
    return s ? s.letter : "—";
  }

  function gradeColor(pct) {
    if (pct == null) return "text-onv";
    if (pct >= 85) return "text-emerald-600";
    if (pct >= 70) return "text-pri";
    if (pct >= CONFIG.passMark) return "text-amber-600";
    return "text-err";
  }

  function currentPct(c) {
    var graded = c.components.filter(function (x) {
      return x.score != null;
    });
    var w = window.qa.sum(
      graded.map(function (x) {
        return x.weight;
      }),
    );
    if (!w) return null;
    return (
      window.qa.sum(
        graded.map(function (x) {
          return x.weight * x.score;
        }),
      ) / w
    );
  }

  function earnedPoints(c) {
    return window.qa.sum(
      c.components
        .filter(function (x) {
          return x.score != null;
        })
        .map(function (x) {
          return (x.weight * x.score) / 100;
        }),
    );
  }

  function gradedWeight(c) {
    return window.qa.sum(
      c.components
        .filter(function (x) {
          return x.score != null;
        })
        .map(function (x) {
          return x.weight;
        }),
    );
  }

  function remainingWeight(c) {
    return window.qa.sum(
      c.components
        .filter(function (x) {
          return x.score == null;
        })
        .map(function (x) {
          return x.weight;
        }),
    );
  }

  function gpaOf(courses) {
    var rated = courses.filter(function (c) {
      return currentPct(c) != null;
    });
    var credits = window.qa.sum(
      rated.map(function (c) {
        return c.credits;
      }),
    );
    if (!credits) return null;
    return (
      window.qa.sum(
        rated.map(function (c) {
          return scaleOf(currentPct(c)).points * c.credits;
        }),
      ) / credits
    );
  }

  function termCreditsOf(courses) {
    var rated = courses.filter(function (c) {
      return currentPct(c) != null;
    });
    return window.qa.sum(
      rated.map(function (c) {
        return c.credits;
      }),
    );
  }

  function cumulativeGpaOf(points) {
    var weighted = points.filter(function (p) {
      return p.gpa != null && Number(p.credits) > 0;
    });
    var totalCredits = window.qa.sum(
      weighted.map(function (p) {
        return Number(p.credits);
      }),
    );
    if (totalCredits > 0) {
      return (
        window.qa.sum(
          weighted.map(function (p) {
            return Number(p.gpa) * Number(p.credits);
          }),
        ) / totalCredits
      );
    }
    var vals = points
      .filter(function (p) {
        return p.gpa != null;
      })
      .map(function (p) {
        return Number(p.gpa);
      });
    return vals.length ? window.qa.mean(vals) : null;
  }

  function sampleData() {
    return {
      terms: ["Fall 2026", "Spring 2026"],
      term: "Fall 2026",
      gpaHistory: [
        { term: "Fall 2024", gpa: 3.1, credits: 15 },
        { term: "Spring 2025", gpa: 3.3, credits: 15 },
        { term: "Fall 2025", gpa: 3.2, credits: 16 },
        { term: "Spring 2026", gpa: 3.5, credits: 15 },
        { term: "Fall 2026", gpa: null, credits: 14 },
      ],
      courses: [
        {
          id: 1,
          code: "CS301",
          name: "Database Systems",
          credits: 3,
          classAvg: 76,
          trend: 4,
          components: [
            { name: "Quizzes", weight: 10, score: 86 },
            { name: "Assignments", weight: 20, score: 88 },
            { name: "Midterm Exam", weight: 25, score: 79 },
            { name: "Project", weight: 15, score: null },
            { name: "Final Exam", weight: 30, score: null },
          ],
          clos: [
            { code: "CLO1", text: "Explain core database concepts", pct: 92 },
            {
              code: "CLO4",
              text: "Compare relational and NoSQL models",
              pct: 48,
            },
          ],
        },
        {
          id: 2,
          code: "CS350",
          name: "Software Engineering",
          credits: 3,
          classAvg: 74,
          trend: -2,
          components: [
            { name: "Quizzes", weight: 10, score: 72 },
            { name: "Assignments", weight: 20, score: 80 },
            { name: "Midterm Exam", weight: 25, score: 77 },
            { name: "Project", weight: 15, score: null },
            { name: "Final Exam", weight: 30, score: null },
          ],
          clos: [{ code: "CLO3", text: "Design and run test plans", pct: 58 }],
        },
        {
          id: 3,
          code: "CS320",
          name: "Computer Networks",
          credits: 3,
          classAvg: 70,
          trend: -5,
          components: [
            { name: "Quizzes", weight: 10, score: 67 },
            { name: "Assignments", weight: 20, score: 74 },
            { name: "Midterm Exam", weight: 30, score: null },
            { name: "Final Exam", weight: 40, score: null },
          ],
          clos: [{ code: "CLO2", text: "Configure basic routing", pct: 52 }],
        },
        {
          id: 4,
          code: "MATH240",
          name: "Discrete Mathematics",
          credits: 3,
          classAvg: 79,
          trend: 3,
          components: [
            { name: "Quizzes", weight: 10, score: 93 },
            { name: "Problem sets", weight: 20, score: 91 },
            { name: "Midterm Exam", weight: 30, score: 88 },
            { name: "Final Exam", weight: 40, score: null },
          ],
          clos: [
            {
              code: "CLO1",
              text: "Use propositional and predicate logic",
              pct: 94,
            },
          ],
        },
        {
          id: 5,
          code: "ENG210",
          name: "Technical Writing",
          credits: 2,
          classAvg: 82,
          trend: 0,
          components: [
            { name: "Reports", weight: 50, score: 88 },
            { name: "Final Exam", weight: 50, score: 88 },
          ],
          clos: [
            { code: "CLO1", text: "Write clear technical reports", pct: 90 },
          ],
        },
      ],
    };
  }

  function normalize(raw) {
    raw = raw || {};
    return {
      terms: raw.terms || (raw.term ? [raw.term] : []),
      term: raw.term || "",
      scale: Array.isArray(raw.scale) ? raw.scale : null,
      gpaHistory: (raw.gpaHistory || []).map(function (h) {
        var cr =
          h.credits != null
            ? h.credits
            : h.creditHours != null
              ? h.creditHours
              : h.credit_hours;
        return {
          term: h.term || "",
          gpa: h.gpa != null ? Number(h.gpa) : null,
          credits: cr != null ? Number(cr) : 0,
        };
      }),
      courses: (raw.courses || []).map(function (c) {
        return {
          id: c.id,
          code: c.code || "",
          name: c.name || c.title || "",
          credits: Number(c.credits) || 0,
          classAvg: c.classAvg != null ? Number(c.classAvg) : null,
          trend: Number(c.trend) || 0,
          components: (c.components || []).map(function (x) {
            return {
              name: x.name || "",
              weight: Number(x.weight) || 0,
              score: x.score != null ? Number(x.score) : null,
            };
          }),
          clos: c.clos || [],
        };
      }),
    };
  }

  function load(term) {
    return window.api
      .get(CONFIG.endpoint, { term: term })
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

  function findCourse(id) {
    if (id == null || id === "") return null;
    var target = String(id).trim().toLowerCase();
    return state.data.courses.filter(function (c) {
      return (
        String(c.id).toLowerCase() === target ||
        String(c.code || "").toLowerCase() === target
      );
    })[0];
  }

  function renderHeader() {
    var sel = $("termSelect");
    if (sel) {
      sel.innerHTML = state.data.terms
        .map(function (t) {
          return (
            '<option value="' +
            esc(t) +
            '"' +
            (t === state.term ? " selected" : "") +
            ">" +
            esc(t) +
            "</option>"
          );
        })
        .join("");
    }
    var meta = $("meta");
    if (meta) {
      var gpa = gpaOf(state.data.courses);
      var credits = window.qa.sum(
        state.data.courses.map(function (c) {
          return c.credits;
        }),
      );
      meta.textContent = [
        state.term,
        state.data.courses.length + " courses",
        credits + " credit hours",
        gpa != null ? "GPA " + window.qa.round(gpa, 2).toFixed(2) : "",
      ]
        .filter(Boolean)
        .join(" · ");
    }
  }

  function renderKpis() {
    var el = $("kpis");
    if (!el) return;
    var cs = state.data.courses;
    var gpa = gpaOf(cs);
    var rated = cs.filter(function (c) {
      return currentPct(c) != null;
    });
    var avg = rated.length
      ? Math.round(window.qa.mean(rated.map(currentPct)))
      : null;
    var best = rated.slice().sort(function (a, b) {
      return currentPct(b) - currentPct(a);
    })[0];
    var credits = window.qa.sum(
      cs.map(function (c) {
        return c.credits;
      }),
    );
    var provisional = cs.some(function (c) {
      return remainingWeight(c) > 0;
    });

    el.innerHTML =
      kpi(
        "school",
        "Term GPA",
        gpa != null ? window.qa.round(gpa, 2).toFixed(2) : "—",
        (provisional ? "Provisional · " : "") +
          "Out of " +
          CONFIG.maxGpa.toFixed(1),
        gpa >= 3.5 ? "good" : gpa != null && gpa < 2 ? "bad" : "",
      ) +
      kpi(
        "percent",
        "Average",
        avg != null ? avg + "%" : "—",
        avg != null ? letter(avg) + " overall" : "No grades yet",
        avg != null && avg < 70 ? "warn" : "",
      ) +
      kpi(
        "workspace_premium",
        "Best course",
        best ? best.code : "—",
        best
          ? Math.round(currentPct(best)) + "% · " + letter(currentPct(best))
          : "No grades yet",
        best ? "good" : "",
      ) +
      kpi(
        "menu_book",
        "Credit hours",
        credits,
        cs.length + " courses this term",
        "",
      );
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

  function renderCourseTable() {
    var body = $("gradeRows");
    if (!body) return;
    var q = ($("gradeFilter") ? $("gradeFilter").value : "")
      .trim()
      .toLowerCase();
    var all = state.data.courses;
    var list = all.filter(function (c) {
      return !q || (c.code + " " + c.name).toLowerCase().indexOf(q) >= 0;
    });

    if (!list.length) {
      body.innerHTML =
        '<tr><td colspan="7" class="p-6 text-center text-onv">No courses found.</td></tr>';
    } else {
      body.innerHTML = list
        .map(function (c) {
          var p = currentPct(c);
          var sel = state.course === c.id ? " bg-low" : "";
          var diff =
            p != null && c.classAvg != null ? Math.round(p - c.classAvg) : null;
          return (
            '<tr class="hover:bg-low cursor-pointer' +
            sel +
            '" data-row="' +
            esc(c.id) +
            '">' +
            '<td class="p-3"><div class="font-semibold text-pri">' +
            esc(c.name) +
            '</div><div class="text-[11px] text-onv">' +
            esc(c.code) +
            "</div></td>" +
            '<td class="p-3">' +
            esc(c.credits) +
            "</td>" +
            '<td class="p-3"><div class="flex items-center gap-2"><span class="font-bold ' +
            gradeColor(p) +
            ' w-12">' +
            (p != null ? window.qa.round(p, 1) + "%" : "—") +
            "</span>" +
            '<div class="h-1.5 w-16 rounded-full bg-high overflow-hidden"><div class="h-full rounded-full bg-sec" style="width:' +
            window.qa.clamp(p || 0, 0, 100) +
            '%"></div></div></div></td>' +
            '<td class="p-3"><span class="px-2 py-0.5 rounded-md text-[11px] font-bold bg-high ' +
            gradeColor(p) +
            '">' +
            letter(p) +
            "</span></td>" +
            '<td class="p-3">' +
            (c.classAvg != null
              ? Math.round(c.classAvg) +
                "% " +
                (diff != null
                  ? '<span class="text-[11px] ' +
                    (diff >= 0 ? "text-emerald-600" : "text-err") +
                    '">(' +
                    (diff > 0 ? "+" : "") +
                    diff +
                    ")</span>"
                  : "")
              : "—") +
            "</td>" +
            '<td class="p-3">' +
            trendCell(c.trend) +
            "</td>" +
            '<td class="p-3 text-end"><button data-open="' +
            esc(c.id) +
            '" class="p-1.5 rounded-lg hover:bg-high" title="View breakdown" aria-label="View breakdown"><span class="material-symbols-outlined">stacked_bar_chart</span></button></td></tr>'
          );
        })
        .join("");
    }
    var foot = $("tfoot");
    if (foot)
      foot.textContent =
        "Showing " + list.length + " of " + all.length + " courses";
  }

  function renderCourseSelect() {
    var sel = $("courseSelect");
    if (!sel) return;
    sel.innerHTML = state.data.courses
      .map(function (c) {
        return (
          '<option value="' +
          esc(c.id) +
          '"' +
          (c.id === state.course ? " selected" : "") +
          ">" +
          esc(c.code + " — " + c.name) +
          "</option>"
        );
      })
      .join("");
  }

  function renderBreakdown() {
    var c = findCourse(state.course);
    var body = $("componentRows");
    if (!body) return;
    var title = $("breakdownTitle"),
      sub = $("breakdownSub"),
      foot = $("componentFoot");

    if (!c) {
      body.innerHTML =
        '<tr><td colspan="5" class="p-6 text-center text-onv">Select a course to see its breakdown.</td></tr>';
      if (title) title.textContent = "Grade Breakdown";
      if (sub) sub.textContent = "";
      if (foot) foot.textContent = "";
      return;
    }
    var p = currentPct(c);
    if (title) title.textContent = "Grade Breakdown";
    if (sub) sub.textContent = c.code + " · " + c.name;

    if (!c.components || !c.components.length) {
      body.innerHTML =
        '<tr><td colspan="5" class="p-6 text-center text-onv">No assessment components configured for this course yet.</td></tr>';
      if (foot) foot.textContent = "";
      return;
    }

    body.innerHTML = c.components
      .map(function (x) {
        var graded = x.score != null;
        var contrib = graded
          ? window.qa.round((x.weight * x.score) / 100, 1)
          : null;
        var status = graded
          ? '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-100 text-emerald-900">Graded</span>'
          : '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-100 text-amber-900">Pending</span>';
        return (
          '<tr class="hover:bg-low">' +
          '<td class="p-3 font-semibold text-pri">' +
          esc(x.name) +
          "</td>" +
          '<td class="p-3">' +
          esc(x.weight) +
          "%</td>" +
          '<td class="p-3 font-semibold ' +
          (graded ? gradeColor(x.score) : "text-onv") +
          '">' +
          (graded ? window.qa.round(x.score, 1) + "%" : "—") +
          "</td>" +
          '<td class="p-3">' +
          (graded ? contrib + " / " + x.weight : "— / " + x.weight) +
          "</td>" +
          '<td class="p-3">' +
          status +
          "</td></tr>"
        );
      })
      .join("");

    if (foot) {
      foot.textContent =
        "Earned " +
        window.qa.round(earnedPoints(c), 1) +
        " of " +
        window.qa.round(gradedWeight(c), 0) +
        " graded points · " +
        window.qa.round(remainingWeight(c), 0) +
        " points still to come" +
        (p != null
          ? " · current " + window.qa.round(p, 1) + "% (" + letter(p) + ")"
          : "");
    }
  }

  function renderGpaChart() {
    var svg = $("chart");
    var hist = state.data.gpaHistory.slice();
    var current = gpaOf(state.data.courses);
    var currentCredits = termCreditsOf(state.data.courses);
    if (
      current != null &&
      !hist.some(function (h) {
        return h.term === state.term;
      })
    )
      hist.push({ term: state.term, gpa: current, credits: currentCredits });
    var points = hist
      .map(function (h) {
        var isCurrent = h.term === state.term && current != null;
        return {
          term: h.term,
          gpa: isCurrent ? current : h.gpa,
          credits:
            isCurrent && currentCredits > 0 ? currentCredits : h.credits || 0,
        };
      })
      .filter(function (h) {
        return h.gpa != null;
      });
    if (!points.length && current != null)
      points = [{ term: state.term, gpa: current, credits: currentCredits }];

    if (svg) {
      var S = window.qa.size(svg, 800, 200),
        W = S.W,
        H = S.H,
        padX = 40,
        padY = 22;
      if (!points.length) {
        svg.innerHTML =
          '<text x="' +
          W / 2 +
          '" y="' +
          H / 2 +
          '" text-anchor="middle" fill="currentColor" class="text-onv" font-size="14">No GPA history yet</text>';
      } else {
        var step = points.length > 1 ? (W - padX * 2) / (points.length - 1) : 0;
        var x = function (i) {
          return points.length > 1 ? padX + i * step : W / 2;
        };
        var y = function (g) {
          return (
            H -
            padY -
            (window.qa.clamp(g, 0, CONFIG.maxGpa) / CONFIG.maxGpa) *
              (H - padY * 2)
          );
        };

        var grid = [1, 2, 3]
          .map(function (g) {
            return (
              '<line x1="' +
              padX +
              '" x2="' +
              (W - padX) +
              '" y1="' +
              y(g) +
              '" y2="' +
              y(g) +
              '" stroke="currentColor" class="text-out" stroke-dasharray="3 5" opacity="0.35"></line>'
            );
          })
          .join("");
        var line = points
          .map(function (p, i) {
            return x(i).toFixed(1) + "," + y(p.gpa).toFixed(1);
          })
          .join(" ");

        svg.innerHTML =
          grid +
          '<polygon points="' +
          x(0).toFixed(1) +
          "," +
          (H - padY) +
          " " +
          line +
          " " +
          x(points.length - 1).toFixed(1) +
          "," +
          (H - padY) +
          '" fill="currentColor" class="text-sec" opacity="0.12"></polygon>' +
          '<polyline points="' +
          line +
          '" fill="none" stroke="currentColor" class="text-sec" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"></polyline>' +
          points
            .map(function (p, i) {
              return (
                '<circle cx="' +
                x(i).toFixed(1) +
                '" cy="' +
                y(p.gpa).toFixed(1) +
                '" r="4.5" fill="currentColor" class="text-sec"><title>' +
                esc(p.term + ": " + window.qa.round(p.gpa, 2).toFixed(2)) +
                "</title></circle>" +
                '<text x="' +
                x(i).toFixed(1) +
                '" y="' +
                (y(p.gpa) - 10).toFixed(1) +
                '" text-anchor="middle" fill="currentColor" class="text-pri" font-size="12" font-weight="600">' +
                window.qa.round(p.gpa, 2).toFixed(2) +
                "</text>"
              );
            })
            .join("");
      }
    }

    var stats = $("chartStats");
    if (stats) {
      var vals = points.map(function (p) {
        return p.gpa;
      });
      var cumVal = cumulativeGpaOf(points);
      var cumulative =
        cumVal != null ? window.qa.round(cumVal, 2).toFixed(2) : "—";
      var best = vals.length ? Math.max.apply(null, vals) : null;
      var change =
        vals.length > 1
          ? window.qa.round(vals[vals.length - 1] - vals[vals.length - 2], 2)
          : null;
      stats.innerHTML = [
        ["Cumulative GPA", cumulative],
        [
          "Best semester",
          best != null ? window.qa.round(best, 2).toFixed(2) : "—",
        ],
        [
          "Last change",
          change != null ? (change > 0 ? "+" : "") + change.toFixed(2) : "—",
        ],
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

  function renderDonut() {
    var cs = state.data.courses.filter(function (c) {
      return currentPct(c) != null;
    });
    var groups = [
      {
        label: "A range",
        color: "emerald-500",
        test: function (p) {
          return p >= 90;
        },
      },
      {
        label: "B range",
        color: "sec",
        test: function (p) {
          return p >= 80 && p < 90;
        },
      },
      {
        label: "C range",
        color: "amber-400",
        test: function (p) {
          return p >= 70 && p < 80;
        },
      },
      {
        label: "D or below",
        color: "err",
        test: function (p) {
          return p < 70;
        },
      },
    ]
      .map(function (g) {
        g.count = cs.filter(function (c) {
          return g.test(currentPct(c));
        }).length;
        return g;
      })
      .filter(function (g) {
        return g.count > 0;
      });

    var cc = $("courseCount");
    if (cc) cc.textContent = cs.length;

    window.qa.donut(
      $("donut"),
      groups.map(function (g) {
        return {
          value: g.count,
          color: g.color,
          title: g.label + ": " + g.count,
        };
      }),
    );

    var legend = $("legend");
    if (legend) {
      legend.innerHTML = groups.length
        ? groups
            .map(function (g) {
              return (
                '<div class="flex items-center justify-between"><span class="flex items-center gap-2"><i class="w-2.5 h-2.5 rounded-sm bg-' +
                g.color +
                '"></i>' +
                esc(g.label) +
                '</span><span class="font-semibold text-pri">' +
                g.count +
                "</span></div>"
              );
            })
            .join("")
        : '<p class="text-sm text-onv">No grades yet.</p>';
    }
  }

  function renderClos() {
    var el = $("clos");
    if (!el) return;
    var c = findCourse(state.course);
    var list = [];
    (c ? [c] : state.data.courses).forEach(function (course) {
      (course.clos || []).forEach(function (x) {
        list.push({
          label: course.code + " · " + x.code,
          text: x.text,
          pct: Number(x.pct) || 0,
        });
      });
    });
    list.sort(function (a, b) {
      return a.pct - b.pct;
    });
    list = list.slice(0, 6);
    if (!list.length) {
      el.innerHTML =
        '<p class="text-sm text-onv">No learning outcome data yet.</p>';
      return;
    }

    el.innerHTML = list
      .map(function (x) {
        var bar =
          x.pct >= 75
            ? "bg-emerald-500"
            : x.pct >= 50
              ? "bg-amber-400"
              : "bg-err";
        return (
          '<div><div class="flex justify-between gap-2 text-xs font-semibold mb-1"><span class="text-pri">' +
          esc(x.label) +
          ' <span class="text-onv font-normal">' +
          esc(x.text) +
          '</span></span><span class="text-onv">' +
          x.pct +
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

  function buildAlerts() {
    var out = [];
    state.data.courses.forEach(function (c) {
      var p = currentPct(c);
      if (p == null) return;
      if (p < CONFIG.passMark + 5)
        out.push({
          sev: "high",
          title:
            c.code + " is close to failing (" + window.qa.round(p, 1) + "%)",
          text:
            "Aim for strong scores on the remaining " +
            window.qa.round(remainingWeight(c), 0) +
            " points.",
        });
      else if (c.trend <= -4)
        out.push({
          sev: "medium",
          title: c.code + " is dropping (" + c.trend + " pts)",
          text: "Review your last assessments and plan extra study sessions.",
        });
      if (c.classAvg != null && p < c.classAvg - 5 && p >= CONFIG.passMark + 5)
        out.push({
          sev: "medium",
          title: c.code + " is below the class average",
          text:
            "You are " +
            Math.round(c.classAvg - p) +
            " points under " +
            Math.round(c.classAvg) +
            "%.",
        });
    });
    return out.sort(function (a, b) {
      return (a.sev === "high" ? 0 : 1) - (b.sev === "high" ? 0 : 1);
    });
  }

  function renderAlerts() {
    var list = buildAlerts();
    var count = $("alertCount");
    if (count) count.textContent = list.length;
    var el = $("alerts");
    if (!el) return;
    if (!list.length) {
      el.innerHTML =
        '<p class="text-sm text-onv">No grade alerts. Keep it up!</p>';
      return;
    }
    el.innerHTML = list
      .map(function (a) {
        var high = a.sev === "high";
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

  function renderScale() {
    var el = $("scale");
    if (!el) return;
    el.innerHTML = SCALE.map(function (s, i) {
      var max = i === 0 ? 100 : SCALE[i - 1].min - 1;
      return (
        '<div class="flex items-center justify-between gap-2 p-2 rounded-lg bg-low"><span class="flex items-center gap-1.5"><i class="w-2.5 h-2.5 rounded-sm bg-' +
        s.color +
        '"></i>' +
        '<b class="text-pri">' +
        s.letter +
        '</b></span><span class="text-onv">' +
        s.min +
        "–" +
        max +
        " · " +
        s.points.toFixed(1) +
        "</span></div>"
      );
    }).join("");
  }

  function renderAll() {
    renderHeader();
    renderKpis();
    renderCourseTable();
    renderCourseSelect();
    renderBreakdown();
    renderGpaChart();
    renderDonut();
    renderClos();
    renderAlerts();
    renderScale();
    resetWhatIf();
  }

  function renderSelection() {
    renderCourseTable();
    renderCourseSelect();
    renderBreakdown();
    renderClos();
    resetWhatIf();
  }

  function resetWhatIf() {
    var el = $("whatIfResult");
    if (el) {
      el.className = "p-3 rounded-lg bg-low text-sm text-onv";
      el.textContent = state.course
        ? "Enter a target and press Calculate."
        : "Select a course and calculate.";
    }
  }

  function calculate() {
    var el = $("whatIfResult");
    if (!el) return;
    var c = findCourse(state.course);
    if (!c) {
      notify("Select a course first.");
      return;
    }

    var target = Number($("targetGrade") ? $("targetGrade").value : NaN);
    if (isNaN(target) || target < 0 || target > 100) {
      notify("Enter a target between 0 and 100.");
      return;
    }

    var rem = remainingWeight(c);
    var earned = earnedPoints(c);
    var total =
      window.qa.sum(
        c.components.map(function (x) {
          return x.weight;
        }),
      ) || 100;
    var tone = "bg-low text-onv",
      msg;

    if (rem <= 0) {
      var finalPct = (earned / total) * 100;
      msg =
        "All components are graded. Your final grade is " +
        window.qa.round(finalPct, 1) +
        "% (" +
        letter(finalPct) +
        ").";
    } else {
      var needed = (((target * total) / 100 - earned) / rem) * 100;
      var pending = c.components
        .filter(function (x) {
          return x.score == null;
        })
        .map(function (x) {
          return x.name;
        })
        .join(", ");
      if (needed > 100) {
        var maxPct = ((earned + rem) / total) * 100;
        tone = "bg-errc text-err";
        msg =
          "A target of " +
          target +
          "% is out of reach. Even with 100% on " +
          pending +
          ", the best you can reach is " +
          window.qa.round(maxPct, 1) +
          "%.";
      } else if (needed <= 0) {
        tone = "bg-emerald-100 text-emerald-900";
        msg =
          "You already secured " +
          target +
          "%. Even with 0% on " +
          pending +
          ", you finish at " +
          window.qa.round((earned / total) * 100, 1) +
          "% or higher.";
      } else {
        tone =
          needed >= 90 ? "bg-amber-100 text-amber-900" : "bg-high text-pri";
        msg =
          "You need an average of " +
          window.qa.round(needed, 1) +
          "% across " +
          pending +
          " (" +
          window.qa.round(rem, 0) +
          " points) to finish with " +
          target +
          "%.";
      }
    }
    el.className = "p-3 rounded-lg text-sm " + tone;
    el.textContent = msg;
  }

  function exportTranscript() {
    var cs = state.data.courses;
    if (!cs.length) {
      notify("Nothing to export.");
      return;
    }
    var q =
      (window.api && window.api.csvCell) ||
      function (v) {
        var s = String(v == null ? "" : v);
        return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      };
    var lines = [
      [
        "Term",
        "Code",
        "Course",
        "Credits",
        "Current %",
        "Grade",
        "Points",
        "Class avg %",
      ]
        .map(q)
        .join(","),
    ];
    cs.forEach(function (c) {
      var p = currentPct(c);
      lines.push(
        [
          state.term,
          c.code,
          c.name,
          c.credits,
          p != null ? window.qa.round(p, 1) : "",
          letter(p),
          p != null ? scaleOf(p).points : "",
          c.classAvg != null ? c.classAvg : "",
        ]
          .map(q)
          .join(","),
      );
    });
    var gpa = gpaOf(cs);
    if (gpa != null) {
      lines.push(
        [
          state.term,
          "",
          "Term GPA",
          window.qa.sum(
            cs.map(function (c) {
              return c.credits;
            }),
          ),
          "",
          "",
          window.qa.round(gpa, 2).toFixed(2),
          "",
        ]
          .map(q)
          .join(","),
      );
    }

    var blob = new Blob(["\ufeff" + lines.join("\r\n")], {
      type: "text/csv;charset=utf-8",
    });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download =
      "smart-qa-grades" +
      (state.term ? "-" + state.term.toLowerCase().replace(/\s+/g, "-") : "") +
      ".csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1000);
    notify("Exported grades CSV.");
  }

  function fetchAndRender(term, initialCourseId) {
    return load(term).then(function (d) {
      state.data = d;
      if (d.scale && d.scale.length) applyScale(d.scale);
      state.term = d.term || term || "";
      if (initialCourseId != null && findCourse(initialCourseId)) {
        state.course = findCourse(initialCourseId).id;
      } else if (!findCourse(state.course)) {
        state.course = d.courses[0] ? d.courses[0].id : null;
      }
      renderAll();
    });
  }

  function init() {
    var params = new URLSearchParams(window.location.search);
    var requestedCourse = params.get("course");

    var termSel = $("termSelect");
    if (termSel)
      termSel.addEventListener("change", function () {
        fetchAndRender(termSel.value).catch(function (err) {
          window.api.showLoadError(err);
        });
      });

    var filter = $("gradeFilter");
    if (filter)
      filter.addEventListener("input", function () {
        if (state.data) renderCourseTable();
      });

    var rows = $("gradeRows");
    if (rows)
      rows.addEventListener("click", function (e) {
        var btn = e.target.closest("[data-open]");
        var tr = e.target.closest("[data-row]");
        var id = btn
          ? btn.getAttribute("data-open")
          : tr
            ? tr.getAttribute("data-row")
            : null;
        if (!id || !state.data) return;
        var c = findCourse(id);
        if (!c) return;
        state.course = c.id;
        renderSelection();
      });

    var courseSel = $("courseSelect");
    if (courseSel)
      courseSel.addEventListener("change", function () {
        if (!state.data) return;
        var c = findCourse(courseSel.value);
        state.course = c ? c.id : null;
        renderSelection();
      });

    var calc = $("calcBtn");
    if (calc) calc.addEventListener("click", calculate);

    var targetInput = $("targetGrade");
    if (targetInput)
      targetInput.addEventListener("keydown", function (e) {
        if (e.key === "Enter") calculate();
      });

    var exp = $("export");
    if (exp) exp.addEventListener("click", exportTranscript);

    window.qa.onResize(function () {
      if (state.data) renderGpaChart();
    });

    fetchAndRender("", requestedCourse).catch(function (err) {
      window.api.showLoadError(err);
    });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
