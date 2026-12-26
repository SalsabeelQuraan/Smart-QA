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
    langKey: "qa-lang",
    heavyDayHours: 6,
    warnLoadHours: 4,
    urgentDays: 2,
    lookaheadDays: 10,
    defaultExamHours: 4,
    defaultDeadlineHours: 2,
    msPerDay: 86400000,
    focusMin: 25,
    breakMin: 5,
    useSampleOnError: !!(window.api && window.api.demoEnabled()),
  };

  var DAY_KEYS = [
    "planner.daySun",
    "planner.dayMon",
    "planner.dayTue",
    "planner.dayWed",
    "planner.dayThu",
    "planner.dayFri",
    "planner.daySat",
  ];
  var COLORS = [
    "sec",
    "emerald-500",
    "amber-400",
    "violet-500",
    "err",
    "slate-400",
  ];
  var TYPE_KEYS = {
    study: "planner.typeStudy",
    deadline: "planner.typeDeadline",
    exam: "planner.typeExam",
  };
  var TYPE_ICON = {
    study: "menu_book",
    deadline: "assignment",
    exam: "school",
  };

  var i18n = null;
  var prefsSeq = 0;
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
  var sum = window.qa.sum;
  var readStore = window.qaStore.read;

  function t(key, params) {
    if (!i18n || typeof i18n.t !== "function") return key;
    return i18n.t(key, params);
  }

  function dayLabel(dayIndex) {
    return t(DAY_KEYS[dayIndex] || DAY_KEYS[0]);
  }

  function typeLabel(type) {
    return t(TYPE_KEYS[type] || TYPE_KEYS.study);
  }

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
    if (!s) return 0;
    return Math.round((parseDate(s) - today()) / CONFIG.msPerDay);
  }

  function fmtDate(s, withYear) {
    if (!s) return "";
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
    if (n < 0) return t("planner.whenOverdue", { days: Math.abs(n) });
    if (n === 0) return t("planner.whenToday");
    if (n === 1) return t("planner.whenTomorrow");
    return t("planner.whenInDays", { days: n });
  }

  function weekDates() {
    var out = [];
    for (var i = 0; i < 7; i++) out.push(addDays(state.weekStart, i));
    return out;
  }

  function inWeek(taskItem) {
    if (!taskItem.date) return false;
    var d = parseDate(taskItem.date);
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

    var own = (raw.tasks || []).map(function (taskItem) {
      return {
        id: taskItem.id,
        title: taskItem.title || "",
        course: taskItem.course || taskItem.courseCode || "",
        date: toDay(taskItem.date || taskItem.dueDate || ""),
        hours: Number(taskItem.hours) || 1,
        type: TYPE_KEYS[taskItem.type] ? taskItem.type : "study",
        done: !!taskItem.done,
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
    return window.api
      .request(CONFIG.base)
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
        state.data.tasks.forEach(function (taskItem) {
          if (typeof taskItem.id === "number") {
            state.nextId = Math.max(state.nextId, taskItem.id + 1);
          }
        });
        notify(t("planner.demoMode"));
      });
  }

  function findTask(id) {
    return state.data.tasks.filter(function (taskItem) {
      return String(taskItem.id) === String(id);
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
    return window.api
      .request(CONFIG.base + "/tasks", {
        method: "POST",
        body: JSON.stringify(task),
      })
      .then(function (res) {
        var created = normalize({ tasks: [res.task || res] }).tasks[0];
        state.data.tasks.push(created);
        return created;
      });
  }

  function setDone(id, done) {
    var taskItem = findTask(id);
    if (!taskItem) return Promise.resolve();
    if (taskItem.readonly) {
      notify(t("planner.readonlyNotice"));
      return Promise.resolve();
    }
    if (state.demo) {
      taskItem.done = done;
      saveDemo();
      return Promise.resolve();
    }
    return window.api
      .request(CONFIG.base + "/tasks/" + encodeURIComponent(id), {
        method: "PUT",
        body: JSON.stringify({ done: done }),
      })
      .then(function () {
        taskItem.done = done;
      });
  }

  function deleteTask(id) {
    var taskItem = findTask(id);
    if (!taskItem || taskItem.readonly) return Promise.resolve();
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
    return window.api
      .request(CONFIG.base + "/tasks/" + encodeURIComponent(id), {
        method: "DELETE",
      })
      .then(done);
  }

  function weekTasks() {
    return state.data.tasks.filter(inWeek);
  }

  function studyHours(list) {
    return sum(
      list
        .filter(function (taskItem) {
          return taskItem.type === "study";
        })
        .map(function (taskItem) {
          return taskItem.hours;
        }),
    );
  }

  function upcomingDeadlines() {
    return state.data.tasks
      .filter(function (taskItem) {
        return (
          (taskItem.type === "deadline" || taskItem.type === "exam") &&
          !taskItem.done &&
          taskItem.date &&
          daysUntil(taskItem.date) >= 0
        );
      })
      .sort(function (a, b) {
        return parseDate(a.date) - parseDate(b.date);
      });
  }

  function overdue() {
    return state.data.tasks.filter(function (taskItem) {
      return (
        !taskItem.done &&
        taskItem.date &&
        daysUntil(taskItem.date) < 0 &&
        taskItem.type !== "exam"
      );
    });
  }

  function dayLoad(d) {
    return sum(
      state.data.tasks
        .filter(function (taskItem) {
          return taskItem.date === iso(d) && taskItem.type === "study";
        })
        .map(function (taskItem) {
          return taskItem.hours;
        }),
    );
  }

  function requiredHoursForTarget(taskItem) {
    if (taskItem.hasProfHours && Number(taskItem.hours) > 0) {
      return Number(taskItem.hours);
    }
    return taskItem.type === "exam"
      ? CONFIG.defaultExamHours
      : CONFIG.defaultDeadlineHours;
  }

  function gapForTarget(taskItem) {
    var planned = sum(
      state.data.tasks
        .filter(function (s) {
          return (
            s.type === "study" &&
            !s.done &&
            s.course === taskItem.course &&
            s.date &&
            parseDate(s.date) <= parseDate(taskItem.date)
          );
        })
        .map(function (s) {
          return s.hours;
        }),
    );
    return requiredHoursForTarget(taskItem) - planned;
  }

  function renderHeader() {
    document.title = t("planner.pageTitle");

    var end = addDays(state.weekStart, 6);
    var label = $("weekLabel");
    if (label) {
      label.textContent =
        fmtDate(iso(state.weekStart)) + " – " + fmtDate(iso(end), true);
    }

    var meta = $("meta");
    if (meta) {
      var wt = weekTasks();
      var open = wt.filter(function (taskItem) {
        return !taskItem.done;
      }).length;
      meta.textContent = [
        state.data.term,
        t("planner.metaSummary", { count: wt.length, open: open }),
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
        wt.filter(function (taskItem) {
          return taskItem.done;
        }),
      ),
      1,
    );
    var pct = planned ? Math.round((doneH / planned) * 100) : 0;
    var due = wt.filter(function (taskItem) {
      return (
        (taskItem.type === "deadline" || taskItem.type === "exam") &&
        !taskItem.done
      );
    }).length;
    var late = overdue().length;

    el.innerHTML =
      kpi(
        "schedule",
        t("planner.kpiPlannedTitle"),
        t("planner.loadHoursSuffix", { hours: planned }),
        t("planner.kpiPlannedSub"),
        "",
      ) +
      kpi(
        "task_alt",
        t("planner.kpiDoneTitle"),
        t("planner.loadHoursSuffix", { hours: doneH }),
        t("planner.kpiDoneSub", { pct: pct }),
        pct >= 70 ? "good" : "",
      ) +
      kpi(
        "event_upcoming",
        t("planner.kpiDueTitle"),
        due,
        t("planner.kpiDueSub"),
        due >= 3 ? "warn" : "",
      ) +
      kpi(
        "running_with_errors",
        t("planner.kpiOverdueTitle"),
        late,
        late ? t("planner.kpiOverdueYes") : t("planner.kpiOverdueNo"),
        late ? "bad" : "good",
      );
  }

  function chipClass(taskItem) {
    if (taskItem.done) return "bg-sec text-onpri";
    if (taskItem.overdueTag) return "bg-err text-onpri ring-1 ring-err";
    if (taskItem.type === "exam") return "bg-err text-onpri";
    if (taskItem.type === "deadline") return "bg-acc text-onpri";
    return "bg-sec text-onpri";
  }

  function renderWeek() {
    var el = $("weekGrid");
    if (!el) return;
    var t0 = iso(today());

    el.innerHTML = weekDates()
      .map(function (d) {
        var key = iso(d);
        var items = state.data.tasks.filter(function (taskItem) {
          return taskItem.date === key;
        });
        var isToday = key === t0;
        var load = window.qa.round(
          sum(
            items
              .filter(function (taskItem) {
                return taskItem.type === "study";
              })
              .map(function (taskItem) {
                return taskItem.hours;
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
          esc(dayLabel(d.getDay())) +
          "</span>" +
          '<span class="text-sm font-bold text-pri">' +
          d.getDate() +
          "</span></div>" +
          (items.length
            ? items
                .map(function (taskItem) {
                  var tip = taskItem.readonly
                    ? t("planner.tipReadonly", {
                        title: taskItem.title,
                        course: taskItem.course,
                        hours: taskItem.hours,
                        overduePart: taskItem.overdueTag
                          ? t("planner.tipOverdueSuffix")
                          : "",
                      })
                    : t("planner.tipEditable", {
                        title: taskItem.title,
                        course: taskItem.course,
                        hours: taskItem.hours,
                        action: taskItem.done
                          ? t("planner.actionReopen")
                          : t("planner.actionComplete"),
                      });
                  return (
                    '<button type="button" data-toggle="' +
                    esc(taskItem.id) +
                    '" aria-pressed="' +
                    (taskItem.done ? "true" : "false") +
                    '" class="text-start rounded px-1.5 py-1 text-[11px] leading-tight ' +
                    chipClass(taskItem) +
                    '" title="' +
                    esc(tip) +
                    '">' +
                    '<span class="font-bold block truncate">' +
                    esc(taskItem.course) +
                    (taskItem.overdueTag
                      ? esc(t("planner.badgeOverdueSuffix"))
                      : "") +
                    "</span>" +
                    '<span class="block truncate' +
                    (taskItem.done ? " line-through" : "") +
                    '" data-user>' +
                    esc(taskItem.title) +
                    "</span></button>"
                  );
                })
                .join("")
            : '<span class="text-[11px] text-onv opacity-60">' +
              esc(t("planner.freeDay")) +
              "</span>") +
          (load
            ? '<span class="mt-auto text-[10px] font-semibold text-onv">' +
              esc(t("planner.dayStudyLoad", { hours: load })) +
              "</span>"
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
      var heavyNames = heavy
        .map(function (d) {
          return dayLabel(d.getDay());
        })
        .join(", ");
      warn.innerHTML = heavy.length
        ? '<div class="flex gap-2 p-3 rounded-lg bg-errc text-err text-sm"><span class="material-symbols-outlined">warning</span>' +
          "<div><b>" +
          esc(t("planner.heavyLoadTitle", { days: heavyNames })) +
          "</b>" +
          '<p class="text-xs">' +
          esc(t("planner.heavyLoadDesc", { max: CONFIG.heavyDayHours })) +
          "</p></div></div>"
        : "";
    }
  }

  function renderCourseFilter() {
    var sel = $("courseFilter");
    if (!sel) return;
    var cur = sel.value || "all";
    var exists =
      cur === "all" ||
      state.data.courses.some(function (c) {
        return c.code === cur;
      });
    if (!exists) cur = "all";
    sel.innerHTML =
      '<option value="all">' +
      esc(t("planner.allCourses")) +
      "</option>" +
      state.data.courses
        .map(function (c) {
          return (
            '<option value="' +
            esc(c.code) +
            '" data-user>' +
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
      .filter(function (taskItem) {
        if (state.tab === "done" && !taskItem.done) return false;
        if (
          state.tab !== "all" &&
          state.tab !== "done" &&
          taskItem.type !== state.tab
        ) {
          return false;
        }
        if (state.tab !== "done" && state.tab !== "all" && taskItem.done) {
          return false;
        }
        if (course !== "all" && taskItem.course !== course) return false;
        if (
          q &&
          (taskItem.title + " " + taskItem.course).toLowerCase().indexOf(q) < 0
        ) {
          return false;
        }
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
      { key: "all", label: t("planner.tabAll"), count: all.length },
      {
        key: "study",
        label: t("planner.tabStudy"),
        count: all.filter(function (taskItem) {
          return taskItem.type === "study" && !taskItem.done;
        }).length,
      },
      {
        key: "deadline",
        label: t("planner.tabDeadlines"),
        count: all.filter(function (taskItem) {
          return taskItem.type === "deadline" && !taskItem.done;
        }).length,
      },
      {
        key: "exam",
        label: t("planner.tabExams"),
        count: all.filter(function (taskItem) {
          return taskItem.type === "exam" && !taskItem.done;
        }).length,
      },
      {
        key: "done",
        label: t("planner.tabDone"),
        count: all.filter(function (taskItem) {
          return taskItem.done;
        }).length,
      },
    ];
    el.innerHTML = tabs
      .map(function (tabItem) {
        var on = state.tab === tabItem.key;
        return (
          '<button type="button" data-tab="' +
          tabItem.key +
          '" aria-pressed="' +
          (on ? "true" : "false") +
          '" class="px-3 py-1.5 rounded-lg text-sm font-semibold ' +
          (on ? "bg-pri text-onpri" : "bg-low text-onv hover:bg-high") +
          '">' +
          esc(tabItem.label) +
          ' <span class="text-[11px] opacity-75">' +
          tabItem.count +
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
        '<div class="p-8 text-center text-onv text-sm">' +
        esc(t("planner.noTasksFound")) +
        "</div>";
    } else {
      el.innerHTML = list
        .map(function (taskItem) {
          var n = daysUntil(taskItem.date);
          var late = !taskItem.done && n < 0 && taskItem.type !== "exam";
          var typeCls =
            taskItem.type === "exam"
              ? "bg-errc text-err"
              : taskItem.type === "deadline"
                ? "bg-high text-pri"
                : "bg-high text-onv";
          return (
            '<div class="flex items-center gap-3 p-3 rounded-lg bg-low' +
            (taskItem.done ? " opacity-60" : "") +
            '">' +
            (taskItem.readonly
              ? '<span class="material-symbols-outlined text-onv text-base" title="' +
                esc(t("planner.fromScheduleTitle")) +
                '">lock</span>'
              : '<input type="checkbox" data-check="' +
                esc(taskItem.id) +
                '" class="w-4 h-4 accent-[rgb(var(--sec))]" aria-label="' +
                esc(t("planner.markDoneAria")) +
                '"' +
                (taskItem.done ? " checked" : "") +
                "/>") +
            '<span class="material-symbols-outlined text-sec">' +
            TYPE_ICON[taskItem.type] +
            "</span>" +
            '<div class="flex-1 min-w-0"><div class="font-semibold text-pri truncate' +
            (taskItem.done ? " line-through" : "") +
            '" data-user>' +
            esc(taskItem.title) +
            "</div>" +
            '<div class="text-[11px] text-onv flex flex-wrap gap-x-2"><span class="font-semibold text-' +
            courseColor(taskItem.course) +
            '">' +
            esc(taskItem.course) +
            "</span>" +
            "<span>" +
            fmtDate(taskItem.date) +
            "</span><span>" +
            esc(t("planner.loadHoursSuffix", { hours: taskItem.hours })) +
            "</span>" +
            (late
              ? '<span class="text-err font-semibold">' +
                esc(when(n)) +
                "</span>"
              : !taskItem.done && n >= 0 && n <= CONFIG.urgentDays
                ? '<span class="text-pri font-semibold">' +
                  esc(when(n)) +
                  "</span>"
                : "") +
            "</div></div>" +
            (taskItem.overdueTag || late
              ? '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-errc text-err">' +
                esc(t("planner.badgeOverdue")) +
                "</span>"
              : "") +
            '<span class="hidden sm:inline px-2 py-0.5 rounded-md text-[11px] font-semibold ' +
            typeCls +
            '">' +
            esc(typeLabel(taskItem.type)) +
            "</span>" +
            (taskItem.readonly
              ? ""
              : '<button type="button" data-del="' +
                esc(taskItem.id) +
                '" class="p-1.5 rounded-lg hover:bg-high text-err" title="' +
                esc(t("planner.deleteTitle")) +
                '" aria-label="' +
                esc(t("planner.deleteTitle")) +
                '"><span class="material-symbols-outlined">delete</span></button>') +
            "</div>"
          );
        })
        .join("");
    }
    var foot = $("tfoot");
    if (foot) {
      foot.textContent = t("planner.showingTasks", {
        shown: list.length,
        total: state.data.tasks.length,
      });
    }
  }

  function renderTimerTasks() {
    var sel = $("timerTask");
    if (!sel) return;
    var cur = sel.value;
    var open = state.data.tasks.filter(function (taskItem) {
      return taskItem.type === "study" && !taskItem.done;
    });
    sel.innerHTML =
      '<option value="" class="text-pri bg-card">' +
      esc(t("planner.noTaskSelected")) +
      "</option>" +
      open
        .map(function (taskItem) {
          return (
            '<option value="' +
            esc(taskItem.id) +
            '" class="text-pri bg-card" data-user>' +
            esc(taskItem.course + " — " + taskItem.title) +
            "</option>"
          );
        })
        .join("");
    sel.value = cur;
  }

  function renderTimer() {
    var modeEl = $("timerMode");
    if (modeEl) {
      modeEl.textContent =
        (state.timer.mode === "focus"
          ? t("planner.timerFocus")
          : t("planner.timerBreak")) +
        (state.timer.sessions
          ? t("planner.timerSessionsSuffix", { count: state.timer.sessions })
          : "");
    }

    var disp = $("timerDisplay");
    if (disp) {
      var secs = Math.max(0, state.timer.remaining);
      disp.textContent = pad(Math.floor(secs / 60)) + ":" + pad(secs % 60);
    }

    var startBtn = $("timerStart");
    if (startBtn) {
      startBtn.textContent = state.timer.running
        ? t("planner.timerPause")
        : t("planner.timerStart");
    }
  }

  function renderReco() {
    var el = $("reco");
    if (!el) return;
    var up = upcomingDeadlines();
    var title, text;
    var late = overdue();

    var needyGap = 0;
    var needy = up.filter(function (taskItem) {
      var n = daysUntil(taskItem.date);
      if (n > CONFIG.lookaheadDays) return false;
      var gap = gapForTarget(taskItem);
      if (gap > 0) {
        needyGap = gap;
        return true;
      }
      return false;
    })[0];

    if (late.length) {
      title =
        late.length === 1
          ? t("planner.recoOverdueTitleSingular")
          : t("planner.recoOverdueTitlePlural", { count: late.length });
      text = t("planner.recoOverdueText", {
        items: late
          .slice(0, 2)
          .map(function (taskItem) {
            return taskItem.course + " " + taskItem.title;
          })
          .join(", "),
      });
    } else if (needy) {
      title = t("planner.recoNeedyTitle", {
        course: needy.course,
        title: needy.title,
      });
      text = t("planner.recoNeedyText", {
        when: when(daysUntil(needy.date)),
        gap: window.qa.round(needyGap, 1),
      });
    } else if (up[0]) {
      title = t("planner.recoOnTrackTitle");
      text = t("planner.recoOnTrackText", {
        course: up[0].course,
        title: up[0].title,
        when: when(daysUntil(up[0].date)),
      });
    } else {
      title = t("planner.recoNothingTitle");
      text = t("planner.recoNothingText");
    }
    el.innerHTML =
      '<div class="flex justify-between text-[11px]"><span class="px-2 py-0.5 rounded-full bg-high text-onv font-semibold">' +
      esc(t("planner.recoBadge")) +
      "</span>" +
      '<span class="material-symbols-outlined text-sec">auto_awesome</span></div>' +
      '<div class="text-lg font-semibold text-pri">' +
      esc(title) +
      "</div>" +
      '<p class="text-sm text-onv" data-user>' +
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
            : h >= CONFIG.warnLoadHours
              ? "bg-acc"
              : "bg-sec";
        return (
          '<div class="flex items-center gap-2 text-xs"><span class="w-10 font-semibold text-onv truncate">' +
          esc(dayLabel(d.getDay())) +
          "</span>" +
          '<div class="flex-1 h-2 rounded-full bg-high overflow-hidden"><div class="h-full rounded-full ' +
          bar +
          '" style="width:' +
          window.qa.clamp((h / max) * 100, 0, 100) +
          '%"></div></div>' +
          '<span class="w-12 text-end font-semibold text-pri">' +
          esc(t("planner.loadHoursSuffix", { hours: h })) +
          "</span></div>"
        );
      })
      .join("");
  }

  function renderDonut() {
    var byCourse = {};
    weekTasks().forEach(function (taskItem) {
      if (taskItem.type === "study" && taskItem.course) {
        byCourse[taskItem.course] =
          (byCourse[taskItem.course] || 0) + (Number(taskItem.hours) || 0);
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
          title: t("planner.donutPointTitle", {
            code: c.code,
            hours: c.hoursPerWeek,
          }),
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
                  esc(
                    t("planner.legendHoursShare", {
                      hours: c.hoursPerWeek,
                      pct: Math.round((c.hoursPerWeek / total) * 100),
                    }),
                  ) +
                  "</span></div>"
                );
              })
              .join("")
          : '<p class="text-sm text-onv">' +
            esc(t("planner.noStudyRecorded")) +
            "</p>";
    }
  }

  function renderDeadlines() {
    var list = upcomingDeadlines();
    var count = $("deadlineCount");
    if (count) count.textContent = list.length;
    var el = $("deadlines");
    if (!el) return;
    if (!list.length) {
      el.innerHTML =
        '<p class="text-sm text-onv">' +
        esc(t("planner.noUpcomingDeadlines")) +
        "</p>";
      return;
    }

    el.innerHTML = list
      .slice(0, 5)
      .map(function (taskItem) {
        var n = daysUntil(taskItem.date);
        var urgent = n <= CONFIG.urgentDays;
        return (
          '<div class="flex items-center gap-2 p-3 rounded-lg ' +
          (urgent ? "bg-errc text-err" : "bg-low") +
          ' text-sm">' +
          '<span class="material-symbols-outlined ' +
          (urgent ? "" : "text-sec") +
          '">' +
          TYPE_ICON[taskItem.type] +
          "</span>" +
          '<div class="flex-1 min-w-0"><div class="font-semibold truncate ' +
          (urgent ? "" : "text-pri") +
          '" data-user>' +
          esc(taskItem.title) +
          "</div>" +
          '<div class="text-[11px] ' +
          (urgent ? "" : "text-onv") +
          '">' +
          esc(taskItem.course) +
          " · " +
          fmtDate(taskItem.date) +
          (taskItem.hasProfHours
            ? " · " +
              esc(t("planner.loadHoursSuffix", { hours: taskItem.hours }))
            : "") +
          "</div></div>" +
          '<span class="text-[11px] font-bold whitespace-nowrap">' +
          esc(when(n)) +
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

  function logFocusSession(taskId) {
    if (state.demo) {
      saveDemo();
      return;
    }
    window.api
      .request(CONFIG.base + "/focus", {
        method: "POST",
        body: JSON.stringify({
          minutes: CONFIG.focusMin,
          taskId: taskId || null,
        }),
      })
      .catch(function () {});
  }

  function tickTimer() {
    if (!state.timer.running) return;
    state.timer.remaining--;
    if (state.timer.remaining <= 0) {
      if (state.timer.mode === "focus") {
        state.timer.sessions++;
        var sel = $("timerTask");
        logFocusSession(sel ? sel.value : null);
        state.timer.mode = "break";
        state.timer.remaining = CONFIG.breakMin * 60;
        notify(t("planner.focusCompleteToast"));
      } else {
        state.timer.mode = "focus";
        state.timer.remaining = CONFIG.focusMin * 60;
        notify(t("planner.breakOverToast"));
      }
    }
    renderTimer();
  }

  function toggleTimer() {
    state.timer.running = !state.timer.running;
    if (state.timer.running && !state.timer.id) {
      state.timer.id = setInterval(tickTimer, 1000);
    } else if (!state.timer.running && state.timer.id) {
      clearInterval(state.timer.id);
      state.timer.id = null;
    }
    renderTimer();
  }

  function resetTimer() {
    if (state.timer.id) {
      clearInterval(state.timer.id);
      state.timer.id = null;
    }
    state.timer.running = false;
    state.timer.mode = "focus";
    state.timer.remaining = CONFIG.focusMin * 60;
    renderTimer();
  }

  function openModal() {
    var modal = $("taskModal");
    if (!modal) return;
    var courseSel = $("taskCourse");
    if (courseSel) {
      courseSel.innerHTML = state.data.courses
        .map(function (c) {
          return (
            '<option value="' +
            esc(c.code) +
            '" data-user>' +
            esc(c.code + " — " + c.name) +
            "</option>"
          );
        })
        .join("");
    }
    var titleEl = $("taskTitle");
    if (titleEl) titleEl.value = "";
    var dateEl = $("taskDate");
    if (dateEl) dateEl.value = iso(today());
    var hoursEl = $("taskHours");
    if (hoursEl) hoursEl.value = "1.5";
    var typeEl = $("taskType");
    if (typeEl) typeEl.value = "study";

    modal.classList.remove("hidden");
    if (titleEl) titleEl.focus();
  }

  function closeModal() {
    var modal = $("taskModal");
    if (modal) modal.classList.add("hidden");
  }

  function saveModalTask() {
    var titleEl = $("taskTitle");
    var title = titleEl ? titleEl.value.trim() : "";
    if (!title) {
      notify(t("planner.errMissingTitle"));
      if (titleEl) titleEl.focus();
      return;
    }
    var course = $("taskCourse") ? $("taskCourse").value : "";
    var date = toDay($("taskDate") ? $("taskDate").value : "") || iso(today());
    var rawHours = Number($("taskHours") ? $("taskHours").value : 1);
    var hours =
      Number.isFinite(rawHours) && rawHours > 0 ? Math.min(rawHours, 24) : 1;
    var type = $("taskType") ? $("taskType").value : "study";
    if (!TYPE_KEYS[type]) type = "study";

    createTask({
      title: title,
      course: course,
      date: date,
      hours: hours,
      type: type,
    })
      .then(function () {
        closeModal();
        notify(t("planner.taskAddedToast"));
        renderAll();
      })
      .catch(function (err) {
        notify((err && err.message) || t("planner.errAddTask"));
      });
  }

  function autoPlan() {
    var targets = upcomingDeadlines().filter(function (taskItem) {
      return daysUntil(taskItem.date) <= CONFIG.lookaheadDays;
    });
    if (!targets.length) {
      notify(t("planner.noAutoPlanTargets", { days: CONFIG.lookaheadDays }));
      return;
    }

    var days = weekDates().filter(function (d) {
      return daysUntil(iso(d)) >= 0;
    });
    if (!days.length) days = weekDates();

    var extra = {};
    function loadOn(d) {
      return dayLoad(d) + (extra[iso(d)] || 0);
    }

    var slots = [];
    targets.forEach(function (taskItem) {
      var gap = gapForTarget(taskItem);
      if (gap <= 0) return;

      var remaining = gap;
      while (remaining >= 0.5) {
        var slotHours = Math.min(2, window.qa.round(remaining, 1));
        var bestDay =
          days
            .filter(function (d) {
              return parseDate(iso(d)) <= parseDate(taskItem.date);
            })
            .sort(function (a, b) {
              return loadOn(a) - loadOn(b);
            })[0] || days[0];

        extra[iso(bestDay)] = (extra[iso(bestDay)] || 0) + slotHours;
        remaining = window.qa.round(remaining - slotHours, 1);
        slots.push({
          title: t("planner.prepPrefix", { title: taskItem.title }),
          course: taskItem.course,
          date: iso(bestDay),
          hours: slotHours,
          type: "study",
        });
      }
    });

    if (!slots.length) {
      notify(t("planner.nothingToAutoPlan"));
      return;
    }

    var createdCount = 0;
    var chain = slots.reduce(function (acc, slot) {
      return acc.then(function () {
        return createTask(slot).then(function () {
          createdCount++;
        });
      });
    }, Promise.resolve());

    chain
      .then(function () {
        notify(
          createdCount === 1
            ? t("planner.autoPlanAddedSingular")
            : t("planner.autoPlanAddedPlural", { count: createdCount }),
        );
        renderAll();
      })
      .catch(function () {
        notify(t("planner.errAutoPlan"));
        renderAll();
      });
  }

  function on(id, evt, fn) {
    var el = $(id);
    if (el) el.addEventListener(evt, fn);
  }

  function loadAndRender() {
    return load()
      .then(renderAll)
      .catch(function (err) {
        window.api.showLoadError(err, loadAndRender);
      });
  }

  async function init() {
    var savedLang = readStore(CONFIG.langKey) === "ar" ? "ar" : "en";
    if (window.qaI18n && typeof window.qaI18n.init === "function") {
      i18n = await window.qaI18n.init(savedLang);
    }

    state.weekStart = startOfWeek(today());

    on("prevWeek", "click", function () {
      state.weekStart = addDays(state.weekStart, -7);
      renderAll();
    });
    on("nextWeek", "click", function () {
      state.weekStart = addDays(state.weekStart, 7);
      renderAll();
    });
    on("todayBtn", "click", function () {
      state.weekStart = startOfWeek(today());
      renderAll();
    });
    on("autoPlan", "click", autoPlan);
    on("addTaskBtn", "click", openModal);

    on("modalClose", "click", closeModal);
    on("modalCancel", "click", closeModal);
    on("modalSave", "click", saveModalTask);
    var modal = $("taskModal");
    if (modal) {
      modal.addEventListener("click", function (e) {
        if (e.target === modal) closeModal();
      });
    }
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") closeModal();
    });

    on("taskFilter", "input", renderTasks);
    on("courseFilter", "change", renderTasks);

    var tabs = $("taskTabs");
    if (tabs) {
      tabs.addEventListener("click", function (e) {
        var b = e.target.closest("[data-tab]");
        if (!b) return;
        state.tab = b.getAttribute("data-tab");
        renderTabs();
        renderTasks();
      });
    }

    var wg = $("weekGrid");
    if (wg) {
      wg.addEventListener("click", function (e) {
        var b = e.target.closest("[data-toggle]");
        if (!b) return;
        var taskItem = findTask(b.getAttribute("data-toggle"));
        if (!taskItem) return;
        setDone(taskItem.id, !taskItem.done).then(renderAll);
      });
    }

    var tl = $("taskList");
    if (tl) {
      tl.addEventListener("click", function (e) {
        var chk = e.target.closest("[data-check]");
        if (chk) {
          setDone(chk.getAttribute("data-check"), !!chk.checked).then(
            renderAll,
          );
          return;
        }
        var del = e.target.closest("[data-del]");
        if (del) {
          deleteTask(del.getAttribute("data-del")).then(renderAll);
        }
      });
    }

    on("timerStart", "click", toggleTimer);
    on("timerReset", "click", resetTimer);

    window.addEventListener("beforeunload", function () {
      if (state.timer.id) {
        clearInterval(state.timer.id);
        state.timer.id = null;
      }
    });

    window.addEventListener("qa:prefs", async function (e) {
      var nextLang = e && e.detail && e.detail.lang;
      if (!nextLang || !i18n || typeof i18n.setLang !== "function") return;
      var seq = ++prefsSeq;
      await i18n.setLang(nextLang);
      if (seq === prefsSeq) renderAll();
    });

    loadAndRender();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
