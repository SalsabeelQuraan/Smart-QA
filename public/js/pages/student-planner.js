/* Smart QA - public/js/pages/student-planner.js
   Student study planner: week navigation, KPIs, 7-day week grid (study / deadline / exam / done),
   task list (tabs, search, course filter, done toggle, delete), add-task modal, auto-plan week,
   focus timer (25/5), smart recommendation, daily study load, planned time by course (donut)
   and upcoming deadlines.

   Matches student/planner.html (IDs: meta, prevWeek, nextWeek, weekLabel, todayBtn, autoPlan,
   addTaskBtn, kpis, weekGrid, weekWarn, taskFilter, courseFilter, taskTabs, taskList, tfoot,
   timerMode, timerDisplay, timerTask, timerStart, timerReset, reco, loadBars, donut, hoursTotal,
   legend, deadlineCount, deadlines, taskModal, modalClose, taskTitle, taskCourse, taskDate,
   taskHours, taskType, modalCancel, modalSave).

     GET    /api/student/planner              -> { term?, courses: [{ id, code, name }],
                                                   tasks: [{ id, title, course (code), date (YYYY-MM-DD),
                                                             hours, type ('study'|'deadline'|'exam'), done }],
                                                   deadlines?, overdue?, exams? }
     POST   /api/student/planner/tasks        body { title, course, date, hours, type } -> { task }
     PUT    /api/student/planner/tasks/:id    body { done }
     DELETE /api/student/planner/tasks/:id
     POST   /api/student/planner/focus        body { minutes, taskId }
   If the server is unreachable the page runs in demo mode (sample data, kept in localStorage).
*/
(function () {
  "use strict";

  var CONFIG = {
    base: "/api/student/planner",
    demoKey: "qa-planner-demo",
    heavyDayHours: 6,
    focusMin: 25,
    breakMin: 5,
    useSampleOnError: !!(window.api && window.api.demoEnabled()),
  };

  var DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  var COLORS = [
    "sec",
    "emerald-500",
    "amber-400",
    "violet-500",
    "err",
    "slate-400",
  ];
  var TYPE_LABEL = { study: "Study", deadline: "Deadline", exam: "Exam" };
  var TYPE_ICON = {
    study: "menu_book",
    deadline: "assignment",
    exam: "school",
  };

  var state = {
    data: { courses: [], tasks: [] },
    weekStart: null,
    tab: "all",
    demo: false,
    nextId: 1000,
    timer: {
      mode: "focus",
      remaining: CONFIG.focusMin * 60,
      running: false,
      id: null,
      sessions: 0,
    },
  };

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

  function pad(n) {
    return (n < 10 ? "0" : "") + n;
  }

  function iso(d) {
    return (
      d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate())
    );
  }
  function toDay(v) {
    if (!v) return "";
    var str = String(v).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
    var d = new Date(str);
    return isNaN(d.getTime()) ? str.slice(0, 10) : iso(d);
  }
  function parseDate(s) {
    var p = String(s).slice(0, 10).split("-");
    return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  }
  function addDays(d, n) {
    var x = new Date(d);
    x.setDate(x.getDate() + n);
    return x;
  }
  function startOfWeek(d) {
    var x = new Date(d);
    x.setHours(0, 0, 0, 0);
    x.setDate(x.getDate() - x.getDay());
    return x;
  }
  function today() {
    var d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }
  function daysUntil(s) {
    return Math.round((parseDate(s) - today()) / 86400000);
  }

  function fmtDate(s, withYear) {
    var d = parseDate(s);
    if (isNaN(d.getTime())) return "";
    var opts = { day: "2-digit", month: "short" };
    if (withYear) opts.year = "numeric";
    return d.toLocaleDateString(
      document.documentElement.lang === "ar" ? "ar" : "en-GB",
      opts,
    );
  }

  function when(n) {
    if (n < 0) return Math.abs(n) + "d overdue";
    if (n === 0) return "Today";
    if (n === 1) return "Tomorrow";
    return "In " + n + " days";
  }

  function weekDates() {
    var out = [];
    for (var i = 0; i < 7; i++) out.push(addDays(state.weekStart, i));
    return out;
  }

  function inWeek(t) {
    var d = parseDate(t.date);
    return d >= state.weekStart && d < addDays(state.weekStart, 7);
  }

  function courseColor(code) {
    var i = state.data.courses
      .map(function (c) {
        return c.code;
      })
      .indexOf(code);
    return COLORS[(i < 0 ? 0 : i) % COLORS.length];
  }

  function request(url, opts) {
    opts = opts || {};
    return window.api.request(url, {
      method: opts.method,
      body: opts.body,
      headers: opts.headers,
    });
  }

  function sampleData() {
    function at(n) {
      return iso(addDays(today(), n));
    }
    return {
      courses: [
        { id: 1, code: "CS301", name: "Database Systems" },
        { id: 2, code: "CS350", name: "Software Engineering" },
        { id: 3, code: "CS320", name: "Computer Networks" },
        { id: 4, code: "MATH240", name: "Discrete Mathematics" },
      ],
      tasks: [
        {
          id: 1,
          title: "Review normalization notes",
          course: "CS301",
          date: at(0),
          hours: 2,
          type: "study",
          done: false,
        },
        {
          id: 2,
          title: "Assignment 3: Normalization",
          course: "CS301",
          date: at(2),
          hours: 3,
          type: "deadline",
          done: false,
        },
        {
          id: 3,
          title: "Practice design patterns",
          course: "CS350",
          date: at(1),
          hours: 1.5,
          type: "study",
          done: false,
        },
        {
          id: 4,
          title: "Quiz 2",
          course: "CS350",
          date: at(4),
          hours: 1,
          type: "exam",
          done: false,
        },
        {
          id: 5,
          title: "Routing exercises",
          course: "CS320",
          date: at(3),
          hours: 2,
          type: "study",
          done: false,
        },
        {
          id: 6,
          title: "Midterm Exam",
          course: "CS320",
          date: at(8),
          hours: 4,
          type: "exam",
          done: false,
        },
        {
          id: 7,
          title: "Problem Set 5",
          course: "MATH240",
          date: at(6),
          hours: 2,
          type: "deadline",
          done: false,
        },
        {
          id: 8,
          title: "Counting techniques practice",
          course: "MATH240",
          date: at(-1),
          hours: 1.5,
          type: "study",
          done: true,
        },
      ],
    };
  }

  function normalize(raw) {
    raw = raw || {};
    var mapType = { assignment: "deadline", quiz: "exam", exam: "exam" };

    var own = (raw.tasks || []).map(function (t) {
      return {
        id: t.id,
        title: t.title || "",
        course: t.course || t.courseCode || "",
        date: toDay(t.date || t.dueDate || ""),
        hours: Number(t.hours) || 1,
        type: TYPE_LABEL[t.type] ? t.type : "study",
        done: !!t.done,
        readonly: false,
        overdueTag: false,
        hasProfHours: false,
      };
    });

    var profDeadlines = (raw.deadlines || [])
      .filter(function (d) {
        return d.type === "assignment";
      })
      .map(function (d, idx) {
        var rawH = Number(d.hours);
        return {
          id: "a" + (d.id != null ? d.id : idx),
          title: d.title || "",
          course: d.course || d.courseCode || "",
          date: toDay(d.due || d.dueDate || d.date || ""),
          hours: rawH > 0 ? rawH : 1,
          type: mapType[d.type] || "deadline",
          done: false,
          readonly: true,
          overdueTag: false,
          hasProfHours: rawH > 0,
        };
      });

    var profExams = (raw.exams || []).map(function (ex, idx) {
      var rawH = Number(ex.hours);
      return {
        id: "e" + (ex.id != null ? ex.id : idx),
        title: ex.title || "",
        course: ex.course || ex.courseCode || "",
        date: toDay(ex.due || ex.dueDate || ex.date || ""),
        hours: rawH > 0 ? rawH : 2,
        type: "exam",
        done: false,
        readonly: true,
        overdueTag: false,
        hasProfHours: rawH > 0,
      };
    });

    var overdueAssessments = (raw.overdue || []).map(function (ov, idx) {
      var isExam = ov.type === "exam" || ov.type === "quiz";
      var rawH = Number(ov.hours);
      return {
        id: "o" + (ov.id != null ? ov.id : idx),
        title: ov.title || "",
        course: ov.course || ov.courseCode || "",
        date: toDay(ov.due || ov.dueDate || ov.date || ""),
        hours: rawH > 0 ? rawH : isExam ? 2 : 1,
        type: isExam ? "exam" : mapType[ov.type] || "deadline",
        done: false,
        readonly: true,
        overdueTag: !isExam,
        hasProfHours: rawH > 0,
      };
    });

    return {
      term: raw.term || "",
      courses: raw.courses || [],
      tasks: own.concat(profDeadlines, profExams, overdueAssessments),
    };
  }

  function saveDemo() {
    if (!state.demo) return;
    try {
      localStorage.setItem(CONFIG.demoKey, JSON.stringify(state.data));
    } catch (e) {}
  }

  function load() {
    return request(CONFIG.base)
      .then(function (d) {
        state.demo = false;
        state.data = normalize(d);
        state.timer.sessions = Number(d.focusToday) || 0;
      })
      .catch(function (err) {
        if (err && err.message === "unauthorized") throw err;
        if (!CONFIG.useSampleOnError) throw err;
        state.demo = true;
        var saved = null;
        try {
          saved = JSON.parse(readStore(CONFIG.demoKey) || "null");
        } catch (e) {}
        state.data = normalize(saved || sampleData());
        state.data.tasks.forEach(function (t) {
          if (typeof t.id === "number")
            state.nextId = Math.max(state.nextId, t.id + 1);
        });
        notify("Demo mode: server not reachable.");
      });
  }

  function findTask(id) {
    return state.data.tasks.filter(function (t) {
      return String(t.id) === String(id);
    })[0];
  }

  function createTask(task) {
    if (state.demo) {
      task.id = state.nextId++;
      task.done = false;
      state.data.tasks.push(task);
      saveDemo();
      return Promise.resolve(task);
    }
    return request(CONFIG.base + "/tasks", {
      method: "POST",
      body: JSON.stringify(task),
    }).then(function (res) {
      var t = normalize({ tasks: [res.task || res] }).tasks[0];
      state.data.tasks.push(t);
      return t;
    });
  }

  function setDone(id, done) {
    var t = findTask(id);
    if (!t) return Promise.resolve();
    if (t.readonly) {
      notify("This item comes from your professor.");
      return Promise.resolve();
    }
    if (state.demo) {
      t.done = done;
      saveDemo();
      return Promise.resolve();
    }
    return request(CONFIG.base + "/tasks/" + encodeURIComponent(id), {
      method: "PUT",
      body: JSON.stringify({ done: done }),
    }).then(function () {
      t.done = done;
    });
  }

  function deleteTask(id) {
    var t = findTask(id);
    if (!t || t.readonly) return Promise.resolve();
    var done = function () {
      state.data.tasks = state.data.tasks.filter(function (item) {
        return String(item.id) !== String(id);
      });
      saveDemo();
    };
    if (state.demo) {
      done();
      return Promise.resolve();
    }
    return request(CONFIG.base + "/tasks/" + encodeURIComponent(id), {
      method: "DELETE",
    }).then(done);
  }

  function weekTasks() {
    return state.data.tasks.filter(inWeek);
  }

  function studyHours(list) {
    return sum(
      list
        .filter(function (t) {
          return t.type === "study";
        })
        .map(function (t) {
          return t.hours;
        }),
    );
  }

  function upcomingDeadlines() {
    return state.data.tasks
      .filter(function (t) {
        return (
          (t.type === "deadline" || t.type === "exam") &&
          !t.done &&
          daysUntil(t.date) >= 0
        );
      })
      .sort(function (a, b) {
        return parseDate(a.date) - parseDate(b.date);
      });
  }

  function overdue() {
    return state.data.tasks.filter(function (t) {
      return !t.done && daysUntil(t.date) < 0 && t.type !== "exam";
    });
  }

  function dayLoad(d) {
    return sum(
      state.data.tasks
        .filter(function (t) {
          return t.date === iso(d) && t.type === "study";
        })
        .map(function (t) {
          return t.hours;
        }),
    );
  }

  function requiredHoursForTarget(t) {
    if (t.hasProfHours && Number(t.hours) > 0) return Number(t.hours);
    return t.type === "exam" ? 4 : 2;
  }

  function renderHeader() {
    var end = addDays(state.weekStart, 6);
    var label = $("weekLabel");
    if (label)
      label.textContent =
        fmtDate(iso(state.weekStart)) + " – " + fmtDate(iso(end), true);

    var meta = $("meta");
    if (meta) {
      var wt = weekTasks();
      var open = wt.filter(function (t) {
        return !t.done;
      }).length;
      meta.textContent = [
        state.data.term,
        wt.length + " items this week",
        open + " still open",
      ]
        .filter(Boolean)
        .join(" · ");
    }
  }

  function renderKpis() {
    var el = $("kpis");
    if (!el) return;
    var wt = weekTasks();
    var planned = window.qa.round(studyHours(wt), 1);
    var doneH = window.qa.round(
      studyHours(
        wt.filter(function (t) {
          return t.done;
        }),
      ),
      1,
    );
    var pct = planned ? Math.round((doneH / planned) * 100) : 0;
    var due = wt.filter(function (t) {
      return (t.type === "deadline" || t.type === "exam") && !t.done;
    }).length;
    var late = overdue().length;

    el.innerHTML =
      kpi("schedule", "Planned study", planned + " h", "This week", "") +
      kpi(
        "task_alt",
        "Completed",
        doneH + " h",
        pct + "% of planned study",
        pct >= 70 ? "good" : "",
      ) +
      kpi(
        "event_upcoming",
        "Due this week",
        due,
        "Deadlines and exams",
        due >= 3 ? "warn" : "",
      ) +
      kpi(
        "running_with_errors",
        "Overdue",
        late,
        late ? "Needs attention" : "All caught up",
        late ? "bad" : "good",
      );
  }

  function chipClass(t) {
    if (t.done) return "bg-emerald-500 text-white";
    if (t.overdueTag) return "bg-err text-white ring-1 ring-err";
    if (t.type === "exam") return "bg-err text-white";
    if (t.type === "deadline") return "bg-amber-400 text-slate-900";
    return "bg-sec text-onpri";
  }

  function renderWeek() {
    var el = $("weekGrid");
    if (!el) return;
    var t0 = iso(today());

    el.innerHTML = weekDates()
      .map(function (d) {
        var key = iso(d);
        var items = state.data.tasks.filter(function (t) {
          return t.date === key;
        });
        var isToday = key === t0;
        var load = window.qa.round(
          sum(
            items
              .filter(function (t) {
                return t.type === "study";
              })
              .map(function (t) {
                return t.hours;
              }),
          ),
          1,
        );
        return (
          '<div class="rounded-lg p-2 flex flex-col gap-1.5 min-h-[140px] ' +
          (isToday ? "bg-high ring-1 ring-sec" : "bg-low") +
          '">' +
          '<div class="flex items-baseline justify-between"><span class="text-[11px] font-semibold uppercase ' +
          (isToday ? "text-sec" : "text-onv") +
          '">' +
          DAYS[d.getDay()] +
          "</span>" +
          '<span class="text-sm font-bold text-pri">' +
          d.getDate() +
          "</span></div>" +
          (items.length
            ? items
                .map(function (t) {
                  var tip = t.readonly
                    ? t.title +
                      " · " +
                      t.course +
                      " · " +
                      t.hours +
                      " h" +
                      (t.overdueTag ? " (Overdue)" : "")
                    : t.title +
                      " · " +
                      t.course +
                      " · " +
                      t.hours +
                      " h (click to " +
                      (t.done ? "reopen" : "complete") +
                      ")";
                  return (
                    '<button type="button" data-toggle="' +
                    esc(t.id) +
                    '" aria-pressed="' +
                    (t.done ? "true" : "false") +
                    '" class="text-start rounded px-1.5 py-1 text-[11px] leading-tight ' +
                    chipClass(t) +
                    '" title="' +
                    esc(tip) +
                    '">' +
                    '<span class="font-bold block truncate">' +
                    esc(t.course) +
                    (t.overdueTag ? " · Overdue" : "") +
                    "</span>" +
                    '<span class="block truncate' +
                    (t.done ? " line-through" : "") +
                    '">' +
                    esc(t.title) +
                    "</span></button>"
                  );
                })
                .join("")
            : '<span class="text-[11px] text-onv opacity-60">Free day</span>') +
          (load
            ? '<span class="mt-auto text-[10px] font-semibold text-onv">' +
              load +
              " h study</span>"
            : "") +
          "</div>"
        );
      })
      .join("");

    var warn = $("weekWarn");
    if (warn) {
      var heavy = weekDates().filter(function (d) {
        return dayLoad(d) > CONFIG.heavyDayHours;
      });
      warn.innerHTML = heavy.length
        ? '<div class="flex gap-2 p-3 rounded-lg bg-errc text-err text-sm"><span class="material-symbols-outlined">warning</span>' +
          "<div><b>Heavy study load on " +
          heavy
            .map(function (d) {
              return DAYS[d.getDay()];
            })
            .join(", ") +
          "</b>" +
          '<p class="text-xs">More than ' +
          CONFIG.heavyDayHours +
          " hours planned. Move some sessions to lighter days.</p></div></div>"
        : "";
    }
  }

  function renderCourseFilter() {
    var sel = $("courseFilter");
    if (!sel) return;
    var cur = sel.value || "all";
    sel.innerHTML =
      '<option value="all">All courses</option>' +
      state.data.courses
        .map(function (c) {
          return (
            '<option value="' +
            esc(c.code) +
            '">' +
            esc(c.code + " — " + c.name) +
            "</option>"
          );
        })
        .join("");
    sel.value = cur;
  }

  function filteredTasks() {
    var q = ($("taskFilter") ? $("taskFilter").value : "").trim().toLowerCase();
    var course = $("courseFilter") ? $("courseFilter").value : "all";
    return state.data.tasks
      .filter(function (t) {
        if (state.tab === "done" && !t.done) return false;
        if (state.tab !== "all" && state.tab !== "done" && t.type !== state.tab)
          return false;
        if (state.tab !== "done" && state.tab !== "all" && t.done) return false;
        if (course !== "all" && t.course !== course) return false;
        if (q && (t.title + " " + t.course).toLowerCase().indexOf(q) < 0)
          return false;
        return true;
      })
      .sort(function (a, b) {
        return a.done - b.done || parseDate(a.date) - parseDate(b.date);
      });
  }

  function renderTabs() {
    var el = $("taskTabs");
    if (!el) return;
    var all = state.data.tasks;
    var tabs = [
      { key: "all", label: "All", count: all.length },
      {
        key: "study",
        label: "Study",
        count: all.filter(function (t) {
          return t.type === "study" && !t.done;
        }).length,
      },
      {
        key: "deadline",
        label: "Deadlines",
        count: all.filter(function (t) {
          return t.type === "deadline" && !t.done;
        }).length,
      },
      {
        key: "exam",
        label: "Exams",
        count: all.filter(function (t) {
          return t.type === "exam" && !t.done;
        }).length,
      },
      {
        key: "done",
        label: "Done",
        count: all.filter(function (t) {
          return t.done;
        }).length,
      },
    ];
    el.innerHTML = tabs
      .map(function (t) {
        var on = state.tab === t.key;
        return (
          '<button type="button" data-tab="' +
          t.key +
          '" aria-pressed="' +
          (on ? "true" : "false") +
          '" class="px-3 py-1.5 rounded-lg text-sm font-semibold ' +
          (on ? "bg-pri text-onpri" : "bg-low text-onv hover:bg-high") +
          '">' +
          esc(t.label) +
          ' <span class="text-[11px] opacity-75">' +
          t.count +
          "</span></button>"
        );
      })
      .join("");
  }

  function renderTasks() {
    var el = $("taskList");
    if (!el) return;
    var list = filteredTasks();

    if (!list.length) {
      el.innerHTML =
        '<div class="p-8 text-center text-onv text-sm">No tasks found. Add one or use Auto-Plan Week.</div>';
    } else {
      el.innerHTML = list
        .map(function (t) {
          var n = daysUntil(t.date);
          var late = !t.done && n < 0 && t.type !== "exam";
          var typeCls =
            t.type === "exam"
              ? "bg-errc text-err"
              : t.type === "deadline"
                ? "bg-amber-100 text-amber-900"
                : "bg-high text-onv";
          return (
            '<div class="flex items-center gap-3 p-3 rounded-lg bg-low' +
            (t.done ? " opacity-60" : "") +
            '">' +
            (t.readonly
              ? '<span class="material-symbols-outlined text-onv text-base" title="From course schedule">lock</span>'
              : '<input type="checkbox" data-check="' +
                esc(t.id) +
                '" class="w-4 h-4 accent-[rgb(var(--sec))]" aria-label="Mark as done"' +
                (t.done ? " checked" : "") +
                "/>") +
            '<span class="material-symbols-outlined text-sec">' +
            TYPE_ICON[t.type] +
            "</span>" +
            '<div class="flex-1 min-w-0"><div class="font-semibold text-pri truncate' +
            (t.done ? " line-through" : "") +
            '">' +
            esc(t.title) +
            "</div>" +
            '<div class="text-[11px] text-onv flex flex-wrap gap-x-2"><span class="font-semibold text-' +
            courseColor(t.course) +
            '">' +
            esc(t.course) +
            "</span>" +
            "<span>" +
            fmtDate(t.date) +
            "</span><span>" +
            esc(t.hours) +
            " h</span>" +
            (late
              ? '<span class="text-err font-semibold">' + when(n) + "</span>"
              : !t.done && n >= 0 && n <= 2
                ? '<span class="text-amber-600 font-semibold">' +
                  when(n) +
                  "</span>"
                : "") +
            "</div></div>" +
            (t.overdueTag || late
              ? '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-errc text-err">Overdue</span>'
              : "") +
            '<span class="hidden sm:inline px-2 py-0.5 rounded-md text-[11px] font-semibold ' +
            typeCls +
            '">' +
            TYPE_LABEL[t.type] +
            "</span>" +
            (t.readonly
              ? ""
              : '<button type="button" data-del="' +
                esc(t.id) +
                '" class="p-1.5 rounded-lg hover:bg-high text-err" title="Delete" aria-label="Delete"><span class="material-symbols-outlined">delete</span></button>') +
            "</div>"
          );
        })
        .join("");
    }
    var foot = $("tfoot");
    if (foot)
      foot.textContent =
        "Showing " + list.length + " of " + state.data.tasks.length + " tasks";
  }

  function renderTimerTasks() {
    var sel = $("timerTask");
    if (!sel) return;
    var cur = sel.value;
    var open = state.data.tasks.filter(function (t) {
      return t.type === "study" && !t.done;
    });
    sel.innerHTML =
      '<option value="" class="text-slate-900">No task selected</option>' +
      open
        .map(function (t) {
          return (
            '<option value="' +
            esc(t.id) +
            '" class="text-slate-900">' +
            esc(t.course + " — " + t.title) +
            "</option>"
          );
        })
        .join("");
    sel.value = cur;
  }

  function renderTimer() {
    var modeEl = $("timerMode");
    if (modeEl)
      modeEl.textContent =
        (state.timer.mode === "focus" ? "Focus" : "Break") +
        (state.timer.sessions ? " · " + state.timer.sessions + " done" : "");

    var disp = $("timerDisplay");
    if (disp) {
      var secs = Math.max(0, state.timer.remaining);
      disp.textContent = pad(Math.floor(secs / 60)) + ":" + pad(secs % 60);
    }

    var startBtn = $("timerStart");
    if (startBtn)
      startBtn.textContent = state.timer.running ? "Pause" : "Start";
  }

  function renderReco() {
    var el = $("reco");
    if (!el) return;
    var up = upcomingDeadlines();
    var title, text;
    var late = overdue();

    var needy = up.filter(function (t) {
      var n = daysUntil(t.date);
      if (n > 10) return false;
      var planned = sum(
        state.data.tasks
          .filter(function (s) {
            return (
              s.type === "study" &&
              !s.done &&
              s.course === t.course &&
              parseDate(s.date) <= parseDate(t.date)
            );
          })
          .map(function (s) {
            return s.hours;
          }),
      );
      t._gap = requiredHoursForTarget(t) - planned;
      return t._gap > 0;
    })[0];

    if (late.length) {
      title =
        "Catch up on " +
        late.length +
        " overdue item" +
        (late.length > 1 ? "s" : "");
      text =
        late
          .slice(0, 2)
          .map(function (t) {
            return t.course + " " + t.title;
          })
          .join(", ") + " should be finished first.";
    } else if (needy) {
      title = "Plan study time for " + needy.course + " " + needy.title;
      text =
        "It is " +
        when(daysUntil(needy.date)).toLowerCase() +
        " and only a little prep is planned (" +
        window.qa.round(needy._gap, 1) +
        "h more recommended). Press Auto-Plan Week to add sessions.";
    } else if (up[0]) {
      title = "You are on track";
      text =
        "Next up: " +
        up[0].course +
        " " +
        up[0].title +
        " (" +
        when(daysUntil(up[0].date)).toLowerCase() +
        "). Keep your sessions going.";
    } else {
      title = "Nothing due soon";
      text =
        "Use the free time to review weak topics or get ahead on upcoming work.";
    }
    el.innerHTML =
      '<div class="flex justify-between text-[11px]"><span class="px-2 py-0.5 rounded-full bg-high text-onv font-semibold">Smart Recommendation</span>' +
      '<span class="material-symbols-outlined text-sec">auto_awesome</span></div>' +
      '<div class="text-lg font-semibold text-pri">' +
      esc(title) +
      "</div>" +
      '<p class="text-sm text-onv">' +
      esc(text) +
      "</p>";
  }

  function renderLoad() {
    var el = $("loadBars");
    if (!el) return;
    var days = weekDates();
    var loads = days.map(dayLoad);
    var max = Math.max.apply(null, loads.concat([CONFIG.heavyDayHours]));
    el.innerHTML = days
      .map(function (d, i) {
        var h = window.qa.round(loads[i], 1);
        var bar =
          h > CONFIG.heavyDayHours
            ? "bg-err"
            : h >= 4
              ? "bg-amber-400"
              : "bg-sec";
        return (
          '<div class="flex items-center gap-2 text-xs"><span class="w-8 font-semibold text-onv">' +
          DAYS[d.getDay()] +
          "</span>" +
          '<div class="flex-1 h-2 rounded-full bg-high overflow-hidden"><div class="h-full rounded-full ' +
          bar +
          '" style="width:' +
          window.qa.clamp((h / max) * 100, 0, 100) +
          '%"></div></div>' +
          '<span class="w-10 text-end font-semibold text-pri">' +
          h +
          " h</span></div>"
        );
      })
      .join("");
  }

  function renderDonut() {
    var byCourse = {};
    weekTasks().forEach(function (t) {
      if (t.type === "study" && t.course) {
        byCourse[t.course] = (byCourse[t.course] || 0) + (Number(t.hours) || 0);
      }
    });

    var list = Object.keys(byCourse)
      .map(function (code) {
        return {
          code: code,
          hoursPerWeek: window.qa.round(byCourse[code], 1),
        };
      })
      .filter(function (c) {
        return c.hoursPerWeek > 0;
      });

    var total = window.qa.round(
      sum(
        list.map(function (c) {
          return c.hoursPerWeek;
        }),
      ),
      1,
    );

    var ht = $("hoursTotal");
    if (ht) ht.textContent = total;

    window.qa.donut(
      $("donut"),
      list.map(function (c, i) {
        return {
          value: c.hoursPerWeek,
          color: COLORS[i % COLORS.length],
          title: c.code + ": " + c.hoursPerWeek + " h",
        };
      }),
    );

    var legend = $("legend");
    if (legend) {
      legend.innerHTML =
        list.length && total > 0
          ? list
              .map(function (c, i) {
                return (
                  '<div class="flex items-center justify-between"><span class="flex items-center gap-2"><i class="w-2.5 h-2.5 rounded-sm bg-' +
                  COLORS[i % COLORS.length] +
                  '"></i>' +
                  esc(c.code) +
                  '</span><span class="font-semibold text-pri">' +
                  esc(c.hoursPerWeek) +
                  ' h <span class="text-onv font-normal">(' +
                  Math.round((c.hoursPerWeek / total) * 100) +
                  "%)</span></span></div>"
                );
              })
              .join("")
          : '<p class="text-sm text-onv">No study time recorded.</p>';
    }
  }

  function renderDeadlines() {
    var list = upcomingDeadlines();
    var count = $("deadlineCount");
    if (count) count.textContent = list.length;
    var el = $("deadlines");
    if (!el) return;
    if (!list.length) {
      el.innerHTML = '<p class="text-sm text-onv">No upcoming deadlines.</p>';
      return;
    }

    el.innerHTML = list
      .slice(0, 5)
      .map(function (t) {
        var n = daysUntil(t.date);
        var urgent = n <= 2;
        return (
          '<div class="flex items-center gap-2 p-3 rounded-lg ' +
          (urgent ? "bg-errc text-err" : "bg-low") +
          ' text-sm">' +
          '<span class="material-symbols-outlined ' +
          (urgent ? "" : "text-sec") +
          '">' +
          TYPE_ICON[t.type] +
          "</span>" +
          '<div class="flex-1 min-w-0"><div class="font-semibold truncate ' +
          (urgent ? "" : "text-pri") +
          '">' +
          esc(t.title) +
          "</div>" +
          '<div class="text-[11px] ' +
          (urgent ? "" : "text-onv") +
          '">' +
          esc(t.course) +
          " · " +
          fmtDate(t.date) +
          (t.hasProfHours ? " · " + esc(t.hours) + " h" : "") +
          "</div></div>" +
          '<span class="text-[11px] font-bold whitespace-nowrap">' +
          when(n) +
          "</span></div>"
        );
      })
      .join("");
  }

  function renderAll() {
    renderHeader();
    renderKpis();
    renderWeek();
    renderCourseFilter();
    renderTabs();
    renderTasks();
    renderTimerTasks();
    renderTimer();
    renderReco();
    renderLoad();
    renderDonut();
    renderDeadlines();
  }

  function run(promise, okMsg) {
    return promise
      .then(function () {
        if (okMsg) notify(okMsg);
      })
      .catch(function (err) {
        if (!err || err.message !== "unauthorized")
          notify("Action failed. Please try again.");
      })
      .then(renderAll);
  }

  function autoPlan() {
    var horizon = addDays(today(), 14);
    var targets = upcomingDeadlines().filter(function (t) {
      return parseDate(t.date) <= horizon;
    });
    var created = [];
    var loadMap = {};
    function loadOn(key) {
      var base = sum(
        state.data.tasks
          .filter(function (t) {
            return t.date === key && t.type === "study" && !t.done;
          })
          .map(function (t) {
            return t.hours;
          }),
      );
      return base + (loadMap[key] || 0);
    }

    targets.forEach(function (t) {
      var planned = sum(
        state.data.tasks
          .filter(function (s) {
            return (
              s.type === "study" &&
              !s.done &&
              s.course === t.course &&
              parseDate(s.date) <= parseDate(t.date)
            );
          })
          .map(function (s) {
            return s.hours;
          }),
      );
      var need = requiredHoursForTarget(t) - planned;
      var end = addDays(parseDate(t.date), t.type === "exam" ? -1 : 0);
      var from = new Date(
        Math.max(today().getTime(), addDays(end, -5).getTime()),
      );

      while (need > 0 && end >= from) {
        var best = null;
        for (var d = new Date(from); d <= end; d = addDays(d, 1)) {
          var key = iso(d);
          if (loadOn(key) + 0.5 > CONFIG.heavyDayHours) continue;
          if (!best || loadOn(key) < loadOn(best)) best = key;
        }
        if (!best) break;
        var hours = Math.min(1, need);
        if (hours < 0.5) hours = 0.5;
        loadMap[best] = (loadMap[best] || 0) + hours;
        created.push({
          title: "Prepare: " + t.title,
          course: t.course,
          date: best,
          hours: hours,
          type: "study",
        });
        need -= hours;
      }
    });

    if (!created.length) {
      notify("Your plan already covers upcoming deadlines.");
      return;
    }

    var btn = $("autoPlan");
    if (btn) btn.disabled = true;
    created
      .reduce(function (chain, item) {
        return chain.then(function () {
          return createTask(item);
        });
      }, Promise.resolve())
      .then(function () {
        notify("Added " + created.length + " study session(s).");
      })
      .catch(function (err) {
        if (!err || err.message !== "unauthorized")
          notify("Could not auto-plan all sessions.");
      })
      .then(function () {
        if (btn) btn.disabled = false;
        renderAll();
      });
  }

  function stopTimerInterval() {
    if (state.timer.id != null) {
      clearInterval(state.timer.id);
      state.timer.id = null;
    }
    state.timer.running = false;
  }

  function toggleTimer() {
    if (state.timer.running) {
      stopTimerInterval();
      renderTimer();
      return;
    }
    state.timer.running = true;
    state.timer.endAt = Date.now() + state.timer.remaining * 1000;
    renderTimer();

    state.timer.id = setInterval(function () {
      state.timer.remaining = Math.max(
        0,
        Math.round((state.timer.endAt - Date.now()) / 1000),
      );

      if (state.timer.remaining <= 0) {
        stopTimerInterval();
        if (state.timer.mode === "focus") {
          state.timer.sessions += 1;
          if (!state.demo) {
            var taskSel = $("timerTask");
            var selectedTaskId =
              taskSel && taskSel.value ? taskSel.value : null;
            request(CONFIG.base + "/focus", {
              method: "POST",
              body: JSON.stringify({
                minutes: CONFIG.focusMin,
                taskId: selectedTaskId,
              }),
            }).catch(function () {});
          }
          state.timer.mode = "break";
          state.timer.remaining = CONFIG.breakMin * 60;
          notify(
            "Focus session complete! Take a " +
              CONFIG.breakMin +
              "-minute break.",
          );
        } else {
          state.timer.mode = "focus";
          state.timer.remaining = CONFIG.focusMin * 60;
          notify("Break over! Ready for another focus session.");
        }
      }
      renderTimer();
    }, 1000);
  }

  function resetTimer() {
    stopTimerInterval();
    state.timer.mode = "focus";
    state.timer.remaining = CONFIG.focusMin * 60;
    renderTimer();
  }

  function openTaskModal() {
    var modal = $("taskModal");
    if (!modal) return;
    var courseSel = $("taskCourse");
    if (courseSel) {
      courseSel.innerHTML = state.data.courses
        .map(function (c) {
          return (
            '<option value="' +
            esc(c.code) +
            '">' +
            esc(c.code + " — " + c.name) +
            "</option>"
          );
        })
        .join("");
    }
    var titleInput = $("taskTitle");
    if (titleInput) titleInput.value = "";
    var dateInput = $("taskDate");
    if (dateInput) dateInput.value = iso(today());
    var hoursInput = $("taskHours");
    if (hoursInput) hoursInput.value = "1";
    var typeSel = $("taskType");
    if (typeSel) typeSel.value = "study";
    modal.classList.remove("hidden");
    if (titleInput) titleInput.focus();
  }

  function closeTaskModal() {
    var modal = $("taskModal");
    if (modal) modal.classList.add("hidden");
  }

  function saveTaskModal() {
    var title = ($("taskTitle") ? $("taskTitle").value : "").trim();
    var course = $("taskCourse") ? $("taskCourse").value : "";
    var date = $("taskDate") ? $("taskDate").value : "";
    var hours = Number($("taskHours") ? $("taskHours").value : 1) || 1;
    var type = $("taskType") ? $("taskType").value : "study";

    if (!title) {
      notify("Please enter a task title.");
      return;
    }
    if (!date) {
      notify("Please choose a date.");
      return;
    }
    if (!course && state.data.courses[0]) {
      course = state.data.courses[0].code;
    }

    var saveBtn = $("modalSave");
    if (saveBtn) saveBtn.disabled = true;
    run(
      createTask({
        title: title,
        course: course,
        date: date,
        hours: Math.max(0.5, hours),
        type: TYPE_LABEL[type] ? type : "study",
      }).then(closeTaskModal),
      "Task added.",
    ).then(function () {
      if (saveBtn) saveBtn.disabled = false;
    });
  }

  function init() {
    state.weekStart = startOfWeek(today());

    var prev = $("prevWeek");
    if (prev)
      prev.addEventListener("click", function () {
        state.weekStart = addDays(state.weekStart, -7);
        renderHeader();
        renderKpis();
        renderWeek();
        renderLoad();
        renderDonut();
      });

    var next = $("nextWeek");
    if (next)
      next.addEventListener("click", function () {
        state.weekStart = addDays(state.weekStart, 7);
        renderHeader();
        renderKpis();
        renderWeek();
        renderLoad();
        renderDonut();
      });

    var todayBtn = $("todayBtn");
    if (todayBtn)
      todayBtn.addEventListener("click", function () {
        state.weekStart = startOfWeek(today());
        renderHeader();
        renderKpis();
        renderWeek();
        renderLoad();
        renderDonut();
      });

    var autoBtn = $("autoPlan");
    if (autoBtn) autoBtn.addEventListener("click", autoPlan);

    var addBtn = $("addTaskBtn");
    if (addBtn) addBtn.addEventListener("click", openTaskModal);

    var closeBtn = $("modalClose");
    if (closeBtn) closeBtn.addEventListener("click", closeTaskModal);

    var cancelBtn = $("modalCancel");
    if (cancelBtn) cancelBtn.addEventListener("click", closeTaskModal);

    var saveBtn = $("modalSave");
    if (saveBtn) saveBtn.addEventListener("click", saveTaskModal);

    var tabs = $("taskTabs");
    if (tabs)
      tabs.addEventListener("click", function (e) {
        var b = e.target.closest("[data-tab]");
        if (!b) return;
        state.tab = b.getAttribute("data-tab");
        renderTabs();
        renderTasks();
      });

    var filter = $("taskFilter");
    if (filter)
      filter.addEventListener("input", function () {
        renderTasks();
      });

    var courseFilter = $("courseFilter");
    if (courseFilter)
      courseFilter.addEventListener("change", function () {
        renderTasks();
      });

    var weekGrid = $("weekGrid");
    if (weekGrid)
      weekGrid.addEventListener("click", function (e) {
        var b = e.target.closest("[data-toggle]");
        if (!b) return;
        var t = findTask(b.getAttribute("data-toggle"));
        if (!t) return;
        run(setDone(t.id, !t.done));
      });

    var taskList = $("taskList");
    if (taskList)
      taskList.addEventListener("change", function (e) {
        var chk = e.target.closest("[data-check]");
        if (!chk) return;
        run(setDone(chk.getAttribute("data-check"), chk.checked));
      });

    if (taskList)
      taskList.addEventListener("click", function (e) {
        var del = e.target.closest("[data-del]");
        if (!del) return;
        run(deleteTask(del.getAttribute("data-del")), "Task deleted.");
      });

    var tStart = $("timerStart");
    if (tStart) tStart.addEventListener("click", toggleTimer);

    var tReset = $("timerReset");
    if (tReset) tReset.addEventListener("click", resetTimer);

    load()
      .then(function () {
        if (!state.weekStart) state.weekStart = startOfWeek(today());
        renderAll();
      })
      .catch(function (err) {
        window.api.showLoadError(err);
      });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
