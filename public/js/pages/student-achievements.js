/* Smart QA - public/js/pages/student-achievements.js
   Student achievements: level & XP bar, KPIs, badge library (category tabs, search, status
   filter), 16-week study streak grid, next goal, recent achievements, points by category
   (donut) and leaderboard.

   Matches student/achievements.html (IDs: levelBadge, meta, levelName, levelXp, levelBar,
   levelHint, kpis, badgeSummary, badgeFilter, badgeStatus, badgeTabs, badgeGrid, tfoot,
   streakGrid, streakStats, nextGoal, recentCount, recent, donut, pointsTotal, legend,
   leaderboard).

     GET /api/student/achievements -> {
       term?, xp?, rank?, totalStudents?,
       badges: [{ id, name, description, category ('academic'|'planning'|'consistency'|'community'),
                  icon, points, current, target, earnedAt? }],
       streak: [16 weeks x 7 days]  (0 = none, 1 = some, 2 = active, null = future),
       leaderboard: [{ name, points, you? }]
     }
   Badge status is computed here: earned (current >= target or earnedAt), progress (current > 0),
   otherwise locked. If the server is unreachable the page runs in demo mode with sample data.
*/
(function () {
  "use strict";

  var CONFIG = {
    endpoint: "/api/student/achievements",
    userKey: "qa-user",
    langKey: "qa-lang",
    weeks: 16,
    useSampleOnError: !!(window.api && window.api.demoEnabled()),
  };

  var LEVELS = [
    { name: "Novice", min: 0 },
    { name: "Learner", min: 200 },
    { name: "Scholar", min: 500 },
    { name: "Achiever", min: 900 },
    { name: "Expert", min: 1200 },
    { name: "Master", min: 1800 },
  ];

  var CATEGORIES = {
    academic: {
      key: "achievements.catAcademic",
      fallback: "Academic",
      color: "sec",
    },
    planning: {
      key: "achievements.catPlanning",
      fallback: "Planning",
      color: "emerald-500",
    },
    consistency: {
      key: "achievements.catConsistency",
      fallback: "Consistency",
      color: "amber-400",
    },
    community: {
      key: "achievements.catCommunity",
      fallback: "Community",
      color: "violet-500",
    },
  };

  var DAY_KEYS = [
    { key: "achievements.daySun", fallback: "Sun" },
    { key: "achievements.dayMon", fallback: "Mon" },
    { key: "achievements.dayTue", fallback: "Tue" },
    { key: "achievements.dayWed", fallback: "Wed" },
    { key: "achievements.dayThu", fallback: "Thu" },
    { key: "achievements.dayFri", fallback: "Fri" },
    { key: "achievements.daySat", fallback: "Sat" },
  ];

  var i18n = null;
  var prefsSeq = 0;
  var state = { data: null, tab: "all", demo: false };

  function $(id) {
    return document.getElementById(id);
  }

  var esc = window.qa.esc;
  var notify = window.qa.notify;
  var kpi = window.qa.kpi;
  var read = window.qaStore.read;
  var sum = window.qa.sum;

  function t(key, params) {
    if (!i18n || typeof i18n.t !== "function") return key;
    return i18n.t(key, params);
  }

  function categoryLabel(catKey) {
    var cfg = CATEGORIES[catKey];
    if (!cfg) return catKey;
    var val = t(cfg.key);
    return val !== cfg.key ? val : cfg.fallback;
  }

  function dayLabel(index) {
    var d = DAY_KEYS[index];
    if (!d) return "";
    var val = t(d.key);
    return val !== d.key ? val : d.fallback;
  }

  function currentUser() {
    var raw = read(CONFIG.userKey) || read(CONFIG.userKey, sessionStorage);
    if (!raw) return {};
    try {
      return JSON.parse(raw) || {};
    } catch (e) {
      return {};
    }
  }

  function formatDate(d) {
    var date = new Date(d);
    if (isNaN(date.getTime())) return "";
    return date.toLocaleDateString(
      document.documentElement.lang === "ar" ? "ar" : "en-GB",
      { day: "2-digit", month: "short" },
    );
  }

  function sampleData() {
    var rand = window.qa.rng(21);
    var currentWeek = 11;
    var streak = [];
    for (var w = 0; w < CONFIG.weeks; w++) {
      var row = [];
      for (var d = 0; d < 7; d++) {
        if (w > currentWeek || (w === currentWeek && d > 2)) {
          row.push(null);
          continue;
        }
        var r = rand();
        row.push(d === 5 ? (r > 0.7 ? 1 : 0) : r > 0.75 ? 0 : r > 0.4 ? 2 : 1);
      }
      streak.push(row);
    }
    function ago(n) {
      return new Date(Date.now() - n * 86400000).toISOString();
    }

    return {
      term: "Fall 2026",
      badges: [
        {
          id: 1,
          name: "First Steps",
          description: "Complete your first study session.",
          category: "consistency",
          icon: "directions_walk",
          points: 50,
          current: 1,
          target: 1,
          earnedAt: ago(70),
        },
        {
          id: 2,
          name: "Planner Pro",
          description: "Plan 10 study sessions in the planner.",
          category: "planning",
          icon: "event_note",
          points: 100,
          current: 10,
          target: 10,
          earnedAt: ago(41),
        },
        {
          id: 3,
          name: "Week Warrior",
          description: "Study 7 days in a row.",
          category: "consistency",
          icon: "local_fire_department",
          points: 150,
          current: 7,
          target: 7,
          earnedAt: ago(25),
        },
        {
          id: 4,
          name: "Top Scorer",
          description: "Score 90% or higher on an exam.",
          category: "academic",
          icon: "emoji_events",
          points: 200,
          current: 1,
          target: 1,
          earnedAt: ago(12),
        },
        {
          id: 5,
          name: "Early Bird",
          description: "Submit 5 assignments before the deadline.",
          category: "planning",
          icon: "alarm_on",
          points: 120,
          current: 5,
          target: 5,
          earnedAt: ago(5),
        },
        {
          id: 6,
          name: "Month Master",
          description: "Keep a 30-day study streak.",
          category: "consistency",
          icon: "calendar_month",
          points: 300,
          current: 18,
          target: 30,
        },
        {
          id: 7,
          name: "Straight A",
          description: "Reach 90% in three courses at once.",
          category: "academic",
          icon: "grade",
          points: 250,
          current: 2,
          target: 3,
        },
        {
          id: 8,
          name: "Focus Master",
          description: "Complete 50 focus-timer sessions.",
          category: "planning",
          icon: "timer",
          points: 180,
          current: 34,
          target: 50,
        },
        {
          id: 9,
          name: "Comeback Kid",
          description: "Raise a course grade by 10 points.",
          category: "academic",
          icon: "trending_up",
          points: 160,
          current: 6,
          target: 10,
        },
        {
          id: 10,
          name: "Study Buddy",
          description: "Share a resource with a classmate.",
          category: "community",
          icon: "group",
          points: 80,
          current: 0,
          target: 1,
        },
        {
          id: 11,
          name: "Outcome Hunter",
          description: "Reach 80% on every learning outcome in a course.",
          category: "academic",
          icon: "checklist_rtl",
          points: 220,
          current: 0,
          target: 6,
        },
        {
          id: 12,
          name: "Helping Hand",
          description: "Answer 5 questions from classmates.",
          category: "community",
          icon: "volunteer_activism",
          points: 120,
          current: 0,
          target: 5,
        },
      ],
      streak: streak,
      leaderboard: [
        { name: "Lina H.", points: 1120 },
        { name: "Omar N.", points: 1040 },
        { name: "You", points: 0, you: true },
        { name: "Sara M.", points: 780 },
        { name: "Yousef B.", points: 640 },
      ],
    };
  }

  function normalize(raw) {
    raw = raw || {};
    var badges = (raw.badges || []).map(function (b) {
      var target = Number(b.target);
      return {
        id: b.id,
        name: b.name || "",
        description: b.description || "",
        category: b.category || "academic",
        icon: b.icon || "military_tech",
        points: Math.max(0, Number(b.points) || 0),
        current: Math.max(
          0,
          Number(b.current != null ? b.current : b.progress) || 0,
        ),
        target: !isNaN(target) && target > 0 ? target : 1,
        earnedAt: b.earnedAt || null,
      };
    });
    var rankNum =
      raw.rank != null && !isNaN(Number(raw.rank)) && Number(raw.rank) > 0
        ? Number(raw.rank)
        : null;
    var totalNum =
      raw.totalStudents != null &&
      !isNaN(Number(raw.totalStudents)) &&
      Number(raw.totalStudents) > 0
        ? Number(raw.totalStudents)
        : null;
    return {
      term: raw.term || "",
      badges: badges,
      streak: Array.isArray(raw.streak) ? raw.streak : [],
      leaderboard: (raw.leaderboard || []).map(function (l) {
        return {
          name: l.name || "",
          points: Number(l.points) || 0,
          you: !!l.you,
        };
      }),
      xp: raw.xp != null && !isNaN(Number(raw.xp)) ? Number(raw.xp) : null,
      rank: rankNum,
      totalStudents: totalNum,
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
        if (!state.demo) notify(t("achievements.demoMode"));
        state.demo = true;
        return normalize(sampleData());
      });
  }

  function statusOf(b) {
    if (b.earnedAt || b.current >= b.target) return "earned";
    if (b.current > 0) return "progress";
    return "locked";
  }

  function pctOf(b) {
    var target = Math.max(1, Number(b.target) || 1);
    var current = Math.max(0, Number(b.current) || 0);
    return window.qa.clamp(Math.round((current / target) * 100), 0, 100);
  }

  function earned() {
    return state.data.badges.filter(function (b) {
      return statusOf(b) === "earned";
    });
  }

  function totalXp() {
    var computed = sum(
      earned().map(function (b) {
        return b.points;
      }),
    );
    return state.data.xp != null ? state.data.xp : computed;
  }

  function levelInfo(xp) {
    var idx = 0;
    LEVELS.forEach(function (l, i) {
      if (xp >= l.min) idx = i;
    });
    var cur = LEVELS[idx];
    var next = LEVELS[idx + 1] || null;
    var pct = next
      ? window.qa.clamp(
          Math.round(((xp - cur.min) / (next.min - cur.min)) * 100),
          0,
          100,
        )
      : 100;
    return { index: idx, level: idx + 1, cur: cur, next: next, pct: pct };
  }

  function flatDays() {
    var out = [];
    (state.data.streak || []).forEach(function (week) {
      (week || []).forEach(function (v) {
        out.push(v);
      });
    });
    return out.filter(function (v) {
      return v != null;
    });
  }

  function streakStats() {
    var days = flatDays();
    var best = 0,
      run = 0,
      active = 0;
    days.forEach(function (v) {
      if (v > 0) {
        run++;
        active++;
        best = Math.max(best, run);
      } else {
        run = 0;
      }
    });
    var current = 0;
    for (var i = days.length - 1; i >= 0; i--) {
      if (days[i] > 0) current++;
      else if (i === days.length - 1) continue;
      else break;
    }
    return { current: current, best: best, active: active, total: days.length };
  }

  function leaderboardRows() {
    var xp = totalXp();
    var youName = t("achievements.defaultYou");
    var rows = state.data.leaderboard.map(function (l) {
      return l.you ? { name: l.name || youName, points: xp, you: true } : l;
    });
    if (
      !rows.some(function (r) {
        return r.you;
      })
    ) {
      rows.push({ name: youName, points: xp, you: true });
    }
    return rows.sort(function (a, b) {
      return b.points - a.points;
    });
  }

  function renderLevel() {
    document.title = t("achievements.pageTitle");
    var xp = totalXp();
    var info = levelInfo(xp);

    var badge = $("levelBadge");
    if (badge) badge.textContent = info.level;
    var name = $("levelName");
    if (name) {
      name.textContent = t("achievements.levelPrefix", {
        level: info.level,
        name: info.cur.name,
      });
    }
    var lx = $("levelXp");
    if (lx) {
      lx.textContent = info.next
        ? t("achievements.xpProgress", { xp: xp, nextMin: info.next.min })
        : t("achievements.xpOnly", { xp: xp });
    }
    var bar = $("levelBar");
    if (bar) bar.style.width = info.pct + "%";
    var hint = $("levelHint");
    if (hint) {
      hint.textContent = info.next
        ? t("achievements.xpToNext", {
            remaining: info.next.min - xp,
            nextName: info.next.name,
          })
        : t("achievements.maxLevel");
    }

    var meta = $("meta");
    if (meta) {
      var user = currentUser();
      var e = earned().length;
      meta.textContent = [
        user.name,
        state.data.term,
        t("achievements.metaEarned", {
          count: e,
          total: state.data.badges.length,
        }),
      ]
        .filter(Boolean)
        .join(" · ");
    }
  }

  function renderKpis() {
    var el = $("kpis");
    if (!el) return;
    var badges = state.data.badges;
    var e = earned().length;
    var inProg = badges.filter(function (b) {
      return statusOf(b) === "progress";
    }).length;
    var s = streakStats();
    var xp = totalXp();
    var lbRows = leaderboardRows();
    var idx = lbRows.findIndex(function (r) {
      return r.you;
    });
    var computedRank = idx >= 0 ? idx + 1 : lbRows.length;
    var rankVal = state.data.rank != null ? state.data.rank : computedRank;
    var totalVal =
      state.data.totalStudents != null
        ? state.data.totalStudents
        : lbRows.length;

    el.innerHTML =
      kpi(
        "military_tech",
        t("achievements.kpiBadgesTitle"),
        e + "/" + badges.length,
        t("achievements.kpiBadgesSub", { count: inProg }),
        e ? "good" : "",
      ) +
      kpi(
        "bolt",
        t("achievements.kpiXpTitle"),
        xp,
        t("achievements.kpiXpSub", { level: levelInfo(xp).level }),
        "",
      ) +
      kpi(
        "local_fire_department",
        t("achievements.kpiStreakTitle"),
        t("achievements.kpiStreakVal", { days: s.current }),
        t("achievements.kpiStreakSub", { days: s.best }),
        s.current >= 7 ? "good" : "",
      ) +
      kpi(
        "leaderboard",
        t("achievements.kpiRankTitle"),
        "#" + rankVal,
        t("achievements.kpiRankSub", { total: totalVal }),
        "",
      );
  }

  function renderTabs() {
    var el = $("badgeTabs");
    if (!el) return;
    var badges = state.data.badges;
    var tabs = [
      {
        key: "all",
        label: t("achievements.tabAll"),
        count: badges.length,
      },
    ].concat(
      Object.keys(CATEGORIES).map(function (k) {
        return {
          key: k,
          label: categoryLabel(k),
          count: badges.filter(function (b) {
            return b.category === k;
          }).length,
        };
      }),
    );
    el.innerHTML = tabs
      .map(function (tabItem) {
        var active = state.tab === tabItem.key;
        return (
          '<button type="button" data-tab="' +
          tabItem.key +
          '" aria-pressed="' +
          (active ? "true" : "false") +
          '" class="px-3 py-1.5 rounded-lg text-sm font-semibold ' +
          (active ? "bg-pri text-onpri" : "bg-low text-onv hover:bg-high") +
          '">' +
          esc(tabItem.label) +
          ' <span class="text-[11px] opacity-75">' +
          tabItem.count +
          "</span></button>"
        );
      })
      .join("");
  }

  function filteredBadges() {
    var q = ($("badgeFilter") ? $("badgeFilter").value : "")
      .trim()
      .toLowerCase();
    var st = $("badgeStatus") ? $("badgeStatus").value : "";
    var order = { earned: 0, progress: 1, locked: 2 };
    return state.data.badges
      .filter(function (b) {
        if (state.tab !== "all" && b.category !== state.tab) return false;
        if (st && statusOf(b) !== st) return false;
        if (q && (b.name + " " + b.description).toLowerCase().indexOf(q) < 0)
          return false;
        return true;
      })
      .sort(function (a, b) {
        return order[statusOf(a)] - order[statusOf(b)] || pctOf(b) - pctOf(a);
      });
  }

  function renderBadges() {
    var grid = $("badgeGrid");
    if (!grid) return;
    var list = filteredBadges();

    if (!list.length) {
      grid.innerHTML =
        '<div class="col-span-full p-8 text-center text-onv text-sm">' +
        esc(t("achievements.noBadgesMatch")) +
        "</div>";
    } else {
      grid.innerHTML = list
        .map(function (b) {
          var st = statusOf(b);
          var pct = pctOf(b);
          var iconBox =
            st === "earned" ? "bg-sec text-onpri" : "bg-high text-onv";
          var bar = st === "earned" ? "bg-emerald-500" : "bg-sec";
          var chip =
            st === "earned"
              ? '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-100 text-emerald-900">' +
                esc(t("achievements.statusEarned")) +
                "</span>"
              : st === "progress"
                ? '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-100 text-amber-900">' +
                  pct +
                  "%</span>"
                : '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-high text-onv">' +
                  esc(t("achievements.statusLocked")) +
                  "</span>";
          return (
            '<button type="button" data-badge="' +
            esc(b.id) +
            '" class="text-start p-4 rounded-xl bg-low hover:bg-high flex flex-col gap-2 transition-colors' +
            (st === "locked" ? " opacity-70" : "") +
            '">' +
            '<div class="flex items-start justify-between gap-2">' +
            '<span class="w-11 h-11 rounded-xl flex items-center justify-center ' +
            iconBox +
            '"><span class="material-symbols-outlined">' +
            (st === "locked" ? "lock" : esc(b.icon)) +
            "</span></span>" +
            chip +
            "</div>" +
            '<div class="font-semibold text-pri">' +
            esc(b.name) +
            "</div>" +
            '<p class="text-xs text-onv">' +
            esc(b.description) +
            "</p>" +
            '<div class="h-1.5 rounded-full bg-high overflow-hidden"><div class="h-full rounded-full ' +
            bar +
            '" style="width:' +
            pct +
            '%"></div></div>' +
            '<div class="flex justify-between text-[11px] text-onv"><span>' +
            esc(Math.min(b.current, b.target)) +
            " / " +
            esc(b.target) +
            "</span>" +
            '<span class="font-semibold text-pri">' +
            esc(t("achievements.xpBonus", { points: b.points })) +
            "</span></div></button>"
          );
        })
        .join("");
    }

    var foot = $("tfoot");
    if (foot) {
      foot.textContent = t("achievements.showingBadges", {
        shown: list.length,
        total: state.data.badges.length,
      });
    }
    var summaryEl = $("badgeSummary");
    if (summaryEl) {
      var progCount = state.data.badges.filter(function (b) {
        return statusOf(b) === "progress";
      }).length;
      summaryEl.textContent = t("achievements.badgeSummary", {
        earned: earned().length,
        progress: progCount,
      });
    }
  }

  function renderStreak() {
    var el = $("streakGrid");
    if (el) {
      var weeks = state.data.streak || [];
      var weekCols = Math.max(1, CONFIG.weeks, weeks.length);
      var html = "<div></div>";
      for (var w = 1; w <= weekCols; w++) {
        html += '<div class="font-semibold text-onv">W' + w + "</div>";
      }

      for (var d = 0; d < 7; d++) {
        var dName = dayLabel(d);
        html +=
          '<div class="text-start font-semibold text-onv flex items-center">' +
          esc(dName) +
          "</div>";
        for (var i = 0; i < weekCols; i++) {
          var wk = Array.isArray(weeks[i]) ? weeks[i] : null;
          var v = wk && d < wk.length ? wk[d] : null;
          var cls =
            v == null
              ? "bg-low opacity-40"
              : v === 2
                ? "bg-sec"
                : v === 1
                  ? "bg-sec/30"
                  : "bg-high";
          var statusText =
            v == null
              ? t("achievements.streakUpcoming")
              : v === 2
                ? t("achievements.streakActive")
                : v === 1
                  ? t("achievements.streakSome")
                  : t("achievements.streakNone");
          html +=
            '<div class="h-5 rounded-sm ' +
            cls +
            '" title="' +
            esc(
              t("achievements.streakCellTitle", {
                week: i + 1,
                day: dName,
                status: statusText,
              }),
            ) +
            '"></div>';
        }
      }
      el.style.gridTemplateColumns = "40px repeat(" + weekCols + ",1fr)";
      el.innerHTML = html;
    }

    var stats = $("streakStats");
    if (stats) {
      var s = streakStats();
      var rate = s.total ? Math.round((s.active / s.total) * 100) : 0;
      stats.innerHTML = [
        [
          t("achievements.statCurrentStreak"),
          t("achievements.daysCount", { days: s.current }),
        ],
        [
          t("achievements.statLongestStreak"),
          t("achievements.daysCount", { days: s.best }),
        ],
        [
          t("achievements.statActiveDays"),
          t("achievements.activeDaysVal", { days: s.active, rate: rate }),
        ],
      ]
        .map(function (x) {
          return (
            '<div class="p-3 rounded-lg bg-low"><div class="text-[11px] uppercase text-onv font-semibold">' +
            esc(x[0]) +
            '</div><div class="text-lg font-bold text-pri">' +
            esc(x[1]) +
            "</div></div>"
          );
        })
        .join("");
    }
  }

  function renderNextGoal() {
    var el = $("nextGoal");
    if (!el) return;
    var open = state.data.badges
      .filter(function (b) {
        return statusOf(b) === "progress";
      })
      .sort(function (a, b) {
        return pctOf(b) - pctOf(a);
      });
    var goal =
      open[0] ||
      state.data.badges.filter(function (b) {
        return statusOf(b) === "locked";
      })[0];

    if (!goal) {
      el.innerHTML =
        '<div class="flex justify-between text-[11px]"><span class="px-2 py-0.5 rounded-full bg-white/15 font-semibold">' +
        esc(t("achievements.nextGoalTag")) +
        '</span><span class="material-symbols-outlined">emoji_events</span></div>' +
        '<div class="text-lg font-semibold">' +
        esc(t("achievements.allEarnedTitle")) +
        "</div>" +
        '<p class="text-sm text-slate-300">' +
        esc(t("achievements.allEarnedBody")) +
        "</p>";
      return;
    }
    var pct = pctOf(goal);
    var left = Math.max(goal.target - goal.current, 0);
    el.innerHTML =
      '<div class="flex justify-between text-[11px]"><span class="px-2 py-0.5 rounded-full bg-white/15 font-semibold">' +
      esc(t("achievements.nextGoalTag")) +
      '</span><span class="material-symbols-outlined">' +
      esc(goal.icon) +
      "</span></div>" +
      '<div class="text-lg font-semibold">' +
      esc(goal.name) +
      "</div>" +
      '<p class="text-sm text-slate-300">' +
      esc(goal.description) +
      "</p>" +
      '<div class="h-2 rounded-full bg-white/15 overflow-hidden"><div class="h-full rounded-full bg-blue-500" style="width:' +
      pct +
      '%"></div></div>' +
      '<div class="flex justify-between text-xs text-slate-300"><span>' +
      esc(t("achievements.leftToGo", { left: left })) +
      "</span><span>" +
      esc(t("achievements.xpBonus", { points: goal.points })) +
      "</span></div>" +
      '<a href="planner.html" class="self-start px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-sm font-semibold">' +
      esc(t("achievements.openPlanner")) +
      "</a>";
  }

  function renderRecent() {
    var list = earned()
      .filter(function (b) {
        return b.earnedAt;
      })
      .sort(function (a, b) {
        return new Date(b.earnedAt) - new Date(a.earnedAt);
      })
      .slice(0, 5);
    var count = $("recentCount");
    if (count) count.textContent = list.length;
    var el = $("recent");
    if (!el) return;
    if (!list.length) {
      el.innerHTML =
        '<p class="text-sm text-onv">' +
        esc(t("achievements.noRecent")) +
        "</p>";
      return;
    }

    el.innerHTML = list
      .map(function (b) {
        return (
          '<div class="flex items-center gap-2 p-3 rounded-lg bg-low text-sm">' +
          '<span class="w-9 h-9 rounded-lg bg-sec text-onpri flex items-center justify-center"><span class="material-symbols-outlined">' +
          esc(b.icon) +
          "</span></span>" +
          '<div class="flex-1 min-w-0"><div class="font-semibold text-pri truncate">' +
          esc(b.name) +
          "</div>" +
          '<div class="text-[11px] text-onv">' +
          esc(formatDate(b.earnedAt)) +
          "</div></div>" +
          '<span class="text-xs font-bold text-emerald-600">+' +
          esc(b.points) +
          "</span></div>"
        );
      })
      .join("");
  }

  function renderDonut() {
    var keys = Object.keys(CATEGORIES);
    var items = keys
      .map(function (k) {
        var pts = sum(
          earned()
            .filter(function (b) {
              return b.category === k;
            })
            .map(function (b) {
              return b.points;
            }),
        );
        return { key: k, points: pts };
      })
      .filter(function (x) {
        return x.points > 0;
      });
    var total = sum(
      items.map(function (x) {
        return x.points;
      }),
    );

    var pt = $("pointsTotal");
    if (pt) pt.textContent = total;

    window.qa.donut(
      $("donut"),
      items.map(function (x) {
        var label = categoryLabel(x.key);
        return {
          value: x.points,
          color: CATEGORIES[x.key].color,
          title: label + ": " + x.points,
        };
      }),
    );

    var legend = $("legend");
    if (!legend) return;
    legend.innerHTML = items.length
      ? items
          .map(function (x) {
            return (
              '<div class="flex items-center justify-between"><span class="flex items-center gap-2"><i class="w-2.5 h-2.5 rounded-sm bg-' +
              CATEGORIES[x.key].color +
              '"></i>' +
              esc(categoryLabel(x.key)) +
              '</span><span class="font-semibold text-pri">' +
              x.points +
              "</span></div>"
            );
          })
          .join("")
      : '<p class="text-sm text-onv">' +
        esc(t("achievements.noPointsLegend")) +
        "</p>";
  }

  function renderLeaderboard() {
    var el = $("leaderboard");
    if (!el) return;
    var rows = leaderboardRows();
    var top = Math.max.apply(
      null,
      rows
        .map(function (r) {
          return Math.max(0, Number(r.points) || 0);
        })
        .concat([1]),
    );
    var medals = ["text-amber-500", "text-slate-400", "text-orange-600"];

    el.innerHTML = rows
      .map(function (r, i) {
        var pts = Math.max(0, Number(r.points) || 0);
        var rank =
          i < 3
            ? '<span class="material-symbols-outlined ' +
              medals[i] +
              '">workspace_premium</span>'
            : '<span class="w-6 text-center font-bold text-onv">' +
              (i + 1) +
              "</span>";
        return (
          '<div class="flex items-center gap-2 p-3 rounded-lg text-sm ' +
          (r.you ? "bg-high ring-1 ring-sec" : "bg-low") +
          '">' +
          rank +
          '<div class="flex-1 min-w-0"><div class="flex justify-between gap-2"><span class="font-semibold text-pri truncate">' +
          esc(r.name) +
          (r.you
            ? ' <span class="text-[11px] text-sec">' +
              esc(t("achievements.youLabel")) +
              "</span>"
            : "") +
          '</span><span class="font-bold text-pri">' +
          esc(pts) +
          "</span></div>" +
          '<div class="h-1 mt-1 rounded-full bg-high overflow-hidden"><div class="h-full rounded-full bg-sec" style="width:' +
          window.qa.clamp((pts / top) * 100, 0, 100) +
          '%"></div></div></div></div>'
        );
      })
      .join("");
  }

  function renderAll() {
    renderLevel();
    renderKpis();
    renderTabs();
    renderBadges();
    renderStreak();
    renderNextGoal();
    renderRecent();
    renderDonut();
    renderLeaderboard();
  }

  async function init() {
    var savedLang = read(CONFIG.langKey) === "ar" ? "ar" : "en";
    if (window.qaI18n && typeof window.qaI18n.init === "function") {
      i18n = await window.qaI18n.init(savedLang);
    }

    var tabs = $("badgeTabs");
    if (tabs) {
      tabs.addEventListener("click", function (e) {
        var b = e.target.closest("[data-tab]");
        if (!b) return;
        state.tab = b.getAttribute("data-tab");
        renderTabs();
        renderBadges();
      });
    }

    var grid = $("badgeGrid");
    if (grid) {
      grid.addEventListener("click", function (e) {
        var c = e.target.closest("[data-badge]");
        if (!c || !state.data) return;
        var b = state.data.badges.filter(function (x) {
          return String(x.id) === c.getAttribute("data-badge");
        })[0];
        if (!b) return;
        var st = statusOf(b);
        if (st === "earned") {
          var datePart = b.earnedAt
            ? t("achievements.badgeEarnedOn", { date: formatDate(b.earnedAt) })
            : "";
          notify(
            t("achievements.badgeEarnedToast", {
              name: b.name,
              datePart: datePart,
            }),
          );
        } else {
          notify(
            t("achievements.badgeProgressToast", {
              name: b.name,
              current: Math.min(b.current, b.target),
              target: b.target,
            }),
          );
        }
      });
    }

    var f = $("badgeFilter");
    if (f) {
      f.addEventListener("input", function () {
        if (state.data) renderBadges();
      });
    }
    var s = $("badgeStatus");
    if (s) {
      s.addEventListener("change", function () {
        if (state.data) renderBadges();
      });
    }

    window.addEventListener("qa:prefs", async function (e) {
      var nextLang = e && e.detail && e.detail.lang;
      if (!nextLang || !i18n || typeof i18n.setLang !== "function") return;
      var seq = ++prefsSeq;
      await i18n.setLang(nextLang);
      if (seq === prefsSeq && state.data) renderAll();
    });

    load()
      .then(function (d) {
        state.data = d;
        renderAll();
      })
      .catch(function (err) {
        window.api.showLoadError(err);
      });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
