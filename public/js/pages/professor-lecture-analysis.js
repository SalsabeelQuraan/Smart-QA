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

  var CONFIG = {
    base: "/api/professor/lectures",
    weeks: 16,
    density: { warn: 80, bad: 120 },
    readability: { warn: 60, bad: 45 },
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

  var state = { sets: [], id: null, demo: false };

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

  var sum = window.qa.sum;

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
    return request(CONFIG.base)
      .then(function (d) {
        state.sets = d.lectures || [];
        state.demo = false;
      })
      .catch(function (err) {
        if (err && err.message === "unauthorized") throw err;
        if (!(window.api && window.api.demoEnabled())) throw err;
        state.sets = sampleData().lectures;
        state.demo = true;
        notify("Demo mode: server not reachable.");
      });
  }

  function current() {
    return (
      state.sets.filter(function (s) {
        return s.id === state.id;
      })[0] || null
    );
  }

  function topicStatus(t) {
    if (t.status) return t.status;
    if (t.coverage >= 80) return "covered";
    if (t.coverage >= 40) return "partial";
    return "missing";
  }

  function sectionIssues(s, hasClos) {
    var out = [];
    if (hasClos && (!s.clos || !s.clos.length))
      out.push({
        sev: "high",
        text: "Not linked to any learning outcome. Map it to a CLO or remove it.",
      });
    if (s.density >= CONFIG.density.bad)
      out.push({
        sev: "high",
        text:
          "Slides are too dense (" +
          s.density +
          " words/slide). Split content across more slides.",
      });
    else if (s.density >= CONFIG.density.warn)
      out.push({
        sev: "medium",
        text: "Dense slides (" + s.density + " words/slide). Aim for under 80.",
      });
    if (s.readability < CONFIG.readability.bad)
      out.push({
        sev: "high",
        text:
          "Hard to read (score " +
          s.readability +
          "). Simplify sentences and terminology.",
      });
    else if (s.readability < CONFIG.readability.warn)
      out.push({
        sev: "medium",
        text: "Readability is borderline (score " + s.readability + ").",
      });
    return out;
  }

  function sectionQuality(s, hasClos) {
    var issues = sectionIssues(s, hasClos);
    if (
      issues.some(function (i) {
        return i.sev === "high";
      })
    )
      return "bad";
    if (issues.length) return "warn";
    return "ok";
  }

  function buildIssues(set) {
    var list = [];
    var hasClos = (set.clos || []).length > 0;
    (set.topics || []).forEach(function (t) {
      var st = topicStatus(t);
      if (st === "missing")
        list.push({
          sev: "high",
          title: "Topic missing: " + t.name,
          text:
            "Planned for week " +
            t.week +
            " but barely or not at all covered in the slides.",
        });
      else if (st === "partial")
        list.push({
          sev: "medium",
          title: "Partial coverage: " + t.name,
          text: "Only " + t.coverage + "% of the planned content is covered.",
        });
      if (t.taughtWeek && t.week && Math.abs(t.taughtWeek - t.week) >= 2)
        list.push({
          sev: "medium",
          title: "Timing gap: " + t.name,
          text:
            "Planned for week " +
            t.week +
            " but its slides are labelled week " +
            t.taughtWeek +
            ".",
        });
    });
    (set.extra || []).forEach(function (x) {
      list.push({
        sev: "medium",
        title: "Not in the syllabus: " + x.title,
        text:
          x.share +
          "% of these slides match no syllabus topic. Add the topic to the syllabus or remove the slides.",
      });
    });
    (set.clos || []).forEach(function (c) {
      if (!c.slides)
        list.push({
          sev: "high",
          title: c.code + " is never taught",
          text: "No slide supports this learning outcome.",
        });
      else if (!c.assessed)
        list.push({
          sev: "medium",
          title: c.code + " is taught but not assessed",
          text: "Add an exam or assignment item for this outcome.",
        });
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
      if (v >= 75) hot.push(i + 1);
    });
    if (hot.length)
      list.push({
        sev: "medium",
        title:
          "Overloaded week" +
          (hot.length > 1 ? "s" : "") +
          ": " +
          hot.join(", "),
        text: "Content load exceeds the available lecture time.",
      });

    var total =
      sum(
        (set.mix || []).map(function (m) {
          return m.count;
        }),
      ) || 1;
    var text = (set.mix || []).filter(function (m) {
      return /text/i.test(m.type);
    })[0];
    if (text && text.count / total > 0.6)
      list.push({
        sev: "medium",
        title: "Text-heavy slides",
        text:
          Math.round((text.count / total) * 100) +
          "% of slides are text only. Add diagrams, examples or activities.",
      });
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
          (s.id === state.id ? " selected" : "") +
          ">" +
          esc(s.title) +
          "</option>"
        );
      })
      .join("");
  }

  function renderHeader(set) {
    var badge = $("lecBadge");
    if (badge)
      badge.textContent =
        (set.slides || 0) +
        " slides · " +
        (set.sections || []).length +
        " sections";
    var meta = $("meta");
    if (meta) {
      var d = set.documents;
      meta.textContent = [
        set.course,
        set.date,
        d
          ? d.analyzed +
            " of " +
            d.total +
            " lecture files analyzed · avg. score " +
            d.avgScore +
            "%"
          : "",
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
              return t.coverage;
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
      return c.slides > 0 && c.assessed;
    }).length;
    var density = Math.round(
      mean(
        secs.map(function (s) {
          return s.density;
        }),
      ),
    );

    el.innerHTML =
      kpi(
        "menu_book",
        "Topic coverage",
        topics.length ? cov + "%" : "—",
        topics.length
          ? covered + " of " + topics.length + " topics fully covered"
          : "Set syllabus topics first",
        topics.length && cov < 60
          ? "bad"
          : topics.length && cov < 80
            ? "warn"
            : "",
      ) +
      kpi(
        "checklist_rtl",
        "CLO alignment",
        aligned + "/" + clos.length,
        "Taught and assessed",
        clos.length && aligned < clos.length ? "warn" : "",
      ) +
      kpi(
        "article",
        "Avg. density",
        density,
        "Words per slide (ideal under 80)",
        density >= CONFIG.density.bad
          ? "bad"
          : density >= CONFIG.density.warn
            ? "warn"
            : "",
      ) +
      kpi(
        "verified",
        "Good sections",
        good + "/" + secs.length,
        "No issues detected",
        secs.length && good / secs.length < 0.5 ? "bad" : "",
      );
  }

  function renderTopics(set) {
    var el = $("topicBars");
    if (!el) return;
    var topics = set.topics || [];
    if (!topics.length) {
      el.innerHTML =
        '<p class="text-sm text-onv">No syllabus topics found.</p>';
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
          return (
            '<div><div class="flex justify-between gap-2 text-xs font-semibold mb-1"><span class="text-pri truncate">' +
            esc(t.name) +
            ' <span class="text-onv font-normal">· Week ' +
            esc(t.week) +
            "</span></span>" +
            '<span class="text-onv whitespace-nowrap">' +
            esc(t.coverage) +
            "% · " +
            esc(t.slides) +
            " slides</span></div>" +
            '<div class="h-2.5 rounded-full bg-high overflow-hidden"><div class="h-full rounded-full ' +
            tone[st] +
            '" style="width:' +
            window.qa.clamp(t.coverage, 0, 100) +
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
        ? '<div class="flex gap-2 p-3 rounded-lg bg-errc text-err text-sm"><span class="material-symbols-outlined">warning</span><div><b>' +
          missing.length +
          " planned topic" +
          (missing.length > 1 ? "s are" : " is") +
          ' missing</b><p class="text-xs">' +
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
    var load = (set.weeklyLoad || []).map(Number);
    var time = (set.weeklyTime || []).map(Number);
    var S = window.qa.size(svg, 800, 200),
      W = S.W,
      H = S.H,
      pad = 14;
    var n = CONFIG.weeks;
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
          var cls = v >= 75 ? "text-err" : "text-sec";
          return (
            '<circle cx="' +
            p[0].toFixed(1) +
            '" cy="' +
            p[1].toFixed(1) +
            '" r="3.5" fill="currentColor" class="' +
            cls +
            '"><title>Week ' +
            (i + 1) +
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
      var peak = load.length ? Math.max.apply(null, load) : 0;
      var peakWeek = load.indexOf(peak) + 1;
      var over = load.filter(function (v) {
        return v >= 75;
      }).length;
      stats.innerHTML = [
        ["Peak load", peak + (peakWeek ? " (W" + peakWeek + ")" : "")],
        ["Average load", window.qa.round(mean(load), 0) + ""],
        ["Overloaded weeks", over + ""],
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
    var map = {
      ok: ["bg-emerald-100 text-emerald-900", "Good"],
      warn: ["bg-amber-100 text-amber-900", "Review"],
      bad: ["bg-errc text-err", "Needs Work"],
    };
    return (
      '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold ' +
      map[q][0] +
      '">' +
      map[q][1] +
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
      )
        return false;
      return true;
    });
  }

  function renderSections(set) {
    var body = $("secRows");
    if (!body) return;
    var hasClos = (set.clos || []).length > 0;
    var list = filteredSections(set);
    if (!list.length) {
      body.innerHTML =
        '<tr><td colspan="8" class="p-6 text-center text-onv">No sections match your filters.</td></tr>';
    } else {
      body.innerHTML = list
        .map(function (s) {
          var dCls =
            s.density >= CONFIG.density.bad
              ? "text-err"
              : s.density >= CONFIG.density.warn
                ? "text-amber-600"
                : "text-pri";
          var rCls =
            s.readability < CONFIG.readability.bad
              ? "text-err"
              : s.readability < CONFIG.readability.warn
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
              : '<span class="text-err font-semibold">None</span>') +
            "</td>" +
            '<td class="p-3">' +
            esc(s.slides) +
            "</td>" +
            '<td class="p-3 font-semibold ' +
            dCls +
            '">' +
            esc(s.density) +
            "</td>" +
            '<td class="p-3 font-semibold ' +
            rCls +
            '">' +
            esc(s.readability) +
            "</td>" +
            '<td class="p-3">' +
            qualityBadge(sectionQuality(s, hasClos)) +
            "</td>" +
            '<td class="p-3 text-end"><button data-sec="' +
            esc(s.id) +
            '" class="p-1.5 rounded-lg hover:bg-high" title="Show suggestions" aria-label="Show suggestions"><span class="material-symbols-outlined">lightbulb</span></button></td></tr>'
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
        (set.sections || []).length +
        " sections";
  }

  function renderDonut(set) {
    var mix = (set.mix || []).filter(function (m) {
      return m.count > 0;
    });
    var total = sum(
      mix.map(function (m) {
        return m.count;
      }),
    );

    var sc = $("slideCount");
    if (sc) sc.textContent = set.slides || total;

    window.qa.donut(
      $("donut"),
      mix.map(function (m, i) {
        return {
          value: m.count,
          color: MIX_COLORS[i % MIX_COLORS.length],
          title: m.type + ": " + m.count,
        };
      }),
    );

    var legend = $("legend");
    if (!legend) return;
    legend.innerHTML = mix.length
      ? mix
          .map(function (m, i) {
            return (
              '<div class="flex items-center justify-between"><span class="flex items-center gap-2"><i class="w-2.5 h-2.5 rounded-sm bg-' +
              MIX_COLORS[i % MIX_COLORS.length] +
              '"></i>' +
              esc(m.type) +
              '</span><span class="font-semibold text-pri">' +
              esc(m.count) +
              ' <span class="text-onv font-normal">(' +
              Math.round((m.count / (total || 1)) * 100) +
              "%)</span></span></div>"
            );
          })
          .join("")
      : '<p class="text-sm text-onv">No content data.</p>';
  }

  function renderBloom(set) {
    var el = $("bloomBars");
    if (!el) return;
    var b = set.bloom || {};
    var total =
      sum(
        BLOOM.map(function (k) {
          return b[k] || 0;
        }),
      ) || 1;
    el.innerHTML = BLOOM.map(function (k) {
      var n = b[k] || 0;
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
      el.innerHTML = '<p class="text-sm text-onv">No CLO data.</p>';
      return;
    }
    var maxSlides = Math.max.apply(
      null,
      list
        .map(function (c) {
          return c.slides;
        })
        .concat([1]),
    );

    el.innerHTML = list
      .map(function (c) {
        var state_ = !c.slides ? "bad" : !c.assessed ? "warn" : "ok";
        var bar =
          state_ === "ok"
            ? "bg-emerald-500"
            : state_ === "warn"
              ? "bg-amber-400"
              : "bg-err";
        var tag =
          state_ === "ok"
            ? "Taught & assessed"
            : state_ === "warn"
              ? "Not assessed"
              : "Not taught";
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
            Math.round((c.slides / maxSlides) * 100),
            c.slides ? 4 : 0,
            100,
          ) +
          '%"></div></div>' +
          '<div class="text-[11px] text-onv mt-0.5">' +
          esc(c.slides) +
          " slides</div></div>"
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
      el.innerHTML = '<p class="text-sm text-onv">No data yet.</p>';
      return;
    }
    var html =
      row("Course level", "Level " + s.level) +
      row(
        "Slides per session",
        s.slidesPerSession + " (ideal " + s.range[0] + "–" + s.range[1] + ")",
        s.slidesPerSession > s.range[1]
          ? "text-err"
          : s.slidesPerSession < s.range[0]
            ? "text-amber-600"
            : "text-pri",
      ) +
      row(
        "Avg. words / slide",
        s.avgWords + " (max " + s.maxWords + ")",
        s.avgWords > s.maxWords ? "text-err" : "text-pri",
      ) +
      row(
        "Avg. readability",
        s.avgReadability + " (min " + s.minRead + ")",
        s.avgReadability < s.minRead ? "text-err" : "text-pri",
      ) +
      row("Weeks with content", s.weeksCovered + " / " + s.weeks) +
      row(
        "Slides with examples",
        s.examplesPct + "%",
        s.examplesPct < 10 ? "text-amber-600" : "text-pri",
      );
    if (d) {
      html +=
        '<div class="h-px bg-high"></div>' +
        row(
          "Design score",
          d.score + "/100",
          d.score < 60
            ? "text-err"
            : d.score < 80
              ? "text-amber-600"
              : "text-emerald-600",
        ) +
        row(
          "Fonts used",
          d.fontCount + (d.fonts.length ? " (" + d.fonts.join(", ") + ")" : ""),
          d.fontCount > 2 ? "text-amber-600" : "text-pri",
        ) +
        row(
          "Small text (under 14pt)",
          d.smallTextPct + "%",
          d.smallTextPct > 20 ? "text-amber-600" : "text-pri",
        ) +
        row(
          "Slides with visuals",
          d.visualPct + "%",
          d.visualPct < 15 ? "text-amber-600" : "text-pri",
        );
    } else {
      html +=
        '<p class="text-[11px] text-onv">Design checks need a .pptx file.</p>';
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
                '<span class="material-symbols-outlined">' +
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
        : '<p class="text-sm text-onv">No content issues detected.</p>';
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
      return s.density >= CONFIG.density.bad;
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
      '<div class="flex justify-between text-[11px]"><span class="px-2 py-0.5 rounded-full bg-white/15 font-semibold">Recommendation</span>' +
      '<span class="material-symbols-outlined">auto_awesome</span></div>' +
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
      var body = $("secRows");
      if (body)
        body.innerHTML =
          '<tr><td colspan="8" class="p-6 text-center text-onv">No lecture material found. Upload slides from the Documents page.</td></tr>';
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
        notify("Analysis re-run (demo data).");
        done();
      }, 500);
      return;
    }
    request(CONFIG.base + "/" + encodeURIComponent(set.id) + "/analyze", {
      method: "POST",
      timeout: 90000,
    })
      .then(function (res) {
        var updated = res.lecture || res;
        var i = state.sets.indexOf(set);
        if (i >= 0 && updated && updated.sections) state.sets[i] = updated;
        notify("Analysis updated.");
      })
      .catch(function (err) {
        notify((err && err.message) || "Could not re-run the analysis.");
      })
      .then(done);
  }

  function init() {
    var sel = $("lecSelect");
    if (sel)
      sel.addEventListener("change", function () {
        state.id = sel.value;
        renderAll();
      });

    var f = $("secFilter");
    if (f)
      f.addEventListener("input", function () {
        var s = current();
        if (s) renderSections(s);
      });
    var st = $("secStatus");
    if (st)
      st.addEventListener("change", function () {
        var s = current();
        if (s) renderSections(s);
      });

    var body = $("secRows");
    if (body)
      body.addEventListener("click", function (e) {
        var btn = e.target.closest("[data-sec]");
        if (!btn) return;
        var set = current();
        if (!set) return;
        var sec = (set.sections || []).filter(function (x) {
          return x.id === btn.getAttribute("data-sec");
        })[0];
        if (!sec) return;
        var hasClos = (set.clos || []).length > 0;
        var list = sectionIssues(sec, hasClos);
        notify(
          list.length
            ? sec.title +
                ": " +
                list
                  .map(function (i) {
                    return i.text;
                  })
                  .join(" ")
            : sec.title + ": no issues detected.",
        );
      });

    var exp = $("export");
    if (exp)
      exp.addEventListener("click", function () {
        window.print();
      });
    var re = $("reanalyze");
    if (re) re.addEventListener("click", reanalyze);

    load()
      .then(function () {
        if (state.sets.length) {
          state.id =
            state.id &&
            state.sets.some(function (s) {
              return s.id === state.id;
            })
              ? state.id
              : state.sets[0].id;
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
      var s = current();
      if (s) renderChart(s);
    });
  }
})();
