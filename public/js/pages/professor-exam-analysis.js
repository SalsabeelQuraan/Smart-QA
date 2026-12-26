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

  var LANG_KEY = "qa-lang";
  var LOCALE_PATHS = {
    en: "/i18n/en.json",
    ar: "/i18n/ar.json",
  };

  var CONFIG = {
    base: "/api/professor/exams",
    passMark: 60,
    ideal: { pMin: 0.3, pMax: 0.8, dMin: 0.3 },
    distractorMinPct: 5,
    reanalyzeTimeout: 90000,
  };

  var BLOOM = [
    "Remember",
    "Understand",
    "Apply",
    "Analyze",
    "Evaluate",
    "Create",
  ];

  var locales = {
    en: { difficulty: {}, quality: {}, messages: {}, labels: {} },
    ar: { difficulty: {}, quality: {}, messages: {}, labels: {} },
  };
  var localesPromise = null;

  var state = { exams: [], examId: null, distQ: null, demo: false };

  function $(id) {
    return document.getElementById(id);
  }

  var esc = window.qa.esc;
  var notify = window.qa.notify;
  var kpi = window.qa.kpi;

  function num(v, fallback) {
    var n = Number(v);
    return isNaN(n) ? (fallback != null ? fallback : 0) : n;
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
            var d = (data && data.examAnalysis) || {};
            locales[code] = {
              difficulty: d.difficulty || {},
              quality: d.quality || {},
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

  function msg(key, args) {
    var raw = lookupSection("messages", key);
    var str = raw != null ? String(raw) : key;
    if (!args || !args.length) return str;
    return str.replace(/\{(\d+)\}/g, function (_, idx) {
      var val = args[Number(idx)];
      return val != null ? String(val) : "";
    });
  }

  function lbl(key, args) {
    var raw = lookupSection("labels", key);
    var str = raw != null ? String(raw) : key;
    if (!args || !args.length) return str;
    return str.replace(/\{(\d+)\}/g, function (_, idx) {
      var val = args[Number(idx)];
      return val != null ? String(val) : "";
    });
  }

  function mean(a) {
    return Array.isArray(a) && a.length
      ? a.reduce(function (s, v) {
          return s + num(v, 0);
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
    sec = Math.round(num(sec, 0));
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
    for (var i = 0; i < 48; i++) {
      scores.push(
        window.qa.round(window.qa.clamp(mu + gauss() * 14, 8, 100), 1),
      );
    }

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
        if (idx === correctIdx) {
          return { label: l, pct: window.qa.round(p * 100, 0), correct: true };
        }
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
    return Promise.all([loadLocales(), window.api.request(CONFIG.base)])
      .then(function (results) {
        var data = results[1] || {};
        state.exams = data.exams || [];
        state.demo = false;
        if (!state.examId && state.exams.length) {
          state.examId = state.exams[0].id;
        }
      })
      .catch(function (err) {
        if (err && err.message === "unauthorized") throw err;
        if (!(window.api && window.api.demoEnabled())) throw err;
        state.exams = sampleData().exams;
        state.demo = true;
        if (!state.examId && state.exams.length) {
          state.examId = state.exams[0].id;
        }
        notify(msg("demoMode"));
      });
  }

  function currentExam() {
    return (
      state.exams.filter(function (e) {
        return String(e.id) === String(state.examId);
      })[0] || null
    );
  }

  function quality(q) {
    var p = num(q.difficulty, 0);
    var d = num(q.discrimination, 0);
    if (d < 0.15 || p < 0.15 || p > 0.95) return "bad";
    if (
      p < CONFIG.ideal.pMin ||
      p > CONFIG.ideal.pMax ||
      d < CONFIG.ideal.dMin
    ) {
      return "warn";
    }
    return "ok";
  }

  function difficultyKey(p) {
    if (p < 0.3) return "hard";
    if (p > 0.8) return "easy";
    return "moderate";
  }

  function difficultyLabel(p) {
    var key = difficultyKey(p);
    var v = lookupSection("difficulty", key);
    return v != null ? String(v) : key;
  }

  function bins(exam) {
    if (exam.distribution && exam.distribution.length === 10) {
      return exam.distribution.map(function (v) {
        return num(v, 0);
      });
    }
    var out = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    (exam.scores || []).forEach(function (s) {
      out[window.qa.clamp(Math.floor(num(s, 0) / 10), 0, 9)]++;
    });
    return out;
  }

  function summary(exam) {
    var scores = exam.scores || [];
    var st = exam.stats || {};
    var m = st.mean != null ? num(st.mean, 0) : mean(scores);
    return {
      mean: window.qa.round(m, 1),
      median: window.qa.round(
        st.median != null ? num(st.median, 0) : median(scores),
        1,
      ),
      sd: window.qa.round(st.sd != null ? num(st.sd, 0) : stdev(scores), 1),
      pass: window.qa.round(
        st.passRate != null
          ? num(st.passRate, 0)
          : scores.length
            ? (scores.filter(function (s) {
                return num(s, 0) >= CONFIG.passMark;
              }).length /
                scores.length) *
              100
            : 0,
        0,
      ),
      reliability: exam.reliability != null ? num(exam.reliability, 0) : null,
    };
  }

  function bloomCounts(exam) {
    var c = {};
    BLOOM.forEach(function (b) {
      c[b] = 0;
    });
    (exam.questions || []).forEach(function (q) {
      if (c[q.bloom] != null) c[q.bloom]++;
    });
    return c;
  }

  function cloMap(exam) {
    var m = {};
    (exam.questions || []).forEach(function (q) {
      if (!q.clo || q.clo === "—") return;
      if (!m[q.clo]) m[q.clo] = { count: 0, p: [] };
      m[q.clo].count++;
      m[q.clo].p.push(num(q.difficulty, 0));
    });
    return m;
  }

  function nonFunctional(q) {
    return (q.distractors || []).filter(function (d) {
      return !d.correct && num(d.pct, 0) < CONFIG.distractorMinPct;
    });
  }

  function buildFlags(exam) {
    var flags = [];
    var sm = summary(exam);
    var qs = exam.questions || [];

    qs.forEach(function (q) {
      var ql = quality(q);
      var d = num(q.discrimination, 0);
      var p = num(q.difficulty, 0);
      if (d < 0.15) {
        flags.push({
          sev: d < 0 ? "high" : "medium",
          title: q.id + ": poor discrimination (" + window.qa.round(d, 2) + ")",
          text: d < 0 ? msg("poorDiscNeg") : msg("poorDiscPos"),
        });
      } else if (
        ql === "warn" &&
        (p < CONFIG.ideal.pMin || p > CONFIG.ideal.pMax)
      ) {
        flags.push({
          sev: "medium",
          title:
            q.id +
            ": " +
            difficultyLabel(p).toLowerCase() +
            " item (" +
            window.qa.round(p, 2) +
            ")",
          text: msg("targetDiffRange", [
            CONFIG.ideal.pMin.toFixed(2),
            CONFIG.ideal.pMax.toFixed(2),
          ]),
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
          text: q.slideMatch
            ? msg("notInSlides", [q.slideMatch])
            : "No matching slide reference was found.",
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
          text: msg("nonFuncDistractor", [
            nf
              .map(function (distItem) {
                return distItem.label;
              })
              .join(", "),
            CONFIG.distractorMinPct,
          ]),
        });
      }
    });

    var cm = cloMap(exam);
    Object.keys(cm)
      .sort()
      .forEach(function (k) {
        if (cm[k].count < 2) {
          flags.push({
            sev: "medium",
            title: k + " assessed by one question",
            text: msg("singleCloMsg"),
          });
        }
      });

    var bc = bloomCounts(exam);
    var total = qs.length || 1;
    var lower = (bc.Remember + bc.Understand) / total;
    if (lower > 0.6) {
      flags.push({
        sev: "medium",
        title: msg("recallHeavyTitle"),
        text: msg("recallHeavyText", [Math.round(lower * 100)]),
      });
    }

    if (sm.reliability != null && sm.reliability < 0.7) {
      flags.push({
        sev: "high",
        title: msg("lowReliabilityTitle", [window.qa.round(sm.reliability, 2)]),
        text: msg("lowReliabilityText"),
      });
    }
    var tc = exam.timeCheck;
    if (tc && tc.status === "short") {
      flags.push({
        sev: "high",
        title: msg("timeShortTitle"),
        text: msg("timeCheckText", [tc.neededMin, tc.durationMin]),
      });
    } else if (tc && tc.status === "long") {
      flags.push({
        sev: "medium",
        title: msg("timeLongTitle"),
        text: msg("timeCheckText", [tc.neededMin, tc.durationMin]),
      });
    }
    if (sm.mean > 85 || sm.mean < CONFIG.passMark) {
      flags.push({
        sev: "medium",
        title: msg("unusualAvgTitle", [sm.mean]),
        text: msg("unusualAvgText", [
          sm.mean > 85 ? msg("tooEasy") : msg("tooHard"),
        ]),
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
          (String(e.id) === String(state.examId) ? " selected" : "") +
          ">" +
          esc(e.title) +
          "</option>"
        );
      })
      .join("");
  }

  function renderHeader(exam) {
    var qs = exam.questions || [];
    var badge = $("examBadge");
    if (badge) {
      badge.textContent =
        (exam.kind || lbl("exam")) +
        " · " +
        qs.length +
        " " +
        lbl("questionsSuffix");
    }
    var meta = $("meta");
    if (meta) {
      meta.textContent = [exam.course, exam.date, exam.students + " students"]
        .filter(Boolean)
        .join(" · ");
    }
  }

  function renderKpis(exam) {
    var el = $("kpis");
    if (!el) return;
    var sm = summary(exam);
    var qs = exam.questions || [];
    var good = qs.filter(function (q) {
      return quality(q) === "ok";
    }).length;
    var goodPct = qs.length ? Math.round((good / qs.length) * 100) : 0;
    var avgP = window.qa.round(
      mean(
        qs.map(function (q) {
          return num(q.difficulty, 0);
        }),
      ),
      2,
    );
    var avgD = window.qa.round(
      mean(
        qs.map(function (q) {
          return num(q.discrimination, 0);
        }),
      ),
      2,
    );

    el.innerHTML =
      kpi(
        "percent",
        lbl("classAverage"),
        sm.mean + "%",
        lbl("passRate") + " " + sm.pass + "%",
        sm.mean < CONFIG.passMark ? "bad" : "",
      ) +
      kpi(
        "verified",
        lbl("goodItems"),
        goodPct + "%",
        good + " " + lbl("ofQuestions", [qs.length]),
        goodPct < 50 ? "bad" : goodPct < 70 ? "warn" : "",
      ) +
      kpi(
        "speed",
        lbl("avgDifficulty"),
        avgP,
        difficultyLabel(avgP) +
          " (" +
          lbl("idealRange", [
            CONFIG.ideal.pMin.toFixed(2),
            CONFIG.ideal.pMax.toFixed(2),
          ]) +
          ")",
        avgP < CONFIG.ideal.pMin || avgP > CONFIG.ideal.pMax ? "warn" : "",
      ) +
      kpi(
        "call_split",
        lbl("avgDiscrimination"),
        avgD,
        sm.reliability != null
          ? lbl("reliability", [window.qa.round(sm.reliability, 2)])
          : lbl("idealMin", [CONFIG.ideal.dMin.toFixed(2)]),
        avgD < 0.2 ? "bad" : avgD < CONFIG.ideal.dMin ? "warn" : "",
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
        '<span class="flex items-center gap-1"><i class="w-2.5 h-2.5 rounded-sm bg-err"></i>' +
        esc(lbl("belowPass")) +
        "</span>" +
        '<span class="flex items-center gap-1"><i class="w-2.5 h-2.5 rounded-sm bg-sec"></i>' +
        esc(lbl("pass")) +
        "</span>" +
        '<span class="flex items-center gap-1"><i class="w-2.5 h-2.5 rounded-sm bg-emerald-500"></i>80+</span>';
    }

    var stats = $("distStats");
    if (stats) {
      var sm = summary(exam);
      stats.innerHTML = [
        [lbl("mean"), sm.mean + "%"],
        [lbl("median"), sm.median + "%"],
        [lbl("stdDev"), sm.sd],
        [lbl("passRate"), sm.pass + "%"],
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

  function renderScatter(exam) {
    var svg = $("scatter");
    if (!svg) return;
    var S = window.qa.size(svg, 800, 260);
    var W = Math.max(80, num(S.W, 800));
    var H = Math.max(80, num(S.H, 260));
    var padL = 20;
    var padR = 20;
    var padT = 24;
    var padB = 24;
    var dMin = -0.1;
    var dMax = 0.7;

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

    var ix = x(CONFIG.ideal.pMin);
    var iw = x(CONFIG.ideal.pMax) - ix;
    var iy = y(dMax);
    var ih = y(CONFIG.ideal.dMin) - iy;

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

    (exam.questions || []).forEach(function (q) {
      var p = num(q.difficulty, 0);
      var d = num(q.discrimination, 0);
      var ql = quality(q);
      var cls =
        ql === "ok"
          ? "text-emerald-500"
          : ql === "warn"
            ? "text-amber-400"
            : "text-err";
      var qLabel =
        lookupSection("quality", ql) ||
        (ql === "ok" ? "Good" : ql === "warn" ? "Review" : "Problematic");
      var cx = x(p);
      var cy = y(d);
      html +=
        '<g class="' +
        cls +
        '"><circle cx="' +
        cx.toFixed(1) +
        '" cy="' +
        cy.toFixed(1) +
        '" r="7" fill="currentColor" opacity="0.9"><title>' +
        esc(
          qLabel +
            " · " +
            q.id +
            " — difficulty " +
            window.qa.round(p, 2) +
            ", discrimination " +
            window.qa.round(d, 2),
        ) +
        "</title></circle></g>";
    });
    svg.innerHTML = html;
  }

  function qualityBadge(ql) {
    var styleMap = {
      ok: "bg-emerald-100 text-emerald-900",
      warn: "bg-amber-100 text-amber-900",
      bad: "bg-errc text-err",
    };
    var text = lookupSection("quality", ql);
    return (
      '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold ' +
      styleMap[ql] +
      '">' +
      esc(text != null ? String(text) : ql) +
      "</span>"
    );
  }

  function filteredQuestions(exam) {
    var q = ($("qFilter") ? $("qFilter").value : "").trim().toLowerCase();
    var st = $("qStatus") ? $("qStatus").value : "";
    return (exam.questions || []).filter(function (x) {
      if (st && quality(x) !== st) return false;
      if (
        q &&
        (x.id + " " + x.text + " " + x.clo + " " + x.bloom)
          .toLowerCase()
          .indexOf(q) < 0
      ) {
        return false;
      }
      return true;
    });
  }

  function renderTable(exam) {
    var body = $("qRows");
    if (!body) return;
    var allQs = exam.questions || [];
    var list = filteredQuestions(exam);
    var viewDistLbl = esc(lbl("viewDistractors"));

    if (!list.length) {
      body.innerHTML =
        '<tr><td colspan="8" class="p-6 text-center text-onv">' +
        esc(msg("noQuestionsMatch")) +
        "</td></tr>";
    } else {
      body.innerHTML = list
        .map(function (q) {
          var ql = quality(q);
          var sel = state.distQ === q.id ? " bg-low" : "";
          var d = num(q.discrimination, 0);
          var p = num(q.difficulty, 0);
          var dClass =
            d < 0.15 ? "text-err" : d < 0.3 ? "text-amber-600" : "text-pri";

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
            (q.typeSource === "guessed" ? " " + esc(lbl("guessed")) : "") +
            "</div>" +
            "</td>" +
            '<td class="p-3">' +
            window.qa.round(p, 2) +
            ' <span class="text-[11px] text-onv">' +
            esc(difficultyLabel(p)) +
            "</span></td>" +
            '<td class="p-3 font-semibold ' +
            dClass +
            '">' +
            window.qa.round(d, 2) +
            "</td>" +
            '<td class="p-3 whitespace-nowrap">' +
            formatTimeCell +
            "</td>" +
            '<td class="p-3">' +
            qualityBadge(ql) +
            "</td>" +
            '<td class="p-3 text-end"><button type="button" data-q="' +
            esc(q.id) +
            '" class="p-1.5 rounded-lg hover:bg-high" title="' +
            viewDistLbl +
            '" aria-label="' +
            viewDistLbl +
            '"><span class="material-symbols-outlined" aria-hidden="true">fact_check</span></button></td></tr>'
          );
        })
        .join("");
    }
    var foot = $("tfoot");
    if (foot) {
      foot.textContent = lbl("showingQuestions", [list.length, allQs.length]);
    }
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
        '<p class="text-sm text-onv">' + esc(msg("noBloomData")) + "</p>";
      return;
    }
    var total = (exam.questions || []).length || 1;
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
    var total = (exam.questions || []).length || 1;
    var keys = Object.keys(m).sort();
    if (!keys.length) {
      el.innerHTML =
        '<p class="text-sm text-onv">' + esc(msg("noCloData")) + "</p>";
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
          " " +
          esc(lbl("qUnit")) +
          " · " +
          esc(lbl("avgCorrect", [perf])) +
          "</span></div>" +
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

    var qs = exam.questions || [];
    var q = qs.filter(function (x) {
      return x.id === state.distQ;
    })[0];
    if (!q) {
      q =
        qs.filter(function (x) {
          return nonFunctional(x).length;
        })[0] ||
        qs.filter(function (x) {
          return x.distractors && x.distractors.length;
        })[0];
      state.distQ = q ? q.id : null;
    }

    var card = el.closest(".bg-card");
    if (!q || !q.distractors || !q.distractors.length) {
      if (card) card.classList.add("hidden");
      el.innerHTML = "";
      return;
    }
    if (card) card.classList.remove("hidden");

    if (label) label.textContent = q.id + " — " + q.text;

    el.innerHTML = q.distractors
      .map(function (d) {
        var weak = !d.correct && num(d.pct, 0) < CONFIG.distractorMinPct;
        var bar = d.correct ? "bg-emerald-500" : weak ? "bg-err" : "bg-sec";
        return (
          '<div><div class="flex justify-between text-xs font-semibold mb-1"><span class="text-pri">' +
          esc(d.label) +
          (d.correct
            ? ' <span class="text-emerald-600">' +
              esc(lbl("correctTag")) +
              "</span>"
            : "") +
          (weak
            ? ' <span class="text-err">' + esc(lbl("unusedTag")) + "</span>"
            : "") +
          '</span><span class="text-onv">' +
          esc(d.pct) +
          "%</span></div>" +
          '<div class="h-2 rounded-full bg-high overflow-hidden"><div class="h-full rounded-full ' +
          bar +
          '" style="width:' +
          window.qa.clamp(num(d.pct, 0), 0, 100) +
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
        '<p class="text-sm text-onv">' + esc(msg("noFlags")) + "</p>";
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
          '<span class="material-symbols-outlined" aria-hidden="true">' +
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
    var qs = exam.questions || [];
    var bad = qs.filter(function (q) {
      return quality(q) === "bad";
    });
    var warn = qs.filter(function (q) {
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
      '<div class="flex justify-between text-[11px]"><span class="px-2 py-0.5 rounded-full bg-white/15 font-semibold">' +
      esc(lbl("recommendation")) +
      "</span>" +
      '<span class="material-symbols-outlined" aria-hidden="true">auto_awesome</span></div>' +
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
    var delBtn = $("deleteExam");
    if (delBtn) delBtn.textContent = lbl("delete");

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
      if (body) {
        body.innerHTML =
          '<tr><td colspan="8" class="p-6 text-center text-onv">' +
          esc(msg("noExamsFound")) +
          "</td></tr>";
      }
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
        notify(msg("demoReanalyzed"));
        done();
      }, 500);
      return;
    }
    window.api
      .request(CONFIG.base + "/" + encodeURIComponent(exam.id) + "/analyze", {
        method: "POST",
        timeout: CONFIG.reanalyzeTimeout,
      })
      .then(function (res) {
        var updated = (res && res.exam) || res;
        var i = state.exams.indexOf(exam);
        if (i >= 0 && updated && updated.questions) state.exams[i] = updated;
        state.distQ = null;
        notify(msg("analysisUpdated"));
      })
      .catch(function (err) {
        notify((err && err.message) || msg("reanalyzeFailed"));
      })
      .then(done);
  }

  function deleteExam() {
    var exam = currentExam();
    if (!exam) return;
    if (!window.confirm(msg("confirmDelete", [exam.title || exam.id]))) {
      return;
    }

    var btn = $("deleteExam");
    if (btn) btn.disabled = true;

    var finishDelete = function () {
      state.exams = state.exams.filter(function (e) {
        return String(e.id) !== String(exam.id);
      });
      state.examId = state.exams.length ? state.exams[0].id : null;
      state.distQ = null;
      if (btn) btn.disabled = false;
      notify(msg("examDeleted"));
      renderAll();
    };

    if (state.demo) {
      finishDelete();
      return;
    }

    window.api
      .request(CONFIG.base + "/" + encodeURIComponent(exam.id), {
        method: "DELETE",
      })
      .then(finishDelete)
      .catch(function (err) {
        if (btn) btn.disabled = false;
        notify((err && err.message) || msg("deleteFailed"));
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
      "px-3 py-2 rounded-lg bg-errc text-err text-sm font-semibold hover:opacity-90 disabled:opacity-50";
    btn.textContent = lbl("delete");
    re.parentNode.insertBefore(btn, re.nextSibling);
    return btn;
  }

  function fallbackCsvCell(cell) {
    var s = String(cell == null ? "" : cell);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function exportCsv() {
    var exam = currentExam();
    if (!exam) return;
    var qs = exam.questions || [];
    var rows = [
      [
        "id",
        "text",
        "clo",
        "bloom",
        "difficulty",
        "discrimination",
        "avgTime",
        "quality",
      ],
    ];
    qs.forEach(function (q) {
      rows.push([
        q.id,
        q.text,
        q.clo || "",
        q.bloom || "",
        window.qa.round(num(q.difficulty, 0), 2),
        window.qa.round(num(q.discrimination, 0), 2),
        q.avgTime != null ? q.avgTime : "",
        quality(q),
      ]);
    });
    var csvCell =
      window.api && typeof window.api.csvCell === "function"
        ? window.api.csvCell
        : fallbackCsvCell;
    var csv =
      "\uFEFF" +
      rows
        .map(function (r) {
          return r
            .map(function (cell) {
              return csvCell(cell);
            })
            .join(",");
        })
        .join("\n");

    var blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = (exam.id || "exam") + "-analysis.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1000);
  }

  function initEvents() {
    var sel = $("examSelect");
    if (sel) {
      sel.addEventListener("change", function () {
        state.examId = sel.value || null;
        state.distQ = null;
        renderAll();
      });
    }

    var re = $("reanalyze");
    if (re) re.addEventListener("click", reanalyze);

    var delBtn = ensureDeleteButton();
    if (delBtn) delBtn.addEventListener("click", deleteExam);

    var exp = $("export");
    if (exp) exp.addEventListener("click", exportCsv);

    window.addEventListener("qa:prefs", function () {
      loadLocales().then(renderAll);
    });

    ["qFilter", "qStatus"].forEach(function (id) {
      var el = $(id);
      if (el) {
        el.addEventListener(id === "qFilter" ? "input" : "change", function () {
          var cur = currentExam();
          if (cur) renderTable(cur);
        });
      }
    });

    document.addEventListener("click", function (e) {
      var qBtn = e.target.closest("#qRows [data-q]");
      if (!qBtn) return;
      state.distQ = qBtn.getAttribute("data-q");
      var exam = currentExam();
      if (exam) {
        renderTable(exam);
        renderDistractors(exam);
        var distEl = $("distractors");
        if (distEl && window.innerWidth < 1024) {
          distEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      }
    });
  }

  document.addEventListener("DOMContentLoaded", function () {
    initEvents();
    load()
      .then(renderAll)
      .catch(function (err) {
        window.api.showLoadError(err);
      });
  });
})();
