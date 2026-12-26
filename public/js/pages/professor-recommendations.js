/* Smart QA - public/js/pages/professor-recommendations.js
   Smart recommendations: KPIs, category tabs, search + sort, selectable recommendation cards
   (apply / dismiss), projected impact of the selected actions, category donut, and the
   history of applied changes (with undo).

   Matches professor/recommendations.html (IDs: meta, export, applyAll, kpis, recFilter, recSort,
   recTabs, recList, tfoot, impactBars, donut, recCount, legend, history, historyCount).

     GET  /api/professor/recommendations              -> { recommendations: [...], baseline: {...}, term? }
     POST /api/professor/recommendations/:id/apply
     POST /api/professor/recommendations/:id/dismiss
     POST /api/professor/recommendations/:id/revert
   Recommendation = {
     id, title, description, category ('workload'|'assessment'|'content'|'clo'|'support'),
     priority ('high'|'medium'|'low'), impact (0-100), effort ('low'|'medium'|'high'),
     course, status ('open'|'applied'|'dismissed'), appliedAt?, actionType?,
     effect?: { peakWorkload, overloadWeeks, cloCoverage, atRisk }
   }
   baseline = { peakWorkload, overloadWeeks, cloCoverage, atRisk }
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
    base: "/api/professor/recommendations",
    msPerDay: 86400000,
    priorityRank: { high: 0, medium: 1, low: 2 },
    effortRank: { low: 0, medium: 1, high: 2 },
  };

  var CATEGORIES = {
    workload: {
      fallbackLabel: "Workload",
      icon: "calendar_view_week",
      color: "sec",
    },
    assessment: {
      fallbackLabel: "Assessment",
      icon: "assignment_turned_in",
      color: "emerald-500",
    },
    content: {
      fallbackLabel: "Content",
      icon: "co_present",
      color: "amber-400",
    },
    clo: {
      fallbackLabel: "CLO Alignment",
      icon: "checklist_rtl",
      color: "violet-500",
    },
    support: {
      fallbackLabel: "Student Support",
      icon: "support_agent",
      color: "err",
    },
  };

  var METRICS = [
    {
      key: "peakWorkload",
      fallbackLabel: "Peak workload",
      scale: 100,
      lowerIsBetter: true,
      unit: "",
    },
    {
      key: "overloadWeeks",
      fallbackLabel: "Overloaded weeks",
      scale: 16,
      lowerIsBetter: true,
      unit: "",
    },
    {
      key: "atRisk",
      fallbackLabel: "At-risk students",
      scale: null,
      lowerIsBetter: true,
      unit: "",
    },
    {
      key: "cloCoverage",
      fallbackLabel: "CLO coverage",
      scale: 100,
      lowerIsBetter: false,
      unit: "%",
    },
  ];

  var locales = {
    en: {
      categories: {},
      metrics: {},
      priorities: {},
      efforts: {},
      messages: {},
      labels: {},
    },
    ar: {
      categories: {},
      metrics: {},
      priorities: {},
      efforts: {},
      messages: {},
      labels: {},
    },
  };
  var localesPromise = null;

  var state = {
    recs: [],
    baseline: {},
    tab: "all",
    selected: {},
    busy: {},
    demo: false,
    term: "",
  };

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
            var d = (data && data.recommendations) || {};
            locales[code] = {
              categories: d.categories || {},
              metrics: d.metrics || {},
              priorities: d.priorities || {},
              efforts: d.efforts || {},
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

  function categoryLabel(key) {
    var val = lookupSection("categories", key);
    if (val != null) return String(val);
    return (CATEGORIES[key] && CATEGORIES[key].fallbackLabel) || key;
  }

  function metricLabel(m) {
    var val = lookupSection("metrics", m.key);
    return val != null ? String(val) : m.fallbackLabel || m.key;
  }

  function priorityLabel(p) {
    var val = lookupSection("priorities", p);
    return val != null ? String(val) : p || "";
  }

  function effortLabel(e) {
    var val = lookupSection("efforts", e);
    return val != null ? String(val) : e || "";
  }

  function formatDate(d) {
    var date = new Date(d);
    if (isNaN(date.getTime())) return "";
    return date.toLocaleDateString(currentLang() === "ar" ? "ar" : "en-GB", {
      day: "2-digit",
      month: "short",
    });
  }

  function hasActionType(r) {
    return !!(r && (r.actionType || r.action_type));
  }

  function isMoveAssessment(r) {
    return (r && (r.actionType || r.action_type)) === "move_assessment";
  }

  function sampleData() {
    return {
      term: "Fall 2026",
      baseline: {
        peakWorkload: 86,
        overloadWeeks: 4,
        cloCoverage: 72,
        atRisk: 9,
      },
      recommendations: [
        {
          id: 1,
          title: "Move Assignment 3 to Week 9",
          description:
            "Assignment 3 and the midterm fall within 48 hours in Week 8. Shifting it one week removes the congestion.",
          category: "workload",
          priority: "high",
          impact: 92,
          effort: "low",
          course: "CS301",
          status: "open",
          actionType: "move_assessment",
          effect: { peakWorkload: -24, overloadWeeks: -1 },
        },
        {
          id: 2,
          title: "Add a second question for CLO4",
          description:
            "CLO4 is assessed by only one midterm item, which is too few to measure the outcome reliably.",
          category: "clo",
          priority: "high",
          impact: 78,
          effort: "medium",
          course: "CS301",
          status: "open",
        },
        {
          id: 3,
          title: "Replace 3 non-functional distractors",
          description:
            "Options chosen by fewer than 5% of students on Q4, Q9 and Q11 give no information. Rewrite them with common misconceptions.",
          category: "assessment",
          priority: "medium",
          impact: 55,
          effort: "low",
          course: "CS301",
          status: "open",
        },
        {
          id: 4,
          title: "Split the Transactions lecture",
          description:
            "Transactions slides average 132 words each. Split into two sessions with worked examples.",
          category: "content",
          priority: "medium",
          impact: 61,
          effort: "high",
          course: "CS350",
          status: "open",
        },
        {
          id: 5,
          title: "Reach out to 9 at-risk students",
          description:
            "High workload and falling grades detected. A short check-in email can prevent withdrawals.",
          category: "support",
          priority: "high",
          impact: 84,
          effort: "low",
          course: "CS301",
          status: "open",
        },
        {
          id: 6,
          title: "Add a diagnostic quiz in Week 3",
          description:
            "A low-stakes quiz surfaces weak students early and spreads assessment load more evenly.",
          category: "assessment",
          priority: "low",
          impact: 38,
          effort: "medium",
          course: "CS350",
          status: "open",
        },
        {
          id: 7,
          title: "Cover NoSQL databases",
          description:
            "The syllabus lists NoSQL for Week 13 but only 4 slides cover it.",
          category: "content",
          priority: "medium",
          impact: 66,
          effort: "high",
          course: "CS301",
          status: "open",
        },
        {
          id: 8,
          title: "Rebalance Week 12 quiz",
          description:
            "The Week 12 quiz overlaps with a project milestone in another course.",
          category: "workload",
          priority: "low",
          impact: 34,
          effort: "low",
          course: "CS350",
          status: "applied",
          appliedAt: new Date(Date.now() - 3 * CONFIG.msPerDay).toISOString(),
        },
      ],
    };
  }

  function load(keepSelection) {
    return Promise.all([loadLocales(), window.api.request(CONFIG.base)])
      .then(function (results) {
        var d = results[1] || {};
        adopt(d, !!keepSelection);
        state.demo = false;
      })
      .catch(function (err) {
        if (err && err.message === "unauthorized") throw err;
        if (!(window.api && window.api.demoEnabled())) throw err;
        adopt(sampleData(), !!keepSelection);
        state.demo = true;
        notify(msg("demoMode"));
      });
  }

  function adopt(d, keepSelection) {
    var old = state.selected;
    state.recs = d.recommendations || [];
    state.baseline = d.baseline || {};
    state.term = d.term || "";
    state.selected = {};
    state.recs.forEach(function (r) {
      if (r.status !== "open") return;
      if (keepSelection && old[r.id] !== undefined) {
        state.selected[r.id] = old[r.id];
      } else if (r.priority === "high" && hasActionType(r)) {
        state.selected[r.id] = true;
      }
    });
  }

  function open() {
    return state.recs.filter(function (r) {
      return r.status === "open";
    });
  }
  function applied() {
    return state.recs.filter(function (r) {
      return r.status === "applied";
    });
  }
  function dismissed() {
    return state.recs.filter(function (r) {
      return r.status === "dismissed";
    });
  }
  function byId(id) {
    return state.recs.filter(function (r) {
      return String(r.id) === String(id);
    })[0];
  }

  function visible() {
    var q = ($("recFilter") ? $("recFilter").value : "").trim().toLowerCase();
    var sort = $("recSort") ? $("recSort").value : "priority";

    var list = (state.tab === "dismissed" ? dismissed() : open()).filter(
      function (r) {
        if (state.tab === "dismissed") {
          return (
            !q || (r.title + " " + r.description).toLowerCase().indexOf(q) >= 0
          );
        }
        if (state.tab !== "all" && r.category !== state.tab) return false;
        if (
          q &&
          (r.title + " " + r.description + " " + (r.course || ""))
            .toLowerCase()
            .indexOf(q) < 0
        ) {
          return false;
        }
        return true;
      },
    );

    list.sort(function (a, b) {
      var impA = num(a.impact, 0);
      var impB = num(b.impact, 0);
      if (sort === "impact") return impB - impA;
      if (sort === "effort") {
        var effA =
          CONFIG.effortRank[a.effort] != null ? CONFIG.effortRank[a.effort] : 9;
        var effB =
          CONFIG.effortRank[b.effort] != null ? CONFIG.effortRank[b.effort] : 9;
        return effA - effB || impB - impA;
      }
      var prA =
        CONFIG.priorityRank[a.priority] != null
          ? CONFIG.priorityRank[a.priority]
          : 9;
      var prB =
        CONFIG.priorityRank[b.priority] != null
          ? CONFIG.priorityRank[b.priority]
          : 9;
      return prA - prB || impB - impA;
    });
    return list;
  }

  function selectedActionRecs() {
    return open().filter(function (r) {
      return !!state.selected[r.id] && hasActionType(r);
    });
  }

  function projected() {
    var base = state.baseline || {};
    var after = {};
    METRICS.forEach(function (m) {
      after[m.key] = num(base[m.key], 0);
    });

    selectedActionRecs().forEach(function (r) {
      if (!r.effect) return;
      METRICS.forEach(function (m) {
        if (r.effect[m.key] != null) after[m.key] += num(r.effect[m.key], 0);
      });
    });

    METRICS.forEach(function (m) {
      var max = m.scale || Math.max(num(base[m.key], 0), 1);
      after[m.key] = window.qa.clamp(Math.round(after[m.key]), 0, max);
    });
    return after;
  }

  function renderHeader() {
    var meta = $("meta");
    if (meta) {
      meta.textContent = [
        state.term,
        lbl("openActionsMeta", [open().length]),
        lbl("appliedMeta", [applied().length]),
      ]
        .filter(Boolean)
        .join(" · ");
    }
    var btn = $("applyAll");
    if (btn) {
      var highTargets = open().filter(function (r) {
        return r.priority === "high";
      });
      var hasMoveHigh = highTargets.some(isMoveAssessment);
      btn.disabled = !highTargets.length;
      btn.textContent = hasMoveHigh
        ? lbl("applyAllHigh")
        : lbl("markAllHighDone");
    }
  }

  function renderKpis() {
    var el = $("kpis");
    if (!el) return;
    var o = open();
    var high = o.filter(function (r) {
      return r.priority === "high";
    }).length;
    var base = num(state.baseline.peakWorkload, 0);
    var after = projected().peakWorkload;
    var drop = selectedActionRecs().length ? Math.max(0, base - after) : 0;
    var avgImpact = o.length
      ? Math.round(
          o.reduce(function (s, r) {
            return s + num(r.impact, 0);
          }, 0) / o.length,
        )
      : 0;

    el.innerHTML =
      kpi(
        "lightbulb",
        lbl("openActionsKpi"),
        o.length,
        lbl("waitingDecision"),
        "",
      ) +
      kpi(
        "priority_high",
        lbl("highPriorityKpi"),
        high,
        lbl("recommendedFirst"),
        high ? "bad" : "good",
      ) +
      kpi(
        "trending_down",
        lbl("peakWorkloadDrop"),
        drop ? "−" + drop : "0",
        selectedActionRecs().length
          ? lbl("fromSelectedAutomated")
          : lbl("onlyAutomatedActions"),
        drop ? "good" : "",
      ) +
      kpi("bolt", lbl("avgImpact"), avgImpact, lbl("scoreOutOf100"), "");
  }

  function renderTabs() {
    var el = $("recTabs");
    if (!el) return;
    var o = open();
    var tabs = [{ key: "all", label: lbl("tabAll"), count: o.length }]
      .concat(
        Object.keys(CATEGORIES).map(function (k) {
          return {
            key: k,
            label: categoryLabel(k),
            count: o.filter(function (r) {
              return r.category === k;
            }).length,
          };
        }),
      )
      .concat([
        {
          key: "dismissed",
          label: lbl("tabDismissed"),
          count: dismissed().length,
        },
      ]);

    el.innerHTML = tabs
      .map(function (t) {
        var active = state.tab === t.key;
        return (
          '<button type="button" data-tab="' +
          t.key +
          '" aria-pressed="' +
          (active ? "true" : "false") +
          '" class="px-3 py-1.5 rounded-lg text-sm font-semibold ' +
          (active ? "bg-pri text-onpri" : "bg-low text-onv hover:bg-high") +
          '">' +
          esc(t.label) +
          ' <span class="text-[11px] opacity-75">' +
          t.count +
          "</span></button>"
        );
      })
      .join("");
  }

  function chip(text, cls) {
    return (
      '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold ' +
      cls +
      '">' +
      esc(text) +
      "</span>"
    );
  }

  function renderList() {
    var el = $("recList");
    if (!el) return;
    var list = visible();

    if (!list.length) {
      el.innerHTML =
        '<div class="p-8 text-center text-onv text-sm">' +
        esc(open().length ? msg("noMatchingFilter") : msg("allHandled")) +
        "</div>";
    } else {
      var prioCls = {
        high: "bg-errc text-err",
        medium: "bg-high text-pri",
        low: "bg-high text-onv",
      };
      var prioBorder = {
        high: "border-err",
        medium: "border-acc",
        low: "border-out",
      };

      el.innerHTML = list
        .map(function (r) {
          var catIcon =
            (CATEGORIES[r.category] && CATEGORIES[r.category].icon) ||
            "lightbulb";
          var catText = categoryLabel(r.category);
          var hasAct = hasActionType(r);
          var checked = hasAct && state.selected[r.id] ? " checked" : "";
          var disabled = state.busy[String(r.id)] ? " disabled" : "";
          var actionLabel = isMoveAssessment(r)
            ? lbl("apply")
            : lbl("markAsDone");

          return (
            '<article class="p-4 rounded-xl bg-low border-s-4 ' +
            (prioBorder[r.priority] || "border-out") +
            ' flex flex-col gap-3">' +
            '<div class="flex items-start gap-3">' +
            (hasAct
              ? '<input type="checkbox" data-sel="' +
                esc(r.id) +
                '" class="w-4 h-4 mt-1 accent-[rgb(var(--sec))]" aria-label="' +
                esc(lbl("includeInImpact")) +
                '"' +
                checked +
                "/>"
              : "") +
            '<div class="flex-1 min-w-0"><div class="flex flex-wrap items-center gap-2">' +
            '<span class="material-symbols-outlined text-sec" aria-hidden="true">' +
            catIcon +
            "</span>" +
            '<h3 class="font-semibold text-pri">' +
            esc(r.title) +
            "</h3></div>" +
            '<p class="text-sm text-onv mt-1">' +
            esc(r.description) +
            "</p></div>" +
            '<div class="text-end shrink-0"><div class="text-2xl font-bold text-pri leading-none">' +
            esc(num(r.impact, 0)) +
            '</div><div class="text-[10px] uppercase text-onv">' +
            esc(lbl("impactUpper")) +
            "</div></div></div>" +
            '<div class="flex flex-wrap items-center justify-between gap-2"><div class="flex flex-wrap gap-1.5">' +
            chip(
              priorityLabel(r.priority),
              prioCls[r.priority] || "bg-high text-onv",
            ) +
            chip(catText, "bg-high text-onv") +
            (r.course ? chip(r.course, "bg-high text-onv") : "") +
            chip(effortLabel(r.effort), "bg-high text-onv") +
            "</div>" +
            (state.tab === "dismissed"
              ? '<div class="flex gap-2"><button type="button" data-restore="' +
                esc(r.id) +
                '"' +
                disabled +
                ' class="px-3 py-1.5 rounded-lg bg-pri text-onpri text-sm font-semibold hover:opacity-90 disabled:opacity-50">' +
                esc(lbl("restore")) +
                "</button></div>"
              : '<div class="flex gap-2">' +
                '<button type="button" data-dismiss="' +
                esc(r.id) +
                '"' +
                disabled +
                ' class="px-3 py-1.5 rounded-lg bg-high text-pri text-sm font-semibold hover:opacity-80 disabled:opacity-50">' +
                esc(lbl("dismiss")) +
                "</button>" +
                '<button type="button" data-apply="' +
                esc(r.id) +
                '"' +
                disabled +
                ' class="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-pri text-onpri text-sm font-semibold hover:opacity-90 disabled:opacity-50"><span class="material-symbols-outlined" aria-hidden="true" style="font-size:18px">check</span>' +
                esc(actionLabel) +
                "</button>" +
                "</div>") +
            "</div></article>"
          );
        })
        .join("");
    }
    var foot = $("tfoot");
    if (foot) {
      foot.textContent = lbl("showingOpen", [list.length, open().length]);
    }
  }

  function renderImpact() {
    var el = $("impactBars");
    if (!el) return;
    var activeRecs = selectedActionRecs();
    var section =
      el.closest("section, .card, [data-projected-impact]") || el.parentElement;

    if (!activeRecs.length) {
      if (section && section.classList) section.classList.add("hidden");
      return;
    }

    if (section && section.classList) section.classList.remove("hidden");

    var after = projected();
    var base = state.baseline || {};

    el.innerHTML = METRICS.map(function (m) {
      var b = num(base[m.key], 0);
      var a = num(after[m.key], 0);
      var scale = m.scale || Math.max(b, a, 1);
      var better = m.lowerIsBetter ? a < b : a > b;
      var worse = m.lowerIsBetter ? a > b : a < b;
      var bar = better ? "bg-emerald-500" : worse ? "bg-err" : "bg-sec";
      return (
        '<div><div class="flex justify-between text-xs font-semibold mb-1"><span class="text-pri">' +
        esc(metricLabel(m)) +
        '</span><span class="' +
        (better ? "text-sec" : "text-onv") +
        '">' +
        b +
        m.unit +
        " → " +
        a +
        m.unit +
        "</span></div>" +
        '<div class="relative h-2.5 rounded-full bg-high overflow-hidden">' +
        '<div class="absolute inset-y-0 start-0 rounded-full bg-out/40" style="width:' +
        window.qa.clamp((b / scale) * 100, 0, 100) +
        '%"></div>' +
        '<div class="absolute inset-y-0 start-0 rounded-full ' +
        bar +
        '" style="width:' +
        window.qa.clamp((a / scale) * 100, 0, 100) +
        '%"></div></div></div>'
      );
    }).join("");
  }

  function renderDonut() {
    var svg = $("donut");
    var o = open();
    var total = o.length;
    var count = $("recCount");
    if (count) count.textContent = total;

    var keys = Object.keys(CATEGORIES).filter(function (k) {
      return o.some(function (r) {
        return r.category === k;
      });
    });

    if (svg) {
      if (!svg.getAttribute("viewBox")) {
        svg.setAttribute("viewBox", "0 0 36 36");
      }
      var acc = 0;
      var html =
        '<circle cx="18" cy="18" r="15.915" fill="none" stroke="currentColor" class="text-high" stroke-width="4"></circle>';
      if (total > 0) {
        keys.forEach(function (k) {
          var n = o.filter(function (r) {
            return r.category === k;
          }).length;
          var pct = (n / total) * 100;
          var label = categoryLabel(k);
          html +=
            '<circle cx="18" cy="18" r="15.915" fill="none" stroke="currentColor" class="text-' +
            CATEGORIES[k].color +
            '" stroke-width="4" stroke-dasharray="' +
            pct.toFixed(2) +
            " " +
            (100 - pct).toFixed(2) +
            '" stroke-dashoffset="' +
            (-acc).toFixed(2) +
            '"><title>' +
            esc(label) +
            ": " +
            n +
            "</title></circle>";
          acc += pct;
        });
      }
      svg.innerHTML = html;
    }

    var legend = $("legend");
    if (legend) {
      legend.innerHTML = keys.length
        ? keys
            .map(function (k) {
              var n = o.filter(function (r) {
                return r.category === k;
              }).length;
              return (
                '<div class="flex items-center justify-between"><span class="flex items-center gap-2"><i class="w-2.5 h-2.5 rounded-sm bg-' +
                CATEGORIES[k].color +
                '"></i>' +
                esc(categoryLabel(k)) +
                '</span><span class="font-semibold text-pri">' +
                n +
                "</span></div>"
              );
            })
            .join("")
        : '<p class="text-sm text-onv">' + esc(msg("noOpenActions")) + "</p>";
    }
  }

  function renderHistory() {
    var list = applied().sort(function (a, b) {
      return new Date(b.appliedAt || 0) - new Date(a.appliedAt || 0);
    });
    var count = $("historyCount");
    if (count) count.textContent = list.length;
    var el = $("history");
    if (!el) return;
    if (!list.length) {
      el.innerHTML =
        '<p class="text-sm text-onv">' + esc(msg("nothingAppliedYet")) + "</p>";
      return;
    }

    el.innerHTML = list
      .map(function (r) {
        var disabled = state.busy[String(r.id)] ? " disabled" : "";
        return (
          '<div class="flex items-center gap-2 p-3 rounded-lg bg-low text-sm">' +
          '<span class="material-symbols-outlined text-sec" aria-hidden="true">check_circle</span>' +
          '<div class="flex-1 min-w-0"><div class="font-semibold text-pri truncate">' +
          esc(r.title) +
          "</div>" +
          '<div class="text-[11px] text-onv">' +
          esc(r.course || "") +
          (r.appliedAt ? " · " + formatDate(r.appliedAt) : "") +
          "</div></div>" +
          '<button type="button" data-undo="' +
          esc(r.id) +
          '"' +
          disabled +
          ' class="px-2 py-1 rounded-lg bg-high text-pri text-xs font-semibold hover:opacity-80 disabled:opacity-50">' +
          esc(lbl("undo")) +
          "</button></div>"
        );
      })
      .join("");
  }

  function renderAll() {
    renderHeader();
    renderKpis();
    renderTabs();
    renderList();
    renderImpact();
    renderDonut();
    renderHistory();
  }

  function act(id, action) {
    var r = byId(id);
    if (!r) return Promise.resolve();

    var local = function () {
      if (action === "apply") {
        r.status = "applied";
        r.appliedAt = new Date().toISOString();
        delete state.selected[r.id];
      } else if (action === "dismiss") {
        r.status = "dismissed";
        delete state.selected[r.id];
      } else if (action === "revert") {
        r.status = "open";
        r.appliedAt = null;
      }
    };

    if (state.demo) {
      local();
      return Promise.resolve();
    }
    return window.api
      .request(CONFIG.base + "/" + encodeURIComponent(id) + "/" + action, {
        method: "POST",
      })
      .then(function (res) {
        local();
        if (res && res.baseline) state.baseline = res.baseline;
      });
  }

  function run(id, action, message) {
    var key = String(id);
    if (state.busy[key]) return;
    state.busy[key] = true;
    renderList();
    renderHistory();

    act(id, action)
      .then(function () {
        notify(message);
        return action === "apply" || action === "revert" ? load(true) : null;
      })
      .catch(function () {
        notify(msg("actionFailed"));
      })
      .finally(function () {
        delete state.busy[key];
        renderAll();
      });
  }

  function applyAllHigh() {
    var targets = open().filter(function (r) {
      return r.priority === "high";
    });
    if (!targets.length) {
      notify(msg("noHighPriority"));
      return;
    }
    var verb = targets.some(isMoveAssessment)
      ? lbl("apply")
      : lbl("markAsDone");
    var confirmText = msg(
      targets.length > 1
        ? "confirmApplyHighPlural"
        : "confirmApplyHighSingular",
      [verb, targets.length],
    );
    if (!window.confirm(confirmText)) {
      return;
    }

    var btn = $("applyAll");
    if (btn) btn.disabled = true;
    var ok = 0;
    var fail = 0;

    targets
      .reduce(function (p, r) {
        return p.then(function () {
          return act(r.id, "apply").then(
            function () {
              ok++;
            },
            function () {
              fail++;
            },
          );
        });
      }, Promise.resolve())
      .then(function () {
        if (fail) {
          notify(msg("someActionsFailed"));
        } else {
          notify(
            msg(
              targets.length > 1
                ? "updatedCountPlural"
                : "updatedCountSingular",
              [ok],
            ),
          );
        }
        return load(true);
      })
      .finally(function () {
        if (btn) btn.disabled = false;
        renderAll();
      });
  }

  function init() {
    var list = $("recList");
    if (list) {
      list.addEventListener("click", function (e) {
        var a = e.target.closest("[data-apply]");
        if (a) {
          var id = a.getAttribute("data-apply");
          var rec = byId(id);
          var doneMsg = isMoveAssessment(rec)
            ? msg("applied")
            : msg("markedDone");
          return run(id, "apply", doneMsg);
        }
        var d = e.target.closest("[data-dismiss]");
        if (d) {
          return run(
            d.getAttribute("data-dismiss"),
            "dismiss",
            msg("dismissed"),
          );
        }
        var rs = e.target.closest("[data-restore]");
        if (rs) {
          return run(
            rs.getAttribute("data-restore"),
            "revert",
            msg("restored"),
          );
        }
      });
      list.addEventListener("change", function (e) {
        var cb = e.target.closest("[data-sel]");
        if (!cb) return;
        var rec = byId(cb.getAttribute("data-sel"));
        if (!rec || !hasActionType(rec)) {
          cb.checked = false;
          return;
        }
        state.selected[rec.id] = cb.checked;
        if (!cb.checked) delete state.selected[rec.id];
        renderKpis();
        renderImpact();
      });
    }

    var tabs = $("recTabs");
    if (tabs) {
      tabs.addEventListener("click", function (e) {
        var t = e.target.closest("[data-tab]");
        if (!t) return;
        state.tab = t.getAttribute("data-tab");
        renderTabs();
        renderList();
      });
    }

    var hist = $("history");
    if (hist) {
      hist.addEventListener("click", function (e) {
        var u = e.target.closest("[data-undo]");
        if (u) run(u.getAttribute("data-undo"), "revert", msg("changeUndone"));
      });
    }

    var f = $("recFilter");
    if (f) f.addEventListener("input", renderList);
    var s = $("recSort");
    if (s) s.addEventListener("change", renderList);

    var all = $("applyAll");
    if (all) all.addEventListener("click", applyAllHigh);
    var exp = $("export");
    if (exp) {
      exp.addEventListener("click", function () {
        window.print();
      });
    }

    window.addEventListener("qa:prefs", function () {
      loadLocales().then(renderAll);
    });

    load(false)
      .then(renderAll)
      .catch(function (err) {
        window.api.showLoadError(err);
      });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
