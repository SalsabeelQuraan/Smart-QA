/* Smart QA - public/js/pages/professor-exam-analysis.js
	Exam & quiz quality analysis: KPIs, score distribution, difficulty vs. discrimination
	scatter, question-level table, Bloom balance, CLO coverage, distractor analysis,
	quality flags and a recommendation.

	Matches professor/exam-analysis.html (IDs: examBadge, meta, examSelect, export, reanalyze,
	kpis, dist, distLegend, distStats, scatter, qFilter, qStatus, qRows, tfoot, reco,
	bloomBars, cloBars, distractorQ, distractors, flagCount, flags).

		GET    /api/professor/exams                 -> { exams: [ExamDetail, ...] }
		POST   /api/professor/exams/:id/analyze     -> { exam: ExamDetail }
		DELETE /api/professor/exams/:id             -> { ok: true }
	ExamDetail = {
		id, title, kind ('Midterm'|'Quiz'|...), course, date, students, reliability?,
		scores?: [percent per student]  (or distribution?: [10 bin counts, 0-10 ... 90-100]),
		questions: [{ id, text, clo, bloom, difficulty (0-1, share correct), discrimination (-1..1),
					avgTime (seconds), distractors?: [{ label, pct, correct }] }]
	}
	If the server is unreachable the page runs in demo mode with generated sample data.
*/
(function () {
  "use strict";

  var CONFIG = {
    base: "/api/professor/exams",
    passMark: 60,
    ideal: { pMin: 0.3, pMax: 0.8, dMin: 0.3 },
  };

  var BLOOM = [
    "Remember",
    "Understand",
    "Apply",
    "Analyze",
    "Evaluate",
    "Create",
  ];

  var state = { exams: [], examId: null, distQ: null, demo: false };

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
      timeout: opts.timeout,
    });
  }

  function mean(a) {
    return Array.isArray(a) && a.length
      ? a.reduce(function (s, v) {
          return s + Number(v || 0);
        }, 0) / a.length
      : 0;
  }

  function median(a) {
    if (!a.length) return 0;
    var s = a.slice().sort(function (x, y) {
      return x - y;
    });
    var m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }

  function stdev(a) {
    if (a.length < 2) return 0;
    var m = window.qa.mean ? window.qa.mean(a) : mean(a);
    return Math.sqrt(
      a.reduce(function (s, v) {
        return s + (v - m) * (v - m);
      }, 0) /
        (a.length - 1),
    );
  }

  function formatTime(sec) {
    sec = Math.round(Number(sec) || 0);
    return sec >= 60
      ? Math.floor(sec / 60) + "m " + (sec % 60) + "s"
      : sec + "s";
  }

  function sampleExam(id, title, kind, course, seed, mu) {
    var rand = window.qa.rng(seed);
    function gauss() {
      return (
        Math.sqrt(-2 * Math.log(rand() || 1e-9)) *
        Math.cos(2 * Math.PI * rand())
      );
    }

    var scores = [];
    for (var i = 0; i < 48; i++)
      scores.push(
        window.qa.round(window.qa.clamp(mu + gauss() * 14, 8, 100), 1),
      );

    var defs = [
      [
        "Define a primary key and list its properties",
        "CLO1",
        "Remember",
        0.88,
        0.21,
        38,
      ],
      [
        "Identify the highest normal form of the relation",
        "CLO2",
        "Understand",
        0.74,
        0.42,
        70,
      ],
      [
        "Write a SELECT with GROUP BY and HAVING",
        "CLO3",
        "Apply",
        0.63,
        0.47,
        95,
      ],
      [
        "Which join returns unmatched rows from the left table?",
        "CLO3",
        "Understand",
        0.91,
        0.12,
        40,
      ],
      ["Decompose the schema into BCNF", "CLO2", "Apply", 0.41, 0.52, 150],
      [
        "Compare B-tree and hash indexes for range queries",
        "CLO4",
        "Analyze",
        0.33,
        0.36,
        130,
      ],
      [
        "Which isolation level prevents phantom reads?",
        "CLO5",
        "Remember",
        0.58,
        0.28,
        55,
      ],
      [
        "Evaluate the schema design for update anomalies",
        "CLO4",
        "Evaluate",
        0.22,
        0.31,
        160,
      ],
      ["What does ACID stand for?", "CLO5", "Remember", 0.95, 0.08, 25],
      [
        "Trace the output of the given transaction schedule",
        "CLO5",
        "Apply",
        0.52,
        0.44,
        120,
      ],
      [
        "Which of the following is NOT a valid foreign key action?",
        "CLO1",
        "Understand",
        0.47,
        -0.04,
        65,
      ],
      [
        "Design an ER model for a library system",
        "CLO6",
        "Create",
        0.37,
        0.39,
        210,
      ],
    ];

    var questions = defs.map(function (d, i) {
      var p = d[3];
      var wrong = [rand() + 0.4, rand() + 0.3, rand() + 0.2];
      if (i === 3) wrong = [1, 0.02, 0.01];
      var sum = wrong.reduce(function (a, b) {
        return a + b;
      }, 0);
      var labels = ["A", "B", "C", "D"];
      var correctIdx = i % 4;
      var wi = 0;
      var dist = labels.map(function (l, idx) {
        if (idx === correctIdx)
          return { label: l, pct: window.qa.round(p * 100, 0), correct: true };
        var share = (wrong[wi++] / sum) * (1 - p) * 100;
        return { label: l, pct: window.qa.round(share, 0), correct: false };
      });
      return {
        id: "Q" + (i + 1),
        text: d[0],
        clo: d[1],
        bloom: d[2],
        difficulty: p,
        discrimination: d[4],
        avgTime: d[5],
        distractors: dist,
      };
    });

    return {
      id: id,
      title: title,
      kind: kind,
      course: course,
      date: "2026-10-" + (id === "e1" ? "14" : "28"),
      students: scores.length,
      reliability: id === "e1" ? 0.78 : 0.69,
      scores: scores,
      questions: questions,
    };
  }

  function sampleData() {
    return {
      exams: [
        sampleExam("e1", "CS301 Midterm Exam", "Midterm", "CS301", 11, 68),
        sampleExam("e2", "CS301 Quiz 2", "Quiz", "CS301", 29, 74),
      ],
    };
  }

  function load() {
    return request(CONFIG.base)
      .then(function (data) {
        state.exams = data.exams || [];
        state.demo = false;
      })
      .catch(function (err) {
        if (err && err.message === "unauthorized") throw err;
        if (!(window.api && window.api.demoEnabled())) throw err;
        state.exams = sampleData().exams;
        state.demo = true;
        notify("Demo mode: server not reachable.");
      });
  }

  function currentExam() {
    return (
      state.exams.filter(function (e) {
        return e.id === state.examId;
      })[0] || null
    );
  }

  function quality(q) {
    var p = Number(q.difficulty),
      d = Number(q.discrimination);
    if (d < 0.15 || p < 0.15 || p > 0.95) return "bad";
    if (p < CONFIG.ideal.pMin || p > CONFIG.ideal.pMax || d < CONFIG.ideal.dMin)
      return "warn";
    return "ok";
  }

  function difficultyLabel(p) {
    if (p < 0.3) return "Hard";
    if (p > 0.8) return "Easy";
    return "Moderate";
  }

  function bins(exam) {
    if (exam.distribution && exam.distribution.length === 10)
      return exam.distribution.map(Number);
    var out = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    (exam.scores || []).forEach(function (s) {
      out[window.qa.clamp(Math.floor(s / 10), 0, 9)]++;
    });
    return out;
  }

  function summary(exam) {
    var scores = exam.scores || [];
    var st = exam.stats || {};
    var m = st.mean != null ? st.mean : mean(scores);
    return {
      mean: window.qa.round(m, 1),
      median: window.qa.round(
        st.median != null ? st.median : median(scores),
        1,
      ),
      sd: window.qa.round(st.sd != null ? st.sd : stdev(scores), 1),
      pass: window.qa.round(
        st.passRate != null
          ? st.passRate
          : scores.length
            ? (scores.filter(function (s) {
                return s >= CONFIG.passMark;
              }).length /
                scores.length) *
              100
            : 0,
        0,
      ),
      reliability: exam.reliability != null ? Number(exam.reliability) : null,
    };
  }

  function bloomCounts(exam) {
    var c = {};
    BLOOM.forEach(function (b) {
      c[b] = 0;
    });
    exam.questions.forEach(function (q) {
      if (c[q.bloom] != null) c[q.bloom]++;
    });
    return c;
  }

  function cloMap(exam) {
    var m = {};
    exam.questions.forEach(function (q) {
      if (!q.clo || q.clo === "—") return;
      if (!m[q.clo]) m[q.clo] = { count: 0, p: [] };
      m[q.clo].count++;
      m[q.clo].p.push(Number(q.difficulty));
    });
    return m;
  }

  function nonFunctional(q) {
    return (q.distractors || []).filter(function (d) {
      return !d.correct && d.pct < 5;
    });
  }

  function buildFlags(exam) {
    var flags = [];
    var sm = summary(exam);

    exam.questions.forEach(function (q) {
      var ql = quality(q);
      if (Number(q.discrimination) < 0.15) {
        flags.push({
          sev: Number(q.discrimination) < 0 ? "high" : "medium",
          title:
            q.id +
            ": poor discrimination (" +
            window.qa.round(q.discrimination, 2) +
            ")",
          text:
            Number(q.discrimination) < 0
              ? "Strong students score lower than weak ones. Check the answer key."
              : "This item barely separates strong and weak students.",
        });
      } else if (
        ql === "warn" &&
        (q.difficulty < CONFIG.ideal.pMin || q.difficulty > CONFIG.ideal.pMax)
      ) {
        flags.push({
          sev: "medium",
          title:
            q.id +
            ": " +
            difficultyLabel(q.difficulty).toLowerCase() +
            " item (" +
            window.qa.round(q.difficulty, 2) +
            ")",
          text: "Target a difficulty between 0.30 and 0.80.",
        });
      }
      var nf = nonFunctional(q);
      if (q.ambiguity && q.ambiguity.length) {
        flags.push({
          sev: "medium",
          title: q.id + ": possible ambiguity",
          text: q.ambiguity.join("; ") + ".",
        });
      }
      if (q.inScope === false) {
        flags.push({
          sev: "medium",
          title: q.id + ": not found in the lecture slides",
          text:
            "Only " +
            q.slideMatch +
            "% of its key words appear in the uploaded slides. Make sure it was taught.",
        });
      }
      if (nf.length) {
        flags.push({
          sev: "medium",
          title:
            q.id +
            ": " +
            nf.length +
            " non-functional distractor" +
            (nf.length > 1 ? "s" : ""),
          text:
            "Option " +
            nf
              .map(function (d) {
                return d.label;
              })
              .join(", ") +
            " was chosen by fewer than 5% of students.",
        });
      }
    });

    var cm = cloMap(exam);
    Object.keys(cm)
      .sort()
      .forEach(function (k) {
        if (cm[k].count < 2)
          flags.push({
            sev: "medium",
            title: k + " assessed by one question",
            text: "Add at least one more item to measure this outcome reliably.",
          });
      });

    var bc = bloomCounts(exam);
    var total = exam.questions.length || 1;
    var lower = (bc.Remember + bc.Understand) / total;
    if (lower > 0.6)
      flags.push({
        sev: "medium",
        title: "Exam is recall-heavy",
        text:
          Math.round(lower * 100) +
          "% of items test remembering or understanding.",
      });

    if (sm.reliability != null && sm.reliability < 0.7) {
      flags.push({
        sev: "high",
        title: "Low reliability (" + window.qa.round(sm.reliability, 2) + ")",
        text: "Aim for 0.70 or higher. Revise weak items and add more questions.",
      });
    }
    var tc = exam.timeCheck;
    if (tc && tc.status === "short") {
      flags.push({
        sev: "high",
        title: "Exam time looks too short",
        text:
          "The questions need about " +
          tc.neededMin +
          " min but the exam gives " +
          tc.durationMin +
          " min.",
      });
    } else if (tc && tc.status === "long") {
      flags.push({
        sev: "medium",
        title: "Exam time looks too long",
        text:
          "The questions need about " +
          tc.neededMin +
          " min but the exam gives " +
          tc.durationMin +
          " min.",
      });
    }
    if (sm.mean > 85 || sm.mean < CONFIG.passMark) {
      flags.push({
        sev: "medium",
        title: "Unusual class average (" + sm.mean + "%)",
        text:
          "The exam may be too " +
          (sm.mean > 85 ? "easy" : "hard") +
          " overall.",
      });
    }
    return flags.sort(function (a, b) {
      return (a.sev === "high" ? 0 : 1) - (b.sev === "high" ? 0 : 1);
    });
  }

  function renderSelect() {
    var sel = $("examSelect");
    if (!sel) return;
    sel.innerHTML = state.exams
      .map(function (e) {
        return (
          '<option value="' +
          esc(e.id) +
          '"' +
          (e.id === state.examId ? " selected" : "") +
          ">" +
          esc(e.title) +
          "</option>"
        );
      })
      .join("");
  }

  function renderHeader(exam) {
    var badge = $("examBadge");
    if (badge)
      badge.textContent =
        (exam.kind || "Exam") + " · " + exam.questions.length + " questions";
    var meta = $("meta");
    if (meta)
      meta.textContent = [exam.course, exam.date, exam.students + " students"]
        .filter(Boolean)
        .join(" · ");
  }

  function renderKpis(exam) {
    var el = $("kpis");
    if (!el) return;
    var sm = summary(exam);
    var qs = exam.questions;
    var good = qs.filter(function (q) {
      return quality(q) === "ok";
    }).length;
    var goodPct = qs.length ? Math.round((good / qs.length) * 100) : 0;
    var avgP = window.qa.round(
      mean(
        qs.map(function (q) {
          return Number(q.difficulty);
        }),
      ),
      2,
    );
    var avgD = window.qa.round(
      mean(
        qs.map(function (q) {
          return Number(q.discrimination);
        }),
      ),
      2,
    );

    el.innerHTML =
      kpi(
        "percent",
        "Class average",
        sm.mean + "%",
        "Pass rate " + sm.pass + "%",
        sm.mean < CONFIG.passMark ? "bad" : "",
      ) +
      kpi(
        "verified",
        "Good items",
        goodPct + "%",
        good + " of " + qs.length + " questions",
        goodPct < 50 ? "bad" : goodPct < 70 ? "warn" : "",
      ) +
      kpi(
        "speed",
        "Avg. difficulty",
        avgP,
        difficultyLabel(avgP) + " (ideal 0.30–0.80)",
        avgP < 0.3 || avgP > 0.8 ? "warn" : "",
      ) +
      kpi(
        "call_split",
        "Avg. discrimination",
        avgD,
        sm.reliability != null
          ? "Reliability " + window.qa.round(sm.reliability, 2)
          : "Ideal ≥ 0.30",
        avgD < 0.2 ? "bad" : avgD < 0.3 ? "warn" : "",
      );
  }

  function renderDistribution(exam) {
    var el = $("dist");
    if (!el) return;
    var b = bins(exam);
    var max = Math.max.apply(null, b.concat([1]));

    el.innerHTML = b
      .map(function (n, i) {
        var tone =
          i < CONFIG.passMark / 10
            ? "bg-err"
            : i >= 8
              ? "bg-emerald-500"
              : "bg-sec";
        var h = Math.round((n / max) * 100);
        return (
          '<div class="flex-1 h-full flex flex-col items-center gap-1">' +
          '<div class="text-[10px] font-semibold text-onv">' +
          n +
          "</div>" +
          '<div class="flex-1 w-full flex items-end"><div class="w-full rounded-t ' +
          tone +
          '" style="height:' +
          h +
          '%" title="' +
          i * 10 +
          "–" +
          (i === 9 ? 100 : i * 10 + 9) +
          ": " +
          n +
          ' students"></div></div>' +
          '<div class="text-[10px] text-onv">' +
          i * 10 +
          "</div></div>"
        );
      })
      .join("");

    var legend = $("distLegend");
    if (legend) {
      legend.innerHTML =
        '<span class="flex items-center gap-1"><i class="w-2.5 h-2.5 rounded-sm bg-err"></i>Below pass</span>' +
        '<span class="flex items-center gap-1"><i class="w-2.5 h-2.5 rounded-sm bg-sec"></i>Pass</span>' +
        '<span class="flex items-center gap-1"><i class="w-2.5 h-2.5 rounded-sm bg-emerald-500"></i>80+</span>';
    }

    var stats = $("distStats");
    if (stats) {
      var sm = summary(exam);
      stats.innerHTML = [
        ["Mean", sm.mean + "%"],
        ["Median", sm.median + "%"],
        ["Std. deviation", sm.sd],
        ["Pass rate", sm.pass + "%"],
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

  function renderScatter(exam) {
    var svg = $("scatter");
    if (!svg) return;
    var S = window.qa.size(svg, 800, 260),
      W = S.W,
      H = S.H,
      padL = 20,
      padR = 20,
      padT = 24,
      padB = 24;
    var dMin = -0.1,
      dMax = 0.7;
    function x(p) {
      return padL + window.qa.clamp(p, 0, 1) * (W - padL - padR);
    }
    function y(d) {
      return (
        H -
        padB -
        ((window.qa.clamp(d, dMin, dMax) - dMin) / (dMax - dMin)) *
          (H - padT - padB)
      );
    }

    var ix = x(CONFIG.ideal.pMin),
      iw = x(CONFIG.ideal.pMax) - ix;
    var iy = y(dMax),
      ih = y(CONFIG.ideal.dMin) - iy;

    var html =
      '<rect x="' +
      ix +
      '" y="' +
      iy +
      '" width="' +
      iw +
      '" height="' +
      ih +
      '" fill="currentColor" class="text-emerald-500" opacity="0.12" rx="6"></rect>' +
      '<line x1="' +
      padL +
      '" x2="' +
      (W - padR) +
      '" y1="' +
      y(0) +
      '" y2="' +
      y(0) +
      '" stroke="currentColor" class="text-out" stroke-dasharray="4 4" opacity="0.5"></line>';

    exam.questions.forEach(function (q) {
      var ql = quality(q);
      var cls =
        ql === "ok"
          ? "text-emerald-500"
          : ql === "warn"
            ? "text-amber-400"
            : "text-err";
      var cx = x(q.difficulty),
        cy = y(q.discrimination);
      html +=
        '<g class="' +
        cls +
        '"><circle cx="' +
        cx.toFixed(1) +
        '" cy="' +
        cy.toFixed(1) +
        '" r="7" fill="currentColor" opacity="0.9"><title>' +
        esc(
          (ql === "ok" ? "Good" : ql === "warn" ? "Review" : "Problematic") +
            " · " +
            q.id +
            " — difficulty " +
            window.qa.round(q.difficulty, 2) +
            ", discrimination " +
            window.qa.round(q.discrimination, 2),
        ) +
        "</title></circle></g>";
    });
    svg.innerHTML = html;
  }

  function qualityBadge(ql) {
    var map = {
      ok: ["bg-emerald-100 text-emerald-900", "Good"],
      warn: ["bg-amber-100 text-amber-900", "Review"],
      bad: ["bg-errc text-err", "Problematic"],
    };
    return (
      '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold ' +
      map[ql][0] +
      '">' +
      map[ql][1] +
      "</span>"
    );
  }

  function filteredQuestions(exam) {
    var q = ($("qFilter") ? $("qFilter").value : "").trim().toLowerCase();
    var st = $("qStatus") ? $("qStatus").value : "";
    return exam.questions.filter(function (x) {
      if (st && quality(x) !== st) return false;
      if (
        q &&
        (x.id + " " + x.text + " " + x.clo + " " + x.bloom)
          .toLowerCase()
          .indexOf(q) < 0
      )
        return false;
      return true;
    });
  }

  function renderTable(exam) {
    var body = $("qRows");
    if (!body) return;
    var list = filteredQuestions(exam);

    if (!list.length) {
      body.innerHTML =
        '<tr><td colspan="8" class="p-6 text-center text-onv">No questions match your filters.</td></tr>';
    } else {
      body.innerHTML = list
        .map(function (q) {
          var ql = quality(q);
          var sel = state.distQ === q.id ? " bg-low" : "";
          var dClass =
            q.discrimination < 0.15
              ? "text-err"
              : q.discrimination < 0.3
                ? "text-amber-600"
                : "text-pri";

          var formatTimeCell = q.avgTime ? formatTime(q.avgTime) : "—";

          return (
            '<tr class="hover:bg-low' +
            sel +
            '">' +
            '<td class="p-3 max-w-[16rem]"><div class="font-semibold text-pri">' +
            esc(q.id) +
            '</div><div class="text-[11px] text-onv truncate" title="' +
            esc(q.text) +
            '">' +
            esc(q.text) +
            "</div></td>" +
            '<td class="p-3">' +
            esc(q.clo) +
            "</td>" +
            '<td class="p-3">' +
            esc(q.bloom) +
            '<div class="text-[11px] text-onv">' +
            esc(q.type || "") +
            (q.typeSource === "guessed" ? " (guessed)" : "") +
            "</div>" +
            "</td>" +
            '<td class="p-3">' +
            window.qa.round(q.difficulty, 2) +
            ' <span class="text-[11px] text-onv">' +
            difficultyLabel(q.difficulty) +
            "</span></td>" +
            '<td class="p-3 font-semibold ' +
            dClass +
            '">' +
            window.qa.round(q.discrimination, 2) +
            "</td>" +
            '<td class="p-3 whitespace-nowrap">' +
            formatTimeCell +
            "</td>" +
            '<td class="p-3">' +
            qualityBadge(ql) +
            "</td>" +
            '<td class="p-3 text-end"><button data-q="' +
            esc(q.id) +
            '" class="p-1.5 rounded-lg hover:bg-high" title="View distractors" aria-label="View distractors"><span class="material-symbols-outlined">fact_check</span></button></td></tr>'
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
        exam.questions.length +
        " questions";
  }

  function renderBloom(exam) {
    var el = $("bloomBars");
    if (!el) return;
    var c = bloomCounts(exam);
    var known = BLOOM.reduce(function (s, b) {
      return s + c[b];
    }, 0);
    if (!known) {
      el.innerHTML =
        '<p class="text-sm text-onv">Add a "bloom" or "text" row to the CSV to see this chart.</p>';
      return;
    }
    var total = exam.questions.length || 1;
    el.innerHTML = BLOOM.map(function (b) {
      var pct = Math.round((c[b] / total) * 100);
      return (
        '<div><div class="flex justify-between text-xs font-semibold mb-1"><span class="text-pri">' +
        b +
        '</span><span class="text-onv">' +
        c[b] +
        " · " +
        pct +
        "%</span></div>" +
        '<div class="h-2 rounded-full bg-high overflow-hidden"><div class="h-full rounded-full bg-sec" style="width:' +
        pct +
        '%"></div></div></div>'
      );
    }).join("");
  }

  function renderClos(exam) {
    var el = $("cloBars");
    if (!el) return;
    var m = cloMap(exam);
    var total = exam.questions.length || 1;
    var keys = Object.keys(m).sort();
    if (!keys.length) {
      el.innerHTML = '<p class="text-sm text-onv">No CLO data.</p>';
      return;
    }
    el.innerHTML = keys
      .map(function (k) {
        var share = Math.round((m[k].count / total) * 100);
        var perf = Math.round(mean(m[k].p) * 100);
        var bar =
          m[k].count < 2
            ? "bg-err"
            : m[k].count < 3
              ? "bg-amber-400"
              : "bg-emerald-500";
        return (
          '<div><div class="flex justify-between text-xs font-semibold mb-1"><span class="text-pri">' +
          esc(k) +
          '</span><span class="text-onv">' +
          m[k].count +
          " Q · avg. correct " +
          perf +
          "%</span></div>" +
          '<div class="h-2 rounded-full bg-high overflow-hidden"><div class="h-full rounded-full ' +
          bar +
          '" style="width:' +
          window.qa.clamp(share * 3, 4, 100) +
          '%"></div></div></div>'
        );
      })
      .join("");
  }

  function renderDistractors(exam) {
    var label = $("distractorQ");
    var el = $("distractors");
    if (!el) return;

    var q = exam.questions.filter(function (x) {
      return x.id === state.distQ;
    })[0];
    if (!q) {
      q =
        exam.questions.filter(function (x) {
          return nonFunctional(x).length;
        })[0] ||
        exam.questions.filter(function (x) {
          return x.distractors && x.distractors.length;
        })[0];
      state.distQ = q ? q.id : null;
    }

    var card = el.closest(".bg-card");
    if (!q || !q.distractors || !q.distractors.length) {
      if (card) card.style.display = "none";
      el.innerHTML = "";
      return;
    }
    if (card) card.style.display = "";

    if (label) label.textContent = q.id + " — " + q.text;

    el.innerHTML = q.distractors
      .map(function (d) {
        var weak = !d.correct && d.pct < 5;
        var bar = d.correct ? "bg-emerald-500" : weak ? "bg-err" : "bg-sec";
        return (
          '<div><div class="flex justify-between text-xs font-semibold mb-1"><span class="text-pri">' +
          esc(d.label) +
          (d.correct
            ? ' <span class="text-emerald-600">(correct)</span>'
            : "") +
          (weak ? ' <span class="text-err">(unused)</span>' : "") +
          '</span><span class="text-onv">' +
          esc(d.pct) +
          "%</span></div>" +
          '<div class="h-2 rounded-full bg-high overflow-hidden"><div class="h-full rounded-full ' +
          bar +
          '" style="width:' +
          window.qa.clamp(d.pct, 0, 100) +
          '%"></div></div></div>'
        );
      })
      .join("");
  }

  function renderFlags(exam) {
    var flags = buildFlags(exam);
    var count = $("flagCount");
    if (count) count.textContent = flags.length;
    var el = $("flags");
    if (!el) return flags;
    if (!flags.length) {
      el.innerHTML =
        '<p class="text-sm text-onv">No quality flags. Nice work.</p>';
      return flags;
    }

    el.innerHTML = flags
      .slice(0, 12)
      .map(function (f) {
        var high = f.sev === "high";
        return (
          '<div class="flex gap-2 p-3 rounded-lg ' +
          (high ? "bg-errc text-err" : "bg-amber-100 text-amber-900") +
          ' text-sm">' +
          '<span class="material-symbols-outlined">' +
          (high ? "error" : "warning") +
          "</span>" +
          "<div><b>" +
          esc(f.title) +
          '</b><p class="text-xs">' +
          esc(f.text) +
          "</p></div></div>"
        );
      })
      .join("");
    return flags;
  }

  function renderReco(exam, flags) {
    var el = $("reco");
    if (!el) return;
    var bad = exam.questions.filter(function (q) {
      return quality(q) === "bad";
    });
    var warn = exam.questions.filter(function (q) {
      return quality(q) === "warn";
    });
    var title, text;

    if (bad.length) {
      title =
        "Revise " +
        bad.length +
        " problematic question" +
        (bad.length > 1 ? "s" : "");
      text =
        bad
          .map(function (q) {
            return q.id;
          })
          .join(", ") +
        " should be rewritten or removed before the next sitting.";
    } else if (warn.length) {
      title =
        "Fine-tune " + warn.length + " item" + (warn.length > 1 ? "s" : "");
      text =
        "Adjust difficulty or distractors for " +
        warn
          .slice(0, 4)
          .map(function (q) {
            return q.id;
          })
          .join(", ") +
        ".";
    } else {
      title = "Exam quality looks strong";
      text =
        "All items fall within the recommended difficulty and discrimination ranges.";
    }
    el.innerHTML =
      '<div class="flex justify-between text-[11px]"><span class="px-2 py-0.5 rounded-full bg-white/15 font-semibold">Recommendation</span>' +
      '<span class="material-symbols-outlined">auto_awesome</span></div>' +
      '<div class="text-lg font-semibold">' +
      esc(title) +
      "</div>" +
      '<p class="text-sm text-slate-300">' +
      esc(text) +
      "</p>" +
      '<div class="text-xs text-slate-400">' +
      flags.length +
      " quality flag" +
      (flags.length === 1 ? "" : "s") +
      " detected</div>";
  }

  function renderAll() {
    var exam = currentExam();
    if (!exam) {
      renderSelect();
      [
        "kpis",
        "dist",
        "distLegend",
        "distStats",
        "scatter",
        "bloomBars",
        "cloBars",
        "distractors",
        "flags",
        "reco",
      ].forEach(function (id) {
        var el = $(id);
        if (el) el.innerHTML = "";
      });
      ["examBadge", "meta", "flagCount", "distractorQ"].forEach(function (id) {
        var el = $(id);
        if (el) el.textContent = "";
      });
      var body = $("qRows");
      if (body)
        body.innerHTML =
          '<tr><td colspan="8" class="p-6 text-center text-onv">No exams found.</td></tr>';
      var foot = $("tfoot");
      if (foot) foot.textContent = "";
      return;
    }
    renderSelect();
    renderHeader(exam);
    renderKpis(exam);
    renderDistribution(exam);
    renderScatter(exam);
    renderTable(exam);
    renderBloom(exam);
    renderClos(exam);
    renderDistractors(exam);
    renderReco(exam, renderFlags(exam));
  }

  function reanalyze() {
    var exam = currentExam();
    if (!exam) return;
    var btn = $("reanalyze");
    if (btn) btn.disabled = true;

    var done = function () {
      if (btn) btn.disabled = false;
      renderAll();
    };

    if (state.demo) {
      setTimeout(function () {
        notify("Analysis re-run (demo data).");
        done();
      }, 500);
      return;
    }
    request(CONFIG.base + "/" + encodeURIComponent(exam.id) + "/analyze", {
      method: "POST",
      timeout: 90000,
    })
      .then(function (res) {
        var updated = res.exam || res;
        var i = state.exams.indexOf(exam);
        if (i >= 0 && updated && updated.questions) state.exams[i] = updated;
        state.distQ = null;
        notify("Analysis updated.");
      })
      .catch(function (err) {
        notify((err && err.message) || "Could not re-run the analysis.");
      })
      .then(done);
  }

  function deleteExam() {
    var exam = currentExam();
    if (!exam) return;
    if (
      !window.confirm(
        'Delete "' + (exam.title || exam.id) + '"? This cannot be undone.',
      )
    )
      return;

    var btn = $("deleteExam");
    if (btn) btn.disabled = true;

    var finishDelete = function () {
      state.exams = state.exams.filter(function (e) {
        return String(e.id) !== String(exam.id);
      });
      state.examId = state.exams.length ? state.exams[0].id : null;
      state.distQ = null;
      if (btn) btn.disabled = false;
      notify("Exam deleted.");
      renderAll();
    };

    if (state.demo) {
      finishDelete();
      return;
    }

    request(CONFIG.base + "/" + encodeURIComponent(exam.id), {
      method: "DELETE",
    })
      .then(finishDelete)
      .catch(function (err) {
        if (btn) btn.disabled = false;
        notify((err && err.message) || "Could not delete the exam.");
      });
  }

  function ensureDeleteButton() {
    if ($("deleteExam")) return $("deleteExam");
    var re = $("reanalyze");
    if (!re || !re.parentNode) return null;
    var btn = document.createElement("button");
    btn.id = "deleteExam";
    btn.type = "button";
    btn.className =
      "inline-flex items-center gap-1 px-4 py-2 rounded-lg bg-errc text-err text-sm font-semibold hover:opacity-80";
    btn.innerHTML =
      '<span class="material-symbols-outlined">delete</span><span>Delete Exam</span>';
    re.parentNode.appendChild(btn);
    return btn;
  }

  function init() {
    var sel = $("examSelect");
    if (sel)
      sel.addEventListener("change", function () {
        state.examId = sel.value;
        state.distQ = null;
        renderAll();
      });

    var f = $("qFilter");
    if (f)
      f.addEventListener("input", function () {
        var e = currentExam();
        if (e) renderTable(e);
      });
    var s = $("qStatus");
    if (s)
      s.addEventListener("change", function () {
        var e = currentExam();
        if (e) renderTable(e);
      });

    var body = $("qRows");
    if (body)
      body.addEventListener("click", function (e) {
        var btn = e.target.closest("[data-q]");
        if (!btn) return;
        var exam = currentExam();
        state.distQ = btn.getAttribute("data-q");
        renderTable(exam);
        renderDistractors(exam);
        var panel = $("distractors");
        if (panel && panel.scrollIntoView)
          panel.scrollIntoView({ behavior: "smooth", block: "center" });
      });

    var exp = $("export");
    if (exp)
      exp.addEventListener("click", function () {
        window.print();
      });
    var re = $("reanalyze");
    if (re) re.addEventListener("click", reanalyze);

    var delBtn = ensureDeleteButton();
    if (delBtn) delBtn.addEventListener("click", deleteExam);

    load()
      .then(function () {
        if (state.exams.length) {
          state.examId =
            state.examId &&
            state.exams.some(function (e) {
              return e.id === state.examId;
            })
              ? state.examId
              : state.exams[0].id;
        }
        renderAll();
      })
      .catch(function (err) {
        window.api.showLoadError(err);
      });
  }

  document.addEventListener("DOMContentLoaded", init);
  if (window.qa && typeof window.qa.onResize === "function") {
    window.qa.onResize(function () {
      var e = currentExam();
      if (e) renderScatter(e);
    });
  }
})();
