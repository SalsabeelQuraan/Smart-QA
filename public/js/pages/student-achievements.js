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
    tokenKey: "qa-token",
    userKey: "qa-user",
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
    academic: { label: "Academic", color: "sec" },
    planning: { label: "Planning", color: "emerald-500" },
    consistency: { label: "Consistency", color: "amber-400" },
    community: { label: "Community", color: "violet-500" },
  };

  var DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  var state = { data: null, tab: "all", demo: false };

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

  function currentUser() {
    try {
      return JSON.parse(readStore(CONFIG.userKey) || "null") || {};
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
      return {
        id: b.id,
        name: b.name || "",
        description: b.description || "",
        category: b.category || "academic",
        icon: b.icon || "military_tech",
        points: Number(b.points) || 0,
        current: Number(b.current != null ? b.current : b.progress) || 0,
        target: Number(b.target) || 1,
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
    var out = {
      term: raw.term || "",
      badges: badges,
      streak: raw.streak || [],
      leaderboard: (raw.leaderboard || []).map(function (l) {
        return {
          name: l.name || "",
          points: Number(l.points) || 0,
          you: !!l.you,
        };
      }),
      xp: raw.xp != null ? Number(raw.xp) : null,
      rank: rankNum,
      totalStudents: totalNum,
    };
    return out;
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
        if (!state.demo) notify("Demo mode: server not reachable.");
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
    var target = Number(b.target) || 1;
    return window.qa.clamp(Math.round((b.current / target) * 100), 0, 100);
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
    var rows = state.data.leaderboard.map(function (l) {
      return l.you ? { name: l.name || "You", points: xp, you: true } : l;
    });
    if (
      !rows.some(function (r) {
        return r.you;
      })
    )
      rows.push({ name: "You", points: xp, you: true });
    return rows.sort(function (a, b) {
      return b.points - a.points;
    });
  }

  function renderLevel() {
    var xp = totalXp();
    var info = levelInfo(xp);

    var badge = $("levelBadge");
    if (badge) badge.textContent = info.level;
    var name = $("levelName");
    if (name) name.textContent = "Level " + info.level + " · " + info.cur.name;
    var lx = $("levelXp");
    if (lx)
      lx.textContent = info.next
        ? xp + " / " + info.next.min + " XP"
        : xp + " XP";
    var bar = $("levelBar");
    if (bar) bar.style.width = info.pct + "%";
    var hint = $("levelHint");
    if (hint)
      hint.textContent = info.next
        ? info.next.min - xp + " XP to reach " + info.next.name
        : "Maximum level reached. Great work!";

    var meta = $("meta");
    if (meta) {
      var user = currentUser();
      var e = earned().length;
      meta.textContent = [
        user.name,
        state.data.term,
        e + " of " + state.data.badges.length + " badges earned",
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
    var computedRank =
      lbRows.findIndex(function (r) {
        return r.you;
      }) + 1;
    var rankVal = state.data.rank != null ? state.data.rank : computedRank;
    var totalVal =
      state.data.totalStudents != null
        ? state.data.totalStudents
        : lbRows.length;

    el.innerHTML =
      kpi(
        "military_tech",
        "Badges earned",
        e + "/" + badges.length,
        inProg + " in progress",
        e ? "good" : "",
      ) +
      kpi("bolt", "Total XP", xp, "Level " + levelInfo(xp).level, "") +
      kpi(
        "local_fire_department",
        "Current streak",
        s.current + " d",
        "Best " + s.best + " days",
        s.current >= 7 ? "good" : "",
      ) +
      kpi(
        "leaderboard",
        "Class rank",
        "#" + rankVal,
        "Among " + totalVal + " on the leaderboard",
        "",
      );
  }

  function renderTabs() {
    var el = $("badgeTabs");
    if (!el) return;
    var badges = state.data.badges;
    var tabs = [{ key: "all", label: "All", count: badges.length }].concat(
      Object.keys(CATEGORIES).map(function (k) {
        return {
          key: k,
          label: CATEGORIES[k].label,
          count: badges.filter(function (b) {
            return b.category === k;
          }).length,
        };
      }),
    );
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
        '<div class="col-span-full p-8 text-center text-onv text-sm">No badges match your filters.</div>';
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
              ? '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-100 text-emerald-900">Earned</span>'
              : st === "progress"
                ? '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-100 text-amber-900">' +
                  pct +
                  "%</span>"
                : '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-high text-onv">Locked</span>';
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
            '<span class="font-semibold text-pri">+' +
            esc(b.points) +
            " XP</span></div></button>"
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
        state.data.badges.length +
        " badges";
    var sum_ = $("badgeSummary");
    if (sum_)
      sum_.textContent =
        earned().length +
        " earned · " +
        state.data.badges.filter(function (b) {
          return statusOf(b) === "progress";
        }).length +
        " in progress";
  }

  function renderStreak() {
    var el = $("streakGrid");
    if (el) {
      var weeks = state.data.streak || [];
      var html = "<div></div>";
      for (var w = 1; w <= CONFIG.weeks; w++)
        html += '<div class="font-semibold text-onv">W' + w + "</div>";

      for (var d = 0; d < 7; d++) {
        html +=
          '<div class="text-start font-semibold text-onv flex items-center">' +
          DAYS[d] +
          "</div>";
        for (var i = 0; i < CONFIG.weeks; i++) {
          var v = weeks[i] ? weeks[i][d] : null;
          var cls =
            v == null
              ? "bg-low opacity-40"
              : v === 2
                ? "bg-sec"
                : v === 1
                  ? "bg-sec/30"
                  : "bg-high";
          var label =
            v == null
              ? "Upcoming"
              : v === 2
                ? "Active"
                : v === 1
                  ? "Some activity"
                  : "No activity";
          html +=
            '<div class="h-5 rounded-sm ' +
            cls +
            '" title="' +
            esc("Week " + (i + 1) + " · " + DAYS[d] + ": " + label) +
            '"></div>';
        }
      }
      el.style.gridTemplateColumns = "40px repeat(" + CONFIG.weeks + ",1fr)";
      el.innerHTML = html;
    }

    var stats = $("streakStats");
    if (stats) {
      var s = streakStats();
      var rate = s.total ? Math.round((s.active / s.total) * 100) : 0;
      stats.innerHTML = [
        ["Current streak", s.current + " days"],
        ["Longest streak", s.best + " days"],
        ["Active days", s.active + " (" + rate + "%)"],
      ]
        .map(function (x) {
          return (
            '<div class="p-3 rounded-lg bg-low"><div class="text-[11px] uppercase text-onv font-semibold">' +
            x[0] +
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
        '<div class="flex justify-between text-[11px]"><span class="px-2 py-0.5 rounded-full bg-white/15 font-semibold">Next Goal</span>' +
        '<span class="material-symbols-outlined">emoji_events</span></div>' +
        '<div class="text-lg font-semibold">All badges earned!</div>' +
        '<p class="text-sm text-slate-300">You have unlocked everything available. New badges will appear next term.</p>';
      return;
    }
    var pct = pctOf(goal);
    var left = Math.max(goal.target - goal.current, 0);
    el.innerHTML =
      '<div class="flex justify-between text-[11px]"><span class="px-2 py-0.5 rounded-full bg-white/15 font-semibold">Next Goal</span>' +
      '<span class="material-symbols-outlined">' +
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
      left +
      " more to go</span><span>+" +
      esc(goal.points) +
      " XP</span></div>" +
      '<a href="planner.html" class="self-start px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-sm font-semibold">Open Planner</a>';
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
        '<p class="text-sm text-onv">No achievements yet. Your first badge is close!</p>';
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
          formatDate(b.earnedAt) +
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
        return {
          value: x.points,
          color: CATEGORIES[x.key].color,
          title: CATEGORIES[x.key].label + ": " + x.points,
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
              esc(CATEGORIES[x.key].label) +
              '</span><span class="font-semibold text-pri">' +
              x.points +
              "</span></div>"
            );
          })
          .join("")
      : '<p class="text-sm text-onv">Earn badges to see your points here.</p>';
  }

  function renderLeaderboard() {
    var el = $("leaderboard");
    if (!el) return;
    var rows = leaderboardRows();
    var top = Math.max.apply(
      null,
      rows
        .map(function (r) {
          return r.points;
        })
        .concat([1]),
    );
    var medals = ["text-amber-500", "text-slate-400", "text-orange-600"];

    el.innerHTML = rows
      .map(function (r, i) {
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
          (r.you ? ' <span class="text-[11px] text-sec">(you)</span>' : "") +
          '</span><span class="font-bold text-pri">' +
          esc(r.points) +
          "</span></div>" +
          '<div class="h-1 mt-1 rounded-full bg-high overflow-hidden"><div class="h-full rounded-full bg-sec" style="width:' +
          window.qa.clamp((r.points / top) * 100, 0, 100) +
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

  function init() {
    var tabs = $("badgeTabs");
    if (tabs)
      tabs.addEventListener("click", function (e) {
        var b = e.target.closest("[data-tab]");
        if (!b) return;
        state.tab = b.getAttribute("data-tab");
        renderTabs();
        renderBadges();
      });

    var grid = $("badgeGrid");
    if (grid)
      grid.addEventListener("click", function (e) {
        var c = e.target.closest("[data-badge]");
        if (!c) return;
        var b = state.data.badges.filter(function (x) {
          return String(x.id) === c.getAttribute("data-badge");
        })[0];
        if (!b) return;
        var st = statusOf(b);
        notify(
          st === "earned"
            ? b.name +
                ": earned" +
                (b.earnedAt ? " on " + formatDate(b.earnedAt) : "") +
                "."
            : b.name +
                ": " +
                Math.min(b.current, b.target) +
                " of " +
                b.target +
                " done.",
        );
      });

    var f = $("badgeFilter");
    if (f)
      f.addEventListener("input", function () {
        if (state.data) renderBadges();
      });
    var s = $("badgeStatus");
    if (s)
      s.addEventListener("change", function () {
        if (state.data) renderBadges();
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
