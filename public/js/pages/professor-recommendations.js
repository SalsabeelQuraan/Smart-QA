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

  var CONFIG = {
    base: "/api/professor/recommendations",
  };

  var CATEGORIES = {
    workload: { label: "Workload", icon: "calendar_view_week", color: "sec" },
    assessment: {
      label: "Assessment",
      icon: "assignment_turned_in",
      color: "emerald-500",
    },
    content: { label: "Content", icon: "co_present", color: "amber-400" },
    clo: { label: "CLO Alignment", icon: "checklist_rtl", color: "violet-500" },
    support: { label: "Student Support", icon: "support_agent", color: "err" },
  };

  var METRICS = [
    {
      key: "peakWorkload",
      label: "Peak workload",
      scale: 100,
      lowerIsBetter: true,
      unit: "",
    },
    {
      key: "overloadWeeks",
      label: "Overloaded weeks",
      scale: 16,
      lowerIsBetter: true,
      unit: "",
    },
    {
      key: "atRisk",
      label: "At-risk students",
      scale: null,
      lowerIsBetter: true,
      unit: "",
    },
    {
      key: "cloCoverage",
      label: "CLO coverage",
      scale: 100,
      lowerIsBetter: false,
      unit: "%",
    },
  ];

  var PRIORITY_RANK = { high: 0, medium: 1, low: 2 };
  var EFFORT_RANK = { low: 0, medium: 1, high: 2 };

  var state = {
    recs: [],
    baseline: {},
    tab: "all",
    selected: {},
    demo: false,
    term: "",
  };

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

  function formatDate(d) {
    var date = new Date(d);
    if (isNaN(date.getTime())) return "";
    return date.toLocaleDateString(
      document.documentElement.lang === "ar" ? "ar" : "en-GB",
      { day: "2-digit", month: "short" },
    );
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
          appliedAt: new Date(Date.now() - 3 * 86400000).toISOString(),
        },
      ],
    };
  }

  function load(keepSelection) {
    return request(CONFIG.base)
      .then(function (d) {
        adopt(d, !!keepSelection);
        state.demo = false;
      })
      .catch(function (err) {
        if (err && err.message === "unauthorized") throw err;
        if (!(window.api && window.api.demoEnabled())) throw err;
        adopt(sampleData(), !!keepSelection);
        state.demo = true;
        notify("Demo mode: server not reachable.");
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
        if (state.tab === "dismissed")
          return (
            !q || (r.title + " " + r.description).toLowerCase().indexOf(q) >= 0
          );
        if (state.tab !== "all" && r.category !== state.tab) return false;
        if (
          q &&
          (r.title + " " + r.description + " " + (r.course || ""))
            .toLowerCase()
            .indexOf(q) < 0
        )
          return false;
        return true;
      },
    );

    list.sort(function (a, b) {
      if (sort === "impact") return b.impact - a.impact;
      if (sort === "effort")
        return (
          EFFORT_RANK[a.effort] - EFFORT_RANK[b.effort] || b.impact - a.impact
        );
      return (
        PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
        b.impact - a.impact
      );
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
      after[m.key] = Number(base[m.key]) || 0;
    });

    selectedActionRecs().forEach(function (r) {
      if (!r.effect) return;
      METRICS.forEach(function (m) {
        if (r.effect[m.key] != null) after[m.key] += Number(r.effect[m.key]);
      });
    });

    METRICS.forEach(function (m) {
      var max = m.scale || Math.max(Number(base[m.key]) || 0, 1);
      after[m.key] = window.qa.clamp(Math.round(after[m.key]), 0, max);
    });
    return after;
  }

  function renderHeader() {
    var meta = $("meta");
    if (meta)
      meta.textContent = [
        state.term,
        open().length + " open actions",
        applied().length + " applied",
      ]
        .filter(Boolean)
        .join(" · ");
    var btn = $("applyAll");
    if (btn) {
      var highTargets = open().filter(function (r) {
        return r.priority === "high";
      });
      var hasMoveHigh = highTargets.some(isMoveAssessment);
      btn.disabled = !highTargets.length;
      btn.textContent = hasMoveHigh
        ? "Apply All High Priority"
        : "Mark All High Priority as done";
    }
  }

  function renderKpis() {
    var el = $("kpis");
    if (!el) return;
    var o = open();
    var high = o.filter(function (r) {
      return r.priority === "high";
    }).length;
    var base = Number(state.baseline.peakWorkload) || 0;
    var after = projected().peakWorkload;
    var drop = selectedActionRecs().length ? Math.max(0, base - after) : 0;
    var avgImpact = o.length
      ? Math.round(
          o.reduce(function (s, r) {
            return s + r.impact;
          }, 0) / o.length,
        )
      : 0;

    el.innerHTML =
      kpi(
        "lightbulb",
        "Open actions",
        o.length,
        "Waiting for your decision",
        "",
      ) +
      kpi(
        "priority_high",
        "High priority",
        high,
        "Recommended first",
        high ? "bad" : "good",
      ) +
      kpi(
        "trending_down",
        "Peak workload drop",
        drop ? "−" + drop : "0",
        selectedActionRecs().length
          ? "From selected automated actions"
          : "Only for automated actions",
        drop ? "good" : "",
      ) +
      kpi("bolt", "Avg. impact", avgImpact, "Score out of 100", "");
  }

  function renderTabs() {
    var el = $("recTabs");
    if (!el) return;
    var o = open();
    var tabs = [{ key: "all", label: "All", count: o.length }]
      .concat(
        Object.keys(CATEGORIES).map(function (k) {
          return {
            key: k,
            label: CATEGORIES[k].label,
            count: o.filter(function (r) {
              return r.category === k;
            }).length,
          };
        }),
      )
      .concat([
        { key: "dismissed", label: "Dismissed", count: dismissed().length },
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
        (open().length
          ? "No recommendations match your filters."
          : "All recommendations are handled. Great work!") +
        "</div>";
    } else {
      var prioCls = {
        high: "bg-errc text-err",
        medium: "bg-amber-100 text-amber-900",
        low: "bg-high text-onv",
      };
      var prioBorder = {
        high: "border-err",
        medium: "border-amber-400",
        low: "border-out",
      };
      var effortLabel = {
        low: "Low effort",
        medium: "Medium effort",
        high: "High effort",
      };

      el.innerHTML = list
        .map(function (r) {
          var cat = CATEGORIES[r.category] || {
            label: r.category,
            icon: "lightbulb",
          };
          var hasAct = hasActionType(r);
          var checked = hasAct && state.selected[r.id] ? " checked" : "";
          var actionLabel = isMoveAssessment(r) ? "Apply" : "Mark as done";

          return (
            '<article class="p-4 rounded-xl bg-low border-s-4 ' +
            (prioBorder[r.priority] || "border-out") +
            ' flex flex-col gap-3">' +
            '<div class="flex items-start gap-3">' +
            (hasAct
              ? '<input type="checkbox" data-sel="' +
                esc(r.id) +
                '" class="w-4 h-4 mt-1 accent-[rgb(var(--sec))]" aria-label="Include in projected impact"' +
                checked +
                "/>"
              : "") +
            '<div class="flex-1 min-w-0"><div class="flex flex-wrap items-center gap-2">' +
            '<span class="material-symbols-outlined text-sec">' +
            cat.icon +
            "</span>" +
            '<h3 class="font-semibold text-pri">' +
            esc(r.title) +
            "</h3></div>" +
            '<p class="text-sm text-onv mt-1">' +
            esc(r.description) +
            "</p></div>" +
            '<div class="text-end shrink-0"><div class="text-2xl font-bold text-pri leading-none">' +
            esc(r.impact) +
            '</div><div class="text-[10px] uppercase text-onv">Impact</div></div></div>' +
            '<div class="flex flex-wrap items-center justify-between gap-2"><div class="flex flex-wrap gap-1.5">' +
            chip(
              (r.priority || "").charAt(0).toUpperCase() +
                (r.priority || "").slice(1) +
                " priority",
              prioCls[r.priority] || "bg-high text-onv",
            ) +
            chip(cat.label, "bg-high text-onv") +
            (r.course ? chip(r.course, "bg-high text-onv") : "") +
            chip(effortLabel[r.effort] || r.effort, "bg-high text-onv") +
            "</div>" +
            (state.tab === "dismissed"
              ? '<div class="flex gap-2"><button data-restore="' +
                esc(r.id) +
                '" class="px-3 py-1.5 rounded-lg bg-pri text-onpri text-sm font-semibold hover:opacity-90">Restore</button></div>'
              : '<div class="flex gap-2">' +
                '<button data-dismiss="' +
                esc(r.id) +
                '" class="px-3 py-1.5 rounded-lg bg-high text-pri text-sm font-semibold hover:opacity-80">Dismiss</button>' +
                '<button data-apply="' +
                esc(r.id) +
                '" class="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-pri text-onpri text-sm font-semibold hover:opacity-90"><span class="material-symbols-outlined" style="font-size:18px">check</span>' +
                esc(actionLabel) +
                "</button>" +
                "</div>") +
            "</div></article>"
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
        open().length +
        " open recommendations";
  }

  function renderImpact() {
    var el = $("impactBars");
    if (!el) return;
    var activeRecs = selectedActionRecs();
    var section =
      el.closest("section, .card, [data-projected-impact]") || el.parentElement;

    if (!activeRecs.length) {
      if (section && section.style) section.style.display = "none";
      return;
    }

    if (section && section.style) section.style.display = "";

    var after = projected();
    var base = state.baseline || {};

    el.innerHTML = METRICS.map(function (m) {
      var b = Number(base[m.key]) || 0;
      var a = after[m.key];
      var scale = m.scale || Math.max(b, 1);
      var better = m.lowerIsBetter ? a < b : a > b;
      var worse = m.lowerIsBetter ? a > b : a < b;
      var bar = better ? "bg-emerald-500" : worse ? "bg-err" : "bg-sec";
      return (
        '<div><div class="flex justify-between text-xs font-semibold mb-1"><span class="text-pri">' +
        m.label +
        '</span><span class="' +
        (better ? "text-emerald-600" : "text-onv") +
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
      var acc = 0;
      var html =
        '<circle cx="18" cy="18" r="15.915" fill="none" stroke="currentColor" class="text-high" stroke-width="4"></circle>';
      keys.forEach(function (k) {
        var n = o.filter(function (r) {
          return r.category === k;
        }).length;
        var pct = (n / total) * 100;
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
          esc(CATEGORIES[k].label) +
          ": " +
          n +
          "</title></circle>";
        acc += pct;
      });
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
                esc(CATEGORIES[k].label) +
                '</span><span class="font-semibold text-pri">' +
                n +
                "</span></div>"
              );
            })
            .join("")
        : '<p class="text-sm text-onv">No open actions.</p>';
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
      el.innerHTML = '<p class="text-sm text-onv">Nothing applied yet.</p>';
      return;
    }

    el.innerHTML = list
      .map(function (r) {
        return (
          '<div class="flex items-center gap-2 p-3 rounded-lg bg-low text-sm">' +
          '<span class="material-symbols-outlined text-emerald-600">check_circle</span>' +
          '<div class="flex-1 min-w-0"><div class="font-semibold text-pri truncate">' +
          esc(r.title) +
          "</div>" +
          '<div class="text-[11px] text-onv">' +
          esc(r.course || "") +
          (r.appliedAt ? " · " + formatDate(r.appliedAt) : "") +
          "</div></div>" +
          '<button data-undo="' +
          esc(r.id) +
          '" class="px-2 py-1 rounded-lg bg-high text-pri text-xs font-semibold hover:opacity-80">Undo</button></div>'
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
    return request(CONFIG.base + "/" + encodeURIComponent(id) + "/" + action, {
      method: "POST",
    }).then(function (res) {
      local();
      if (res && res.baseline) state.baseline = res.baseline;
    });
  }

  function run(id, action, message) {
    act(id, action)
      .then(function () {
        notify(message);
        return action === "apply" || action === "revert" ? load(true) : null;
      })
      .catch(function () {
        notify("Action failed. Please try again.");
      })
      .then(renderAll);
  }

  function applyAllHigh() {
    var targets = open().filter(function (r) {
      return r.priority === "high";
    });
    if (!targets.length) {
      notify("No high-priority recommendations.");
      return;
    }
    var verb = targets.some(isMoveAssessment) ? "Apply" : "Mark as done";
    if (
      !window.confirm(
        verb +
          " " +
          targets.length +
          " high-priority recommendation" +
          (targets.length > 1 ? "s" : "") +
          "?",
      )
    )
      return;

    var btn = $("applyAll");
    if (btn) btn.disabled = true;
    targets
      .reduce(function (p, r) {
        return p.then(function () {
          return act(r.id, "apply");
        });
      }, Promise.resolve())
      .then(function () {
        notify(
          targets.length +
            " recommendation" +
            (targets.length > 1 ? "s" : "") +
            " updated.",
        );
        return load(true);
      })
      .catch(function () {
        notify("Some actions failed. Please try again.");
      })
      .then(renderAll);
  }

  function init() {
    var list = $("recList");
    if (list) {
      list.addEventListener("click", function (e) {
        var a = e.target.closest("[data-apply]");
        if (a) {
          var rec = byId(a.getAttribute("data-apply"));
          var msg = isMoveAssessment(rec)
            ? "Recommendation applied."
            : "Marked as done.";
          return run(a.getAttribute("data-apply"), "apply", msg);
        }
        var d = e.target.closest("[data-dismiss]");
        if (d)
          return run(
            d.getAttribute("data-dismiss"),
            "dismiss",
            "Recommendation dismissed.",
          );
        var rs = e.target.closest("[data-restore]");
        if (rs)
          return run(
            rs.getAttribute("data-restore"),
            "revert",
            "Recommendation restored.",
          );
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
    if (tabs)
      tabs.addEventListener("click", function (e) {
        var t = e.target.closest("[data-tab]");
        if (!t) return;
        state.tab = t.getAttribute("data-tab");
        renderTabs();
        renderList();
      });

    var hist = $("history");
    if (hist)
      hist.addEventListener("click", function (e) {
        var u = e.target.closest("[data-undo]");
        if (u) run(u.getAttribute("data-undo"), "revert", "Change undone.");
      });

    var f = $("recFilter");
    if (f) f.addEventListener("input", renderList);
    var s = $("recSort");
    if (s) s.addEventListener("change", renderList);

    var all = $("applyAll");
    if (all) all.addEventListener("click", applyAllHigh);
    var exp = $("export");
    if (exp)
      exp.addEventListener("click", function () {
        window.print();
      });

    load(false)
      .then(renderAll)
      .catch(function (err) {
        window.api.showLoadError(err);
      });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
