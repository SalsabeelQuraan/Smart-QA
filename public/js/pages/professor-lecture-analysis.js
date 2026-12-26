/* Smart QA - public/js/pages/professor-lecture-analysis.js
    Lecture content analysis: syllabus topic coverage, weekly content load, section-level
    table, content-type mix (donut), Bloom balance, CLO alignment audit, content issues.

    Matches professor/lecture-analysis.html (IDs: lecBadge, meta, lecSelect, export, reanalyze,
    kpis, topicBars, coverageWarn, chart, chartStats, secFilter, secStatus, secRows, tfoot,
    reco, donut, slideCount, legend, bloomBars, clos, issueCount, issues).

        GET  /api/professor/lectures                -> { lectures: [LectureSet, ...] }
        POST /api/professor/lectures/:id/analyze    -> { lecture: LectureSet }
    LectureSet = {
        id, title, course, date, slides,
        topics:   [{ name, week, coverage (0-100), slides, status?: 'covered'|'partial'|'missing' }],
        sections: [{ id, title, week, clos: ['CLO1'], slides, density (words/slide), readability (0-100) }],
        weeklyLoad: [16 numbers 0-100], weeklyTime?: [16 numbers 0-100],
        mix: [{ type, count }], bloom: { Remember: n, ... },
        clos: [{ code, text, slides, assessed (bool) }]
    }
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
    base: "/api/professor/lectures",
    weeks: 16,
    overloadThreshold: 75,
    density: { warn: 80, bad: 120 },
    readability: { warn: 60, bad: 45 },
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
  var MIX_COLORS = [
    "sec",
    "emerald-500",
    "amber-400",
    "violet-500",
    "err",
    "slate-400",
  ];

  var locales = {
    en: { quality: {}, cloStatus: {}, messages: {}, labels: {} },
    ar: { quality: {}, cloStatus: {}, messages: {}, labels: {} },
  };
  var localesPromise = null;

  var state = { sets: [], id: null, demo: false };

  function $(id) {
    return document.getElementById(id);
  }

  var esc = window.qa.esc;
  var notify = window.qa.notify;
  var kpi = window.qa.kpi;
  var sum = window.qa.sum;

  function num(v, fallback) {
    var n = Number(v);
    return isNaN(n) ? (fallback != null ? fallback : 0) : n;
  }

  function maxOf(arr, fallback) {
    var best = fallback != null ? fallback : 0;
    for (var i = 0; i < arr.length; i++) {
      var v = num(arr[i], 0);
      if (v > best) best = v;
    }
    return best;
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
            var d = (data && data.lectureAnalysis) || {};
            locales[code] = {
              quality: d.quality || {},
              cloStatus: d.cloStatus || {},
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

  function mean(a) {
    return Array.isArray(a) && a.length ? sum(a) / a.length : 0;
  }

  function sampleSet(id, title, shift) {
    var load = [
      28, 34, 40, 46, 52, 58, 66, 82, 60, 48, 54, 72, 80, 86, 62, 40,
    ].map(function (v) {
      return window.qa.clamp(v + shift, 5, 100);
    });
    var time = [50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50];
    return {
      id: id,
      title: title,
      course: "CS301",
      date: "2026-10-20",
      slides: 186,
      topics: [
        { name: "Relational model & keys", week: 2, coverage: 96, slides: 18 },
        { name: "SQL queries & joins", week: 4, coverage: 90, slides: 32 },
        { name: "Normalization", week: 6, coverage: 82, slides: 28 },
        {
          name: "Indexing & query optimization",
          week: 9,
          coverage: 58,
          slides: 14,
        },
        {
          name: "Transactions & concurrency",
          week: 11,
          coverage: 64,
          slides: 22,
        },
        { name: "NoSQL databases", week: 13, coverage: 20, slides: 4 },
        { name: "Database security", week: 15, coverage: 0, slides: 0 },
      ],
      sections: [
        {
          id: "s1",
          title: "Introduction to Databases",
          week: 1,
          clos: ["CLO1"],
          slides: 16,
          density: 52,
          readability: 72,
        },
        {
          id: "s2",
          title: "Relational Model",
          week: 2,
          clos: ["CLO1", "CLO2"],
          slides: 18,
          density: 64,
          readability: 66,
        },
        {
          id: "s3",
          title: "SQL Fundamentals",
          week: 4,
          clos: ["CLO3"],
          slides: 32,
          density: 78,
          readability: 61,
        },
        {
          id: "s4",
          title: "Normalization",
          week: 6,
          clos: ["CLO2"],
          slides: 28,
          density: 118,
          readability: 52,
        },
        {
          id: "s5",
          title: "Indexing",
          week: 9,
          clos: [],
          slides: 14,
          density: 96,
          readability: 48,
        },
        {
          id: "s6",
          title: "Transactions",
          week: 11,
          clos: ["CLO5"],
          slides: 22,
          density: 132,
          readability: 41,
        },
        {
          id: "s7",
          title: "NoSQL Overview",
          week: 13,
          clos: ["CLO4"],
          slides: 4,
          density: 70,
          readability: 68,
        },
      ],
      weeklyLoad: load,
      weeklyTime: time,
      mix: [
        { type: "Text", count: 92 },
        { type: "Diagrams", count: 34 },
        { type: "Code", count: 28 },
        { type: "Examples", count: 20 },
        { type: "Quizzes", count: 8 },
        { type: "Images", count: 4 },
      ],
      bloom: {
        Remember: 46,
        Understand: 62,
        Apply: 44,
        Analyze: 22,
        Evaluate: 8,
        Create: 4,
      },
      clos: [
        {
          code: "CLO1",
          text: "Explain core database concepts",
          slides: 34,
          assessed: true,
        },
        {
          code: "CLO2",
          text: "Apply normalization techniques",
          slides: 46,
          assessed: true,
        },
        {
          code: "CLO3",
          text: "Write complex SQL queries",
          slides: 32,
          assessed: true,
        },
        {
          code: "CLO4",
          text: "Compare relational and NoSQL models",
          slides: 4,
          assessed: false,
        },
        {
          code: "CLO5",
          text: "Analyze transaction behaviour",
          slides: 22,
          assessed: true,
        },
        {
          code: "CLO6",
          text: "Design a database for a real scenario",
          slides: 0,
          assessed: false,
        },
      ],
    };
  }

  function sampleData() {
    return {
      lectures: [
        sampleSet("l1", "CS301 — Full Lecture Set", 0),
        sampleSet("l2", "CS301 — Weeks 1–8 Only", -8),
      ],
    };
  }

  function load() {
    return Promise.all([loadLocales(), window.api.request(CONFIG.base)])
      .then(function (results) {
        var d = results[1] || {};
        state.sets = d.lectures || [];
        state.demo = false;
        if (!state.id && state.sets.length) {
          state.id = state.sets[0].id;
        }
      })
      .catch(function (err) {
        if (err && err.message === "unauthorized") throw err;
        if (!(window.api && window.api.demoEnabled())) throw err;
        state.sets = sampleData().lectures;
        state.demo = true;
        if (!state.id && state.sets.length) {
          state.id = state.sets[0].id;
        }
        notify(msg("demoMode"));
      });
  }

  function current() {
    return (
      state.sets.filter(function (s) {
        return String(s.id) === String(state.id);
      })[0] || null
    );
  }

  function topicStatus(t) {
    if (t.status) return t.status;
    var cov = num(t.coverage, 0);
    if (cov >= 80) return "covered";
    if (cov >= 40) return "partial";
    return "missing";
  }

  function sectionIssues(s, hasClos) {
    var out = [];
    var density = num(s.density, 0);
    var readability = num(s.readability, 100);
    if (hasClos && (!s.clos || !s.clos.length)) {
      out.push({
        sev: "high",
        text: msg("noCloLinked"),
      });
    }
    if (density >= CONFIG.density.bad) {
      out.push({
        sev: "high",
        text: msg("tooDense", [density]),
      });
    } else if (density >= CONFIG.density.warn) {
      out.push({
        sev: "medium",
        text: msg("denseSlides", [density, CONFIG.density.warn]),
      });
    }
    if (readability < CONFIG.readability.bad) {
      out.push({
        sev: "high",
        text: msg("hardToRead", [readability]),
      });
    } else if (readability < CONFIG.readability.warn) {
      out.push({
        sev: "medium",
        text: msg("borderlineReadability", [readability]),
      });
    }
    return out;
  }

  function sectionQuality(s, hasClos) {
    var issues = sectionIssues(s, hasClos);
    if (
      issues.some(function (i) {
        return i.sev === "high";
      })
    ) {
      return "bad";
    }
    if (issues.length) return "warn";
    return "ok";
  }

  function buildIssues(set) {
    var list = [];
    var hasClos = (set.clos || []).length > 0;
    (set.topics || []).forEach(function (t) {
      var st = topicStatus(t);
      if (st === "missing") {
        list.push({
          sev: "high",
          title: msg("topicMissingTitle", [t.name]),
          text: msg("topicMissingText", [t.week]),
        });
      } else if (st === "partial") {
        list.push({
          sev: "medium",
          title: msg("partialCoverageTitle", [t.name]),
          text: msg("partialCoverageText", [t.coverage]),
        });
      }
      if (t.taughtWeek && t.week && Math.abs(t.taughtWeek - t.week) >= 2) {
        list.push({
          sev: "medium",
          title: msg("timingGapTitle", [t.name]),
          text: msg("timingGapText", [t.week, t.taughtWeek]),
        });
      }
    });
    (set.extra || []).forEach(function (x) {
      list.push({
        sev: "medium",
        title: msg("notInSyllabusTitle", [x.title]),
        text: msg("notInSyllabusText", [x.share]),
      });
    });
    (set.clos || []).forEach(function (c) {
      if (!c.slides) {
        list.push({
          sev: "high",
          title: msg("cloNeverTaughtTitle", [c.code]),
          text: msg("cloNeverTaughtText"),
        });
      } else if (!c.assessed) {
        list.push({
          sev: "medium",
          title: msg("cloNotAssessedTitle", [c.code]),
          text: msg("cloNotAssessedText"),
        });
      }
    });
    (set.sections || []).forEach(function (s) {
      sectionIssues(s, hasClos).forEach(function (i) {
        list.push({ sev: i.sev, title: s.title, text: i.text });
      });
    });
    (set.docIssues || []).forEach(function (i) {
      list.push({
        sev: i.severity === "high" ? "high" : "medium",
        title: i.name,
        text: i.text,
      });
    });
    var load = set.weeklyLoad || [];
    var hot = [];
    load.forEach(function (v, i) {
      if (num(v, 0) >= CONFIG.overloadThreshold) hot.push(i + 1);
    });
    if (hot.length) {
      list.push({
        sev: "medium",
        title: msg(
          hot.length > 1 ? "overloadedWeeksTitle" : "overloadedWeekTitle",
          [hot.join(", ")],
        ),
        text: msg("overloadedWeekText"),
      });
    }

    var total =
      sum(
        (set.mix || []).map(function (m) {
          return num(m.count, 0);
        }),
      ) || 1;
    var text = (set.mix || []).filter(function (m) {
      return /text/i.test(m.type);
    })[0];
    if (text && num(text.count, 0) / total > 0.6) {
      list.push({
        sev: "medium",
        title: msg("textHeavyTitle"),
        text: msg("textHeavyText", [
          Math.round((num(text.count, 0) / total) * 100),
        ]),
      });
    }
    (set.recommendations || []).forEach(function (r) {
      list.push(r);
    });
    return list.sort(function (a, b) {
      return (a.sev === "high" ? 0 : 1) - (b.sev === "high" ? 0 : 1);
    });
  }

  function renderSelect() {
    var sel = $("lecSelect");
    if (!sel) return;
    sel.innerHTML = state.sets
      .map(function (s) {
        return (
          '<option value="' +
          esc(s.id) +
          '"' +
          (String(s.id) === String(state.id) ? " selected" : "") +
          ">" +
          esc(s.title) +
          "</option>"
        );
      })
      .join("");
  }

  function renderHeader(set) {
    var badge = $("lecBadge");
    if (badge) {
      badge.textContent =
        num(set.slides, 0) +
        " " +
        lbl("slidesSuffix") +
        " · " +
        (set.sections || []).length +
        " " +
        lbl("sectionsSuffix");
    }
    var meta = $("meta");
    if (meta) {
      var d = set.documents;
      meta.textContent = [
        set.course,
        set.date,
        d ? lbl("lectureFilesAnalyzed", [d.analyzed, d.total, d.avgScore]) : "",
      ]
        .filter(Boolean)
        .join(" · ");
    }
  }

  function renderKpis(set) {
    var el = $("kpis");
    if (!el) return;
    var topics = set.topics || [];
    var covered = topics.filter(function (t) {
      var s = topicStatus(t);
      return s === "covered" || s === "over";
    }).length;
    var cov = topics.length
      ? Math.round(
          mean(
            topics.map(function (t) {
              return num(t.coverage, 0);
            }),
          ),
        )
      : 0;
    var clos = set.clos || [];
    var hasClos = clos.length > 0;
    var secs = set.sections || [];
    var good = secs.filter(function (s) {
      return sectionQuality(s, hasClos) === "ok";
    }).length;
    var aligned = clos.filter(function (c) {
      return num(c.slides, 0) > 0 && c.assessed;
    }).length;
    var density = Math.round(
      mean(
        secs.map(function (s) {
          return num(s.density, 0);
        }),
      ),
    );

    el.innerHTML =
      kpi(
        "menu_book",
        lbl("topicCoverage"),
        topics.length ? cov + "%" : "—",
        topics.length
          ? lbl("topicsFullyCovered", [covered, topics.length])
          : lbl("setTopicsFirst"),
        topics.length && cov < 60
          ? "bad"
          : topics.length && cov < 80
            ? "warn"
            : "",
      ) +
      kpi(
        "checklist_rtl",
        lbl("cloAlignment"),
        aligned + "/" + clos.length,
        lbl("taughtAndAssessed"),
        clos.length && aligned < clos.length ? "warn" : "",
      ) +
      kpi(
        "article",
        lbl("avgDensity"),
        density,
        lbl("wordsPerSlideIdeal", [CONFIG.density.warn]),
        density >= CONFIG.density.bad
          ? "bad"
          : density >= CONFIG.density.warn
            ? "warn"
            : "",
      ) +
      kpi(
        "verified",
        lbl("goodSections"),
        good + "/" + secs.length,
        lbl("noIssuesDetected"),
        secs.length && good / secs.length < 0.5 ? "bad" : "",
      );
  }

  function renderTopics(set) {
    var el = $("topicBars");
    if (!el) return;
    var topics = set.topics || [];
    if (!topics.length) {
      el.innerHTML =
        '<p class="text-sm text-onv">' + esc(msg("noTopicsFound")) + "</p>";
    } else {
      var tone = {
        covered: "bg-emerald-500",
        partial: "bg-amber-400",
        missing: "bg-err",
        over: "bg-violet-500",
      };
      el.innerHTML = topics
        .map(function (t) {
          var st = topicStatus(t);
          var barCls = tone[st] || tone.missing;
          var cov = window.qa.clamp(num(t.coverage, 0), 0, 100);
          return (
            '<div><div class="flex justify-between gap-2 text-xs font-semibold mb-1"><span class="text-pri truncate">' +
            esc(t.name) +
            ' <span class="text-onv font-normal">· ' +
            esc(lbl("weekPrefix", [t.week])) +
            "</span></span>" +
            '<span class="text-onv whitespace-nowrap">' +
            esc(cov) +
            "% · " +
            esc(lbl("slidesUnit", [num(t.slides, 0)])) +
            "</span></div>" +
            '<div class="h-2.5 rounded-full bg-high overflow-hidden"><div class="h-full rounded-full ' +
            barCls +
            '" style="width:' +
            cov +
            '%"></div></div></div>'
          );
        })
        .join("");
    }

    var warn = $("coverageWarn");
    if (warn) {
      var missing = topics.filter(function (t) {
        return topicStatus(t) === "missing";
      });
      warn.innerHTML = missing.length
        ? '<div class="flex gap-2 p-3 rounded-lg bg-errc text-err text-sm"><span class="material-symbols-outlined" aria-hidden="true">warning</span><div><b>' +
          esc(
            msg(
              missing.length > 1
                ? "missingTopicsBannerTitlePlural"
                : "missingTopicsBannerTitle",
              [missing.length],
            ),
          ) +
          '</b><p class="text-xs">' +
          esc(
            missing
              .map(function (t) {
                return t.name;
              })
              .join(", "),
          ) +
          "</p></div></div>"
        : "";
    }
  }

  function renderChart(set) {
    var svg = $("chart");
    if (!svg) return;
    var load = (set.weeklyLoad || []).map(function (v) {
      return num(v, 0);
    });
    var time = (set.weeklyTime || []).map(function (v) {
      return num(v, 0);
    });
    var S = window.qa.size(svg, 800, 200);
    var W = Math.max(80, S.W);
    var H = Math.max(60, S.H);
    var pad = 14;
    var n = Math.max(2, CONFIG.weeks);
    var step = (W - pad * 2) / (n - 1);

    function pt(v, i) {
      return [
        pad + i * step,
        H - pad - (window.qa.clamp(v, 0, 100) / 100) * (H - pad * 2),
      ];
    }
    function line(arr) {
      return arr
        .map(function (v, i) {
          var p = pt(v, i);
          return p[0].toFixed(1) + "," + p[1].toFixed(1);
        })
        .join(" ");
    }

    var html = "";
    if (load.length) {
      html +=
        '<polygon points="' +
        pad +
        "," +
        (H - pad) +
        " " +
        line(load) +
        " " +
        (pad + (load.length - 1) * step) +
        "," +
        (H - pad) +
        '" fill="currentColor" class="text-sec" opacity="0.12"></polygon>';
    }
    if (time.length) {
      html +=
        '<polyline points="' +
        line(time) +
        '" fill="none" stroke="currentColor" class="text-onv" stroke-width="2" stroke-dasharray="6 5" opacity="0.7"></polyline>';
    }
    if (load.length) {
      html +=
        '<polyline points="' +
        line(load) +
        '" fill="none" stroke="currentColor" class="text-sec" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"></polyline>';
      html += load
        .map(function (v, i) {
          var p = pt(v, i);
          var cls = v >= CONFIG.overloadThreshold ? "text-err" : "text-sec";
          return (
            '<circle cx="' +
            p[0].toFixed(1) +
            '" cy="' +
            p[1].toFixed(1) +
            '" r="3.5" fill="currentColor" class="' +
            cls +
            '"><title>' +
            esc(lbl("weekPrefix", [i + 1])) +
            ": " +
            v +
            "</title></circle>"
          );
        })
        .join("");
    }
    svg.innerHTML = html;

    var stats = $("chartStats");
    if (stats) {
      var peak = load.length ? maxOf(load, 0) : 0;
      var peakWeek = load.length ? load.indexOf(peak) + 1 : 0;
      var over = load.filter(function (v) {
        return v >= CONFIG.overloadThreshold;
      }).length;
      stats.innerHTML = [
        [lbl("peakLoad"), peak + (peakWeek ? " (W" + peakWeek + ")" : "")],
        [lbl("averageLoad"), window.qa.round(mean(load), 0) + ""],
        [lbl("overloadedWeeks"), over + ""],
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

  function qualityBadge(q) {
    var styleMap = {
      ok: "bg-emerald-100 text-emerald-900",
      warn: "bg-amber-100 text-amber-900",
      bad: "bg-errc text-err",
    };
    var text = lookupSection("quality", q);
    return (
      '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold ' +
      styleMap[q] +
      '">' +
      esc(text != null ? String(text) : q) +
      "</span>"
    );
  }

  function filteredSections(set) {
    var q = ($("secFilter") ? $("secFilter").value : "").trim().toLowerCase();
    var st = $("secStatus") ? $("secStatus").value : "";
    var hasClos = (set.clos || []).length > 0;
    return (set.sections || []).filter(function (s) {
      if (st && sectionQuality(s, hasClos) !== st) return false;
      if (
        q &&
        (s.title + " " + (s.clos || []).join(" ")).toLowerCase().indexOf(q) < 0
      ) {
        return false;
      }
      return true;
    });
  }

  function renderSections(set) {
    var body = $("secRows");
    if (!body) return;
    var hasClos = (set.clos || []).length > 0;
    var list = filteredSections(set);
    var sugLbl = esc(lbl("showSuggestions"));
    if (!list.length) {
      body.innerHTML =
        '<tr><td colspan="8" class="p-6 text-center text-onv">' +
        esc(msg("noSectionsMatch")) +
        "</td></tr>";
    } else {
      body.innerHTML = list
        .map(function (s) {
          var density = num(s.density, 0);
          var readability = num(s.readability, 0);
          var dCls =
            density >= CONFIG.density.bad
              ? "text-err"
              : density >= CONFIG.density.warn
                ? "text-amber-600"
                : "text-pri";
          var rCls =
            readability < CONFIG.readability.bad
              ? "text-err"
              : readability < CONFIG.readability.warn
                ? "text-amber-600"
                : "text-pri";
          return (
            '<tr class="hover:bg-low">' +
            '<td class="p-3 font-semibold text-pri">' +
            esc(s.title) +
            "</td>" +
            '<td class="p-3">W' +
            esc(s.week) +
            "</td>" +
            '<td class="p-3">' +
            (s.clos && s.clos.length
              ? esc(s.clos.join(", "))
              : '<span class="text-err font-semibold">' +
                esc(lbl("none")) +
                "</span>") +
            "</td>" +
            '<td class="p-3">' +
            esc(num(s.slides, 0)) +
            "</td>" +
            '<td class="p-3 font-semibold ' +
            dCls +
            '">' +
            esc(density) +
            "</td>" +
            '<td class="p-3 font-semibold ' +
            rCls +
            '">' +
            esc(readability) +
            "</td>" +
            '<td class="p-3">' +
            qualityBadge(sectionQuality(s, hasClos)) +
            "</td>" +
            '<td class="p-3 text-end"><button type="button" data-sec="' +
            esc(s.id) +
            '" class="p-1.5 rounded-lg hover:bg-high" title="' +
            sugLbl +
            '" aria-label="' +
            sugLbl +
            '"><span class="material-symbols-outlined" aria-hidden="true">lightbulb</span></button></td></tr>'
          );
        })
        .join("");
    }
    var foot = $("tfoot");
    if (foot) {
      foot.textContent = lbl("showingSections", [
        list.length,
        (set.sections || []).length,
      ]);
    }
  }

  function renderDonut(set) {
    var mix = (set.mix || []).filter(function (m) {
      return num(m.count, 0) > 0;
    });
    var total = sum(
      mix.map(function (m) {
        return num(m.count, 0);
      }),
    );

    var sc = $("slideCount");
    if (sc) sc.textContent = num(set.slides, total);

    window.qa.donut(
      $("donut"),
      mix.map(function (m, i) {
        return {
          value: num(m.count, 0),
          color: MIX_COLORS[i % MIX_COLORS.length],
          title: m.type + ": " + num(m.count, 0),
        };
      }),
    );

    var legend = $("legend");
    if (!legend) return;
    legend.innerHTML = mix.length
      ? mix
          .map(function (m, i) {
            var cnt = num(m.count, 0);
            return (
              '<div class="flex items-center justify-between"><span class="flex items-center gap-2"><i class="w-2.5 h-2.5 rounded-sm bg-' +
              MIX_COLORS[i % MIX_COLORS.length] +
              '"></i>' +
              esc(m.type) +
              '</span><span class="font-semibold text-pri">' +
              esc(cnt) +
              ' <span class="text-onv font-normal">(' +
              Math.round((cnt / (total || 1)) * 100) +
              "%)</span></span></div>"
            );
          })
          .join("")
      : '<p class="text-sm text-onv">' + esc(msg("noContentData")) + "</p>";
  }

  function renderBloom(set) {
    var el = $("bloomBars");
    if (!el) return;
    var b = set.bloom || {};
    var total =
      sum(
        BLOOM.map(function (k) {
          return num(b[k], 0);
        }),
      ) || 1;
    el.innerHTML = BLOOM.map(function (k) {
      var n = num(b[k], 0);
      var pct = Math.round((n / total) * 100);
      return (
        '<div><div class="flex justify-between text-xs font-semibold mb-1"><span class="text-pri">' +
        k +
        '</span><span class="text-onv">' +
        pct +
        "%</span></div>" +
        '<div class="h-2 rounded-full bg-high overflow-hidden"><div class="h-full rounded-full bg-sec" style="width:' +
        pct +
        '%"></div></div></div>'
      );
    }).join("");
  }

  function renderClos(set) {
    var el = $("clos");
    if (!el) return;
    var list = set.clos || [];
    if (!list.length) {
      el.innerHTML =
        '<p class="text-sm text-onv">' + esc(msg("noCloData")) + "</p>";
      return;
    }
    var maxSlides = maxOf(
      list.map(function (c) {
        return num(c.slides, 0);
      }),
      1,
    );

    el.innerHTML = list
      .map(function (c) {
        var slides = num(c.slides, 0);
        var state_ = !slides ? "bad" : !c.assessed ? "warn" : "ok";
        var bar =
          state_ === "ok"
            ? "bg-emerald-500"
            : state_ === "warn"
              ? "bg-amber-400"
              : "bg-err";
        var tag =
          state_ === "ok"
            ? lookupSection("cloStatus", "taughtAndAssessed") ||
              "Taught & assessed"
            : state_ === "warn"
              ? lookupSection("cloStatus", "notAssessed") || "Not assessed"
              : lookupSection("cloStatus", "notTaught") || "Not taught";
        return (
          '<div><div class="flex justify-between gap-2 text-xs font-semibold mb-1"><span class="text-pri">' +
          esc(c.code) +
          ' <span class="text-onv font-normal truncate">' +
          esc(c.text) +
          '</span></span><span class="text-onv whitespace-nowrap">' +
          esc(tag) +
          "</span></div>" +
          '<div class="h-2 rounded-full bg-high overflow-hidden"><div class="h-full rounded-full ' +
          bar +
          '" style="width:' +
          window.qa.clamp(
            Math.round((slides / maxSlides) * 100),
            slides ? 4 : 0,
            100,
          ) +
          '%"></div></div>' +
          '<div class="text-[11px] text-onv mt-0.5">' +
          esc(lbl("slidesUnit", [slides])) +
          "</div></div>"
        );
      })
      .join("");
  }

  function renderSuit(set) {
    var el = $("suit");
    if (!el) return;
    var s = set.suitability;
    var d = set.design;
    function row(k, v, cls) {
      return (
        '<div class="flex justify-between gap-3"><span class="text-onv">' +
        esc(k) +
        '</span><span class="font-semibold text-end ' +
        (cls || "text-pri") +
        '">' +
        esc(v) +
        "</span></div>"
      );
    }
    if (!s) {
      el.innerHTML =
        '<p class="text-sm text-onv">' + esc(msg("noSuitabilityData")) + "</p>";
      return;
    }
    var range =
      Array.isArray(s.range) && s.range.length >= 2 ? s.range : [0, 0];
    var html =
      row(lbl("courseLevel"), lbl("levelValue", [s.level])) +
      row(
        lbl("slidesPerSession"),
        s.slidesPerSession + " " + lbl("idealRange", [range[0], range[1]]),
        s.slidesPerSession > range[1]
          ? "text-err"
          : s.slidesPerSession < range[0]
            ? "text-amber-600"
            : "text-pri",
      ) +
      row(
        lbl("avgWordsPerSlide"),
        s.avgWords + " " + lbl("maxValue", [s.maxWords]),
        s.avgWords > s.maxWords ? "text-err" : "text-pri",
      ) +
      row(
        lbl("avgReadability"),
        s.avgReadability + " " + lbl("minValue", [s.minRead]),
        s.avgReadability < s.minRead ? "text-err" : "text-pri",
      ) +
      row(lbl("weeksWithContent"), s.weeksCovered + " / " + s.weeks) +
      row(
        lbl("slidesWithExamples"),
        s.examplesPct + "%",
        s.examplesPct < 10 ? "text-amber-600" : "text-pri",
      );
    if (d) {
      var fonts = Array.isArray(d.fonts) ? d.fonts : [];
      var fontCount = d.fontCount != null ? d.fontCount : fonts.length;
      html +=
        '<div class="h-px bg-high"></div>' +
        row(
          lbl("designScore"),
          d.score + "/100",
          d.score < 60
            ? "text-err"
            : d.score < 80
              ? "text-amber-600"
              : "text-emerald-600",
        ) +
        row(
          lbl("fontsUsed"),
          fontCount + (fonts.length ? " (" + fonts.join(", ") + ")" : ""),
          fontCount > 2 ? "text-amber-600" : "text-pri",
        ) +
        row(
          lbl("smallText"),
          d.smallTextPct + "%",
          d.smallTextPct > 20 ? "text-amber-600" : "text-pri",
        ) +
        row(
          lbl("slidesWithVisuals"),
          d.visualPct + "%",
          d.visualPct < 15 ? "text-amber-600" : "text-pri",
        );
    } else {
      html +=
        '<p class="text-[11px] text-onv">' +
        esc(msg("pptxNeededHint")) +
        "</p>";
    }
    el.innerHTML = html;
  }

  function renderIssues(set) {
    var list = buildIssues(set);
    var count = $("issueCount");
    if (count) count.textContent = list.length;
    var el = $("issues");
    if (el) {
      el.innerHTML = list.length
        ? list
            .slice(0, 12)
            .map(function (i) {
              var high = i.sev === "high";
              return (
                '<div class="flex gap-2 p-3 rounded-lg ' +
                (high ? "bg-errc text-err" : "bg-amber-100 text-amber-900") +
                ' text-sm">' +
                '<span class="material-symbols-outlined" aria-hidden="true">' +
                (high ? "error" : "warning") +
                "</span>" +
                "<div><b>" +
                esc(i.title) +
                '</b><p class="text-xs">' +
                esc(i.text) +
                "</p></div></div>"
              );
            })
            .join("")
        : '<p class="text-sm text-onv">' +
          esc(msg("noIssuesDetected")) +
          "</p>";
    }
    return list;
  }

  function renderReco(set, issues) {
    var el = $("reco");
    if (!el) return;
    var missing = (set.topics || []).filter(function (t) {
      return topicStatus(t) === "missing";
    });
    var dense = (set.sections || []).filter(function (s) {
      return num(s.density, 0) >= CONFIG.density.bad;
    });
    var title, text;

    if (missing.length) {
      title =
        "Cover " +
        missing.length +
        " missing topic" +
        (missing.length > 1 ? "s" : "");
      text =
        "Add material for " +
        missing
          .map(function (t) {
            return t.name;
          })
          .slice(0, 3)
          .join(", ") +
        " so lectures match the syllabus.";
    } else if (dense.length) {
      title =
        "Lighten " +
        dense.length +
        " dense section" +
        (dense.length > 1 ? "s" : "");
      text =
        "Split " +
        dense
          .map(function (s) {
            return s.title;
          })
          .slice(0, 3)
          .join(", ") +
        " into more slides with fewer words.";
    } else if (issues.length) {
      title =
        "Resolve " +
        issues.length +
        " content issue" +
        (issues.length > 1 ? "s" : "");
      text = "Start with the high-priority items listed under Content Issues.";
    } else {
      title = "Lecture content looks well aligned";
      text =
        "Coverage, density and outcomes are all within recommended ranges.";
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
      issues.length +
      " issue" +
      (issues.length === 1 ? "" : "s") +
      " detected</div>";
  }

  function renderAll() {
    var set = current();
    if (!set) {
      renderSelect();
      [
        "kpis",
        "topicBars",
        "coverageWarn",
        "chart",
        "chartStats",
        "donut",
        "legend",
        "bloomBars",
        "clos",
        "suit",
        "issues",
        "reco",
      ].forEach(function (id) {
        var el = $(id);
        if (el) el.innerHTML = "";
      });
      ["lecBadge", "meta", "slideCount", "issueCount"].forEach(function (id) {
        var el = $(id);
        if (el) el.textContent = "";
      });
      var body = $("secRows");
      if (body) {
        body.innerHTML =
          '<tr><td colspan="8" class="p-6 text-center text-onv">' +
          esc(msg("noLecturesFound")) +
          "</td></tr>";
      }
      var foot = $("tfoot");
      if (foot) foot.textContent = "";
      return;
    }
    renderSelect();
    renderHeader(set);
    renderKpis(set);
    renderTopics(set);
    renderChart(set);
    renderSections(set);
    renderDonut(set);
    renderBloom(set);
    renderClos(set);
    renderSuit(set);
    renderReco(set, renderIssues(set));
  }

  function reanalyze() {
    var set = current();
    if (!set) return;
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
      .request(CONFIG.base + "/" + encodeURIComponent(set.id) + "/analyze", {
        method: "POST",
        timeout: CONFIG.reanalyzeTimeout,
      })
      .then(function (res) {
        var updated = (res && (res.lecture || res.set)) || res;
        var i = state.sets.indexOf(set);
        if (i >= 0 && updated && typeof updated === "object") {
          if (updated.id == null) updated.id = set.id;
          state.sets[i] = updated;
          state.id = updated.id;
        }
        notify(msg("analysisUpdated"));
      })
      .catch(function (err) {
        notify((err && err.message) || msg("reanalyzeFailed"));
      })
      .then(done);
  }

  function fallbackCsvCell(cell) {
    var s = String(cell == null ? "" : cell);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function exportCsv() {
    var set = current();
    if (!set) return;
    var hasClos = (set.clos || []).length > 0;
    var rows = [
      [
        "id",
        "title",
        "week",
        "clos",
        "slides",
        "density",
        "readability",
        "quality",
      ],
    ];
    (set.sections || []).forEach(function (s) {
      rows.push([
        s.id || "",
        s.title || "",
        s.week != null ? "W" + s.week : "",
        (s.clos || []).join("; "),
        s.slides != null ? s.slides : "",
        s.density != null ? s.density : "",
        s.readability != null ? s.readability : "",
        sectionQuality(s, hasClos),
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
    a.download = (set.id || "lectures") + "-analysis.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1000);
  }

  function showSectionSuggestions(secId) {
    var set = current();
    if (!set) return;
    var sec = (set.sections || []).filter(function (s) {
      return String(s.id) === String(secId);
    })[0];
    if (!sec) return;
    var issues = sectionIssues(sec, (set.clos || []).length > 0);
    if (!issues.length) {
      notify(msg("sectionNoIssues", [sec.title]));
      return;
    }
    notify(sec.title + " — " + issues[0].text);
  }

  function initEvents() {
    var sel = $("lecSelect");
    if (sel) {
      sel.addEventListener("change", function () {
        state.id = sel.value || null;
        renderAll();
      });
    }

    var re = $("reanalyze");
    if (re) re.addEventListener("click", reanalyze);

    var exp = $("export");
    if (exp) exp.addEventListener("click", exportCsv);

    window.addEventListener("qa:prefs", function () {
      loadLocales().then(renderAll);
    });

    ["secFilter", "secStatus"].forEach(function (id) {
      var el = $(id);
      if (el) {
        el.addEventListener(
          id === "secFilter" ? "input" : "change",
          function () {
            var cur = current();
            if (cur) renderSections(cur);
          },
        );
      }
    });

    document.addEventListener("click", function (e) {
      var secBtn = e.target.closest("#secRows [data-sec]");
      if (!secBtn) return;
      showSectionSuggestions(secBtn.getAttribute("data-sec"));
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
