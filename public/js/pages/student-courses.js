/* Smart QA - public/js/pages/student-courses.js
   Student courses: term selector, search, grid/list view toggle, status tabs, course cards,
   weekly schedule, course details panel, learning outcomes progress, upcoming deadlines
   and announcements.

   Matches student/courses.html (IDs: termSelect, courseSearch, viewToggle, viewIc, viewTxt,
   meta, kpis, courseTabs, courseGrid, tfoot, schedule, courseDetails, clos, deadlineCount,
   deadlines, announcements).

     GET /api/student/courses?term=<term> -> {
       terms: ['Fall 2026', ...], term: 'Fall 2026',
       courses: [{ id, code, name, professor, credits, room, progress (0-100), grade (0-100),
                   attendanceRate?, components?, componentsEditable?, status ('active'|'completed'),
                   nextClass?, description?,
                   schedule: [{ day: 0-4 (Sun-Thu), start: 'HH:MM', end: 'HH:MM', room? }],
                   clos: [{ code, text, pct }] }],
       deadlines: [{ id, course (code), title, due (ISO), type ('assignment'|'quiz'|'exam'), hours? }],
       overdue?: [{ id, course (code), title, due (ISO), type ('assignment'|'quiz'|'exam'), hours? }],
       announcements: [{ id, course (code), title, text, date }]
     }
   If the server is unreachable the page runs in demo mode with sample data.
*/
(function () {
  "use strict";

  var CONFIG = {
    endpoint: "/api/student/courses",
    tokenKey: "qa-token",
    viewKey: "qa-courses-view",
    startHour: 8,
    endHour: 17,
    useSampleOnError: !!(window.api && window.api.demoEnabled()),
  };

  var DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu"];
  var PALETTE = [
    "bg-sec",
    "bg-emerald-500",
    "bg-amber-400",
    "bg-violet-500",
    "bg-err",
    "bg-slate-500",
  ];
  var TEXT_ON = [
    "text-onpri",
    "text-white",
    "text-slate-900",
    "text-white",
    "text-white",
    "text-white",
  ];

  var state = {
    data: null,
    term: "",
    tab: "all",
    selected: null,
    view: "grid",
    demo: false,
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
  function writeStore(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch (e) {}
  }

  function mean(a) {
    return Array.isArray(a) && a.length
      ? a.reduce(function (s, v) {
          return s + Number(v || 0);
        }, 0) / a.length
      : 0;
  }

  function formatDate(d, withTime) {
    var date = new Date(d);
    if (isNaN(date.getTime())) return "";
    var opts = { day: "2-digit", month: "short" };
    if (withTime) {
      opts.hour = "2-digit";
      opts.minute = "2-digit";
    }
    return date.toLocaleString(
      document.documentElement.lang === "ar" ? "ar" : "en-GB",
      opts,
    );
  }

  function daysUntil(d) {
    var date = new Date(d);
    if (isNaN(date.getTime())) return null;
    var today = new Date();
    today.setHours(0, 0, 0, 0);
    var target = new Date(date);
    target.setHours(0, 0, 0, 0);
    return Math.round((target - today) / 86400000);
  }

  function toMinutes(hhmm) {
    var p = String(hhmm || "0:0").split(":");
    return (parseInt(p[0], 10) || 0) * 60 + (parseInt(p[1], 10) || 0);
  }

  function sampleData() {
    function ahead(n, h) {
      var d = new Date();
      d.setDate(d.getDate() + n);
      d.setHours(h || 23, 59, 0, 0);
      return d.toISOString();
    }
    function ago(n) {
      var d = new Date();
      d.setDate(d.getDate() - n);
      return d.toISOString();
    }
    return {
      terms: ["Fall 2026", "Spring 2026"],
      term: "Fall 2026",
      courses: [
        {
          id: 1,
          code: "CS301",
          name: "Database Systems",
          professor: "Dr. Hala Mansour",
          credits: 3,
          room: "IT-204",
          progress: 68,
          grade: 84,
          attendanceRate: 92,
          componentsEditable: false,
          components: [
            { id: "midterm", title: "Midterm", weight: 30, score: 83.3 },
            { id: "project", title: "Project", weight: 20, score: 90 },
          ],
          status: "active",
          description:
            "Relational model, SQL, normalization, indexing and transactions.",
          schedule: [
            { day: 0, start: "09:00", end: "10:30" },
            { day: 2, start: "09:00", end: "10:30" },
          ],
          clos: [
            { code: "CLO1", text: "Explain core database concepts", pct: 92 },
            { code: "CLO2", text: "Apply normalization techniques", pct: 81 },
            { code: "CLO3", text: "Write complex SQL queries", pct: 76 },
            {
              code: "CLO4",
              text: "Compare relational and NoSQL models",
              pct: 48,
            },
          ],
        },
        {
          id: 2,
          code: "CS350",
          name: "Software Engineering",
          professor: "Dr. Samer Odeh",
          credits: 3,
          room: "IT-110",
          progress: 61,
          grade: 78,
          attendanceRate: 88,
          componentsEditable: true,
          components: [],
          status: "active",
          description:
            "Requirements, design patterns, testing and agile teamwork.",
          schedule: [
            { day: 1, start: "11:00", end: "12:30" },
            { day: 3, start: "11:00", end: "12:30" },
          ],
          clos: [
            { code: "CLO1", text: "Gather and document requirements", pct: 88 },
            { code: "CLO2", text: "Apply design patterns", pct: 72 },
            { code: "CLO3", text: "Design and run test plans", pct: 58 },
          ],
        },
        {
          id: 3,
          code: "CS320",
          name: "Computer Networks",
          professor: "Dr. Rami Khoury",
          credits: 3,
          room: "IT-305",
          progress: 55,
          grade: 71,
          attendanceRate: 80,
          componentsEditable: true,
          components: [{ id: "quiz1", title: "Quiz 1", weight: 15, score: 75 }],
          status: "active",
          description:
            "Layered architectures, TCP/IP, routing and network security basics.",
          schedule: [
            { day: 0, start: "13:00", end: "14:30" },
            { day: 2, start: "13:00", end: "14:30" },
          ],
          clos: [
            {
              code: "CLO1",
              text: "Describe the OSI and TCP/IP models",
              pct: 80,
            },
            { code: "CLO2", text: "Configure basic routing", pct: 52 },
          ],
        },
        {
          id: 4,
          code: "MATH240",
          name: "Discrete Mathematics",
          professor: "Dr. Lina Saleh",
          credits: 3,
          room: "SC-102",
          progress: 72,
          grade: 90,
          attendanceRate: 95,
          componentsEditable: true,
          components: [],
          status: "active",
          description:
            "Logic, sets, relations, graphs and counting techniques.",
          schedule: [
            { day: 1, start: "09:00", end: "10:00" },
            { day: 3, start: "09:00", end: "10:00" },
            { day: 4, start: "10:00", end: "11:00" },
          ],
          clos: [
            {
              code: "CLO1",
              text: "Use propositional and predicate logic",
              pct: 94,
            },
            { code: "CLO2", text: "Solve counting problems", pct: 85 },
          ],
        },
        {
          id: 5,
          code: "ENG210",
          name: "Technical Writing",
          professor: "Dr. Dana Haddad",
          credits: 2,
          room: "AR-021",
          progress: 100,
          grade: 88,
          attendanceRate: 96,
          componentsEditable: false,
          components: [],
          status: "completed",
          description: "Reports, documentation and professional communication.",
          schedule: [],
          clos: [
            { code: "CLO1", text: "Write clear technical reports", pct: 90 },
          ],
        },
      ],
      deadlines: [
        {
          id: 1,
          course: "CS301",
          title: "Assignment 3: Normalization",
          due: ahead(2),
          type: "assignment",
        },
        {
          id: 2,
          course: "CS350",
          title: "Quiz 2",
          due: ahead(4, 11),
          type: "quiz",
        },
        {
          id: 3,
          course: "CS320",
          title: "Midterm Exam",
          due: ahead(8, 13),
          type: "exam",
        },
        {
          id: 4,
          course: "MATH240",
          title: "Problem Set 5",
          due: ahead(11),
          type: "assignment",
        },
      ],
      overdue: [],
      announcements: [
        {
          id: 1,
          course: "CS301",
          title: "Lab moved to Room IT-210",
          text: "Next week's lab will be held in IT-210.",
          date: ago(1),
        },
        {
          id: 2,
          course: "CS320",
          title: "Midterm topics posted",
          text: "Chapters 1–5 are included. See the resources page.",
          date: ago(3),
        },
      ],
    };
  }

  function normalize(raw) {
    raw = raw || {};
    return {
      terms: raw.terms || (raw.term ? [raw.term] : []),
      term: raw.term || "",
      courses: (raw.courses || []).map(function (c) {
        var att =
          c.attendanceRate != null ? c.attendanceRate : c.attendance_rate;
        var editable =
          c.componentsEditable != null
            ? !!c.componentsEditable
            : c.components_editable != null
              ? !!c.components_editable
              : true;
        return {
          id: c.id,
          code: c.code || "",
          name: c.name || c.title || "",
          professor: c.professor || c.instructor || "",
          credits: Number(c.credits) || 0,
          room: c.room || "",
          progress: window.qa.clamp(Number(c.progress) || 0, 0, 100),
          grade: c.grade != null ? Number(c.grade) : null,
          attendanceRate: att != null ? Number(att) : null,
          components: Array.isArray(c.components) ? c.components : [],
          componentsEditable: editable,
          status: c.status || "active",
          description: c.description || "",
          schedule: c.schedule || [],
          clos: c.clos || [],
        };
      }),
      deadlines: raw.deadlines || [],
      overdue: raw.overdue || [],
      announcements: raw.announcements || [],
    };
  }

  function load(term) {
    return window.api
      .get(CONFIG.endpoint, { term: term })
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

  function colorIndex(code) {
    var idx = state.data.courses
      .map(function (c) {
        return c.code;
      })
      .indexOf(code);
    return (idx < 0 ? 0 : idx) % PALETTE.length;
  }

  function findCourse(id) {
    return state.data.courses.filter(function (c) {
      return String(c.id) === String(id);
    })[0];
  }

  function filteredCourses() {
    var q = ($("courseSearch") ? $("courseSearch").value : "")
      .trim()
      .toLowerCase();
    return state.data.courses.filter(function (c) {
      if (state.tab !== "all" && c.status !== state.tab) return false;
      if (
        q &&
        (c.code + " " + c.name + " " + c.professor).toLowerCase().indexOf(q) < 0
      )
        return false;
      return true;
    });
  }

  function gradeLetter(g) {
    if (g == null) return "—";
    if (g >= 90) return "A";
    if (g >= 85) return "B+";
    if (g >= 80) return "B";
    if (g >= 75) return "C+";
    if (g >= 70) return "C";
    if (g >= 60) return "D";
    return "F";
  }

  function renderHeader() {
    var sel = $("termSelect");
    if (sel) {
      sel.innerHTML = state.data.terms
        .map(function (t) {
          return (
            '<option value="' +
            esc(t) +
            '"' +
            (t === state.term ? " selected" : "") +
            ">" +
            esc(t) +
            "</option>"
          );
        })
        .join("");
    }
    var meta = $("meta");
    if (meta) {
      var active = state.data.courses.filter(function (c) {
        return c.status === "active";
      });
      var credits = active.reduce(function (s, c) {
        return s + c.credits;
      }, 0);
      meta.textContent = [
        state.term,
        active.length + " active courses",
        credits + " credit hours",
      ]
        .filter(Boolean)
        .join(" · ");
    }
  }

  function renderKpis() {
    var el = $("kpis");
    if (!el) return;
    var cs = state.data.courses;
    var active = cs.filter(function (c) {
      return c.status === "active";
    });
    var credits = active.reduce(function (s, c) {
      return s + c.credits;
    }, 0);
    var grades = active
      .filter(function (c) {
        return c.grade != null;
      })
      .map(function (c) {
        return c.grade;
      });
    var avg = Math.round(mean(grades));
    var progress = Math.round(
      mean(
        active.map(function (c) {
          return c.progress;
        }),
      ),
    );
    var due = state.data.deadlines.filter(function (d) {
      var n = daysUntil(d.due);
      return n != null && n >= 0 && n <= 7;
    }).length;

    el.innerHTML =
      kpi(
        "menu_book",
        "Active courses",
        active.length,
        credits + " credit hours",
        "",
      ) +
      kpi(
        "grade",
        "Average grade",
        grades.length ? avg + "%" : "—",
        grades.length ? gradeLetter(avg) + " overall" : "No grades yet",
        avg >= 85 ? "good" : avg && avg < 70 ? "warn" : "",
      ) +
      kpi(
        "trending_up",
        "Term progress",
        progress + "%",
        "Across active courses",
        "",
      ) +
      kpi(
        "event_upcoming",
        "Due this week",
        due,
        "Assignments, quizzes and exams",
        due >= 3 ? "warn" : "",
      );
  }

  function renderTabs() {
    var el = $("courseTabs");
    if (!el) return;
    var cs = state.data.courses;
    var tabs = [
      { key: "all", label: "All", count: cs.length },
      {
        key: "active",
        label: "Active",
        count: cs.filter(function (c) {
          return c.status === "active";
        }).length,
      },
      {
        key: "completed",
        label: "Completed",
        count: cs.filter(function (c) {
          return c.status === "completed";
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

  function nextClassLabel(c) {
    if (!c.schedule.length) return "No scheduled classes";
    var s = c.schedule.slice().sort(function (a, b) {
      return a.day - b.day || toMinutes(a.start) - toMinutes(b.start);
    })[0];
    return (
      DAYS.slice(0, 5)
        .filter(function (_, i) {
          return c.schedule.some(function (x) {
            return x.day === i;
          });
        })
        .join(" / ") +
      " · " +
      s.start +
      "–" +
      s.end
    );
  }

  function applyViewToggle() {
    var grid = $("courseGrid");
    if (grid)
      grid.className =
        state.view === "list"
          ? "grid grid-cols-1 gap-3"
          : "grid grid-cols-1 md:grid-cols-2 gap-3";
    var ic = $("viewIc");
    if (ic) ic.textContent = state.view === "list" ? "grid_view" : "view_list";
    var tx = $("viewTxt");
    if (tx) tx.textContent = state.view === "list" ? "Grid View" : "List View";
    var btn = $("viewToggle");
    if (btn)
      btn.setAttribute(
        "aria-pressed",
        state.view === "list" ? "true" : "false",
      );
  }

  function renderCourses() {
    var el = $("courseGrid");
    if (!el) return;
    var list = filteredCourses();
    applyViewToggle();

    if (!list.length) {
      el.innerHTML =
        '<div class="col-span-full p-8 text-center text-onv text-sm">No courses match your filters.</div>';
    } else {
      el.innerHTML = list
        .map(function (c) {
          var ci = colorIndex(c.code);
          var gCls =
            c.grade == null
              ? "text-onv"
              : c.grade >= 85
                ? "text-emerald-600"
                : c.grade >= 70
                  ? "text-pri"
                  : "text-err";
          var isSel = state.selected === c.id;
          var sel = isSel
            ? " ring-1 ring-sec bg-high"
            : " bg-low hover:bg-high";
          var done = c.status === "completed";
          return (
            '<button type="button" data-course="' +
            esc(c.id) +
            '" aria-pressed="' +
            (isSel ? "true" : "false") +
            '" class="text-start p-4 rounded-xl flex flex-col gap-3 transition-colors' +
            sel +
            '">' +
            '<div class="flex items-start justify-between gap-2"><div class="flex items-center gap-3 min-w-0">' +
            '<span class="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ' +
            PALETTE[ci] +
            " " +
            TEXT_ON[ci] +
            '"><span class="material-symbols-outlined">menu_book</span></span>' +
            '<div class="min-w-0"><div class="text-[11px] font-semibold text-onv">' +
            esc(c.code) +
            " · " +
            esc(c.credits) +
            " cr</div>" +
            '<div class="font-semibold text-pri truncate" data-user>' +
            esc(c.name) +
            "</div></div></div>" +
            '<div class="text-end shrink-0"><div class="text-xl font-bold ' +
            gCls +
            '">' +
            (c.grade != null ? esc(Math.round(c.grade)) + "%" : "—") +
            "</div>" +
            '<div class="text-[10px] uppercase text-onv">' +
            gradeLetter(c.grade) +
            "</div></div></div>" +
            '<div class="text-xs text-onv flex flex-col gap-0.5"><span class="flex items-center gap-1" data-user><span class="material-symbols-outlined" style="font-size:16px">person</span>' +
            esc(c.professor || "—") +
            "</span>" +
            '<span class="flex items-center gap-1"><span class="material-symbols-outlined" style="font-size:16px">schedule</span>' +
            esc(nextClassLabel(c)) +
            "</span></div>" +
            '<div><div class="flex justify-between text-[11px] font-semibold mb-1"><span class="text-onv">' +
            (done ? "Completed" : "Progress") +
            '</span><span class="text-pri">' +
            c.progress +
            "%</span></div>" +
            '<div class="h-2 rounded-full bg-high overflow-hidden"><div class="h-full rounded-full ' +
            (done ? "bg-emerald-500" : "bg-sec") +
            '" style="width:' +
            c.progress +
            '%"></div></div></div></button>'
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
        state.data.courses.length +
        " courses";
  }

  function renderSchedule() {
    var el = $("schedule");
    if (!el) return;
    var courses = state.data.courses.filter(function (c) {
      return c.status === "active" && c.schedule.length;
    });
    if (!courses.length) {
      el.innerHTML =
        '<div class="col-span-full p-6 text-center text-onv text-sm">No scheduled classes this term.</div>';
      return;
    }

    var hours = [];
    var lo = CONFIG.startHour,
      hi = CONFIG.endHour;
    courses.forEach(function (c) {
      c.schedule.forEach(function (s) {
        lo = Math.min(lo, Math.floor(toMinutes(s.start) / 60));
        hi = Math.max(hi, Math.ceil(toMinutes(s.end) / 60));
      });
    });
    for (var h = lo; h < hi; h++) hours.push(h);

    var grid = {};
    courses.forEach(function (c) {
      c.schedule.forEach(function (s) {
        var start = toMinutes(s.start),
          end = toMinutes(s.end);
        for (var h2 = Math.floor(start / 60); h2 * 60 < end; h2++) {
          var key = s.day + "-" + h2;
          (grid[key] = grid[key] || []).push({
            course: c,
            first: h2 === Math.floor(start / 60),
            slot: s,
          });
        }
      });
    });

    var html =
      "<div></div>" +
      DAYS.map(function (d) {
        return '<div class="font-semibold text-onv py-1">' + d + "</div>";
      }).join("");
    hours.forEach(function (h) {
      html +=
        '<div class="text-onv font-semibold flex items-start justify-center pt-1">' +
        (h < 10 ? "0" : "") +
        h +
        ":00</div>";
      for (var d = 0; d < 5; d++) {
        var cell = grid[d + "-" + h];
        if (!cell) {
          html += '<div class="h-12 rounded bg-low"></div>';
          continue;
        }
        var e = cell[0];
        var clash = cell.length > 1;
        var ci = colorIndex(e.course.code);
        html +=
          '<div class="h-12 rounded px-1 py-0.5 flex flex-col justify-center text-start overflow-hidden ' +
          PALETTE[ci] +
          " " +
          TEXT_ON[ci] +
          (clash ? " ring-2 ring-err" : "") +
          '" title="' +
          esc(
            e.course.name +
              " · " +
              e.slot.start +
              "–" +
              e.slot.end +
              (e.slot.room || e.course.room
                ? " · " + (e.slot.room || e.course.room)
                : ""),
          ) +
          '">' +
          (e.first
            ? '<span class="font-bold leading-tight">' +
              esc(
                cell
                  .map(function (x) {
                    return x.course.code;
                  })
                  .join(" / "),
              ) +
              '</span><span class="text-[10px] opacity-90 leading-tight">' +
              esc(e.slot.room || e.course.room) +
              "</span>"
            : "") +
          "</div>";
      }
    });
    el.style.gridTemplateColumns = "56px repeat(5,1fr)";
    el.innerHTML = html;
  }

  function openComponentScoresModal(courseObj) {
    var list = Array.isArray(courseObj.components) ? courseObj.components : [];
    var bodyHtml = list
      .map(function (comp, idx) {
        var label = comp.title || comp.name || "Component " + (idx + 1);
        return (
          '<label class="flex flex-col gap-1 text-xs font-semibold text-onv">' +
          esc(label) +
          (comp.weight != null
            ? " (weight " + esc(comp.weight) + "% · score 0–100%)"
            : " (score 0–100%)") +
          '<input type="number" step="any" min="0" max="100" name="comp_' +
          idx +
          '" value="' +
          esc(comp.score != null ? comp.score : "") +
          '" placeholder="0 - 100" class="' +
          window.modal.INPUT +
          '"/></label>'
        );
      })
      .join("");

    window.modal.open(
      "Enter component scores (%) — " + courseObj.code,
      '<p class="text-xs text-onv mb-2">Enter each component score as a percentage from 0 to 100.</p><div class="flex flex-col gap-3">' +
        bodyHtml +
        "</div>",
      function (m) {
        var updated = list.map(function (comp, idx) {
          var inp = m.querySelector('[name="comp_' + idx + '"]');
          var val = inp && inp.value !== "" ? Number(inp.value) : null;
          return Object.assign({}, comp, { score: val });
        });
        return window.api
          .put(
            "/api/student/courses/" +
              encodeURIComponent(courseObj.id) +
              "/components",
            { components: updated },
          )
          .then(function () {
            notify("Scores updated.");
            return fetchAndRender(state.term);
          });
      },
      { saveText: "Save" },
    );
  }

  function openManageComponentsModal(courseObj) {
    var existing = Array.isArray(courseObj.components)
      ? courseObj.components
      : [];
    var rowsInit = existing.length
      ? existing.map(function (comp, idx) {
          return {
            name: comp.title || comp.name || "Component " + (idx + 1),
            weight: comp.weight != null ? comp.weight : "",
            score: comp.score != null ? comp.score : "",
          };
        })
      : [{ name: "", weight: "", score: "" }];

    function rowTemplate(r, idx) {
      return (
        '<div data-comprow class="grid grid-cols-12 gap-2 items-end p-2 rounded-lg bg-low">' +
        '<label class="col-span-5 flex flex-col gap-1 text-[11px] font-semibold text-onv">Name' +
        '<input type="text" data-cname value="' +
        esc(r.name) +
        '" placeholder="e.g. Midterm" class="' +
        window.modal.INPUT +
        ' !py-1.5 text-xs"/></label>' +
        '<label class="col-span-3 flex flex-col gap-1 text-[11px] font-semibold text-onv">Weight %' +
        '<input type="number" step="any" min="1" max="100" data-cweight value="' +
        esc(r.weight) +
        '" placeholder="30" class="' +
        window.modal.INPUT +
        ' !py-1.5 text-xs"/></label>' +
        '<label class="col-span-3 flex flex-col gap-1 text-[11px] font-semibold text-onv">Score %' +
        '<input type="number" step="any" min="0" max="100" data-cscore value="' +
        esc(r.score) +
        '" placeholder="0-100" class="' +
        window.modal.INPUT +
        ' !py-1.5 text-xs"/></label>' +
        '<button type="button" data-rmcomp="' +
        idx +
        '" class="col-span-1 py-1.5 rounded-lg bg-errc text-err text-xs font-bold" title="Remove">×</button>' +
        "</div>"
      );
    }

    var content =
      '<p class="text-xs text-onv">Create grading components for this standalone course (total weight up to 100%, scores from 0 to 100%).</p>' +
      '<div data-compcontainer class="flex flex-col gap-2">' +
      rowsInit.map(rowTemplate).join("") +
      "</div>" +
      '<button type="button" data-addcomp class="mt-2 px-3 py-1.5 rounded-lg bg-high text-pri text-xs font-semibold hover:opacity-80">+ Add component</button>';

    var w = window.modal.open(
      "Manage components — " + courseObj.code,
      content,
      function (m) {
        var rowEls = Array.prototype.slice.call(
          m.querySelectorAll("[data-comprow]"),
        );
        var built = [];
        for (var i = 0; i < rowEls.length; i++) {
          var nameVal = rowEls[i].querySelector("[data-cname]").value.trim();
          var wRaw = rowEls[i].querySelector("[data-cweight]").value;
          var sRaw = rowEls[i].querySelector("[data-cscore]").value;
          if (!nameVal && wRaw === "" && sRaw === "") continue;
          if (!nameVal) {
            return Promise.reject(
              new Error("Each component must have a name."),
            );
          }
          var weightNum = Number(wRaw);
          if (
            !Number.isFinite(weightNum) ||
            weightNum <= 0 ||
            weightNum > 100
          ) {
            return Promise.reject(
              new Error("Weight must be between 1 and 100."),
            );
          }
          var scoreNum = null;
          if (sRaw !== "") {
            scoreNum = Number(sRaw);
            if (!Number.isFinite(scoreNum) || scoreNum < 0 || scoreNum > 100) {
              return Promise.reject(
                new Error("Score must be between 0 and 100."),
              );
            }
          }
          built.push({
            name: nameVal,
            title: nameVal,
            weight: weightNum,
            score: scoreNum,
          });
        }
        if (!built.length) {
          return Promise.reject(
            new Error("Add at least one component before saving."),
          );
        }
        var totalWeight = built.reduce(function (acc, item) {
          return acc + item.weight;
        }, 0);
        if (Math.round(totalWeight * 100) / 100 > 100) {
          return Promise.reject(new Error("Total weight cannot exceed 100%."));
        }

        return window.api
          .put(
            "/api/student/courses/" +
              encodeURIComponent(courseObj.id) +
              "/components",
            { components: built },
          )
          .then(function () {
            notify("Components saved.");
            return fetchAndRender(state.term);
          });
      },
      { saveText: "Save" },
    );

    w.addEventListener("click", function (e) {
      var addBtn = e.target.closest("[data-addcomp]");
      if (addBtn) {
        var container = w.querySelector("[data-compcontainer]");
        if (!container) return;
        var temp = document.createElement("div");
        temp.innerHTML = rowTemplate(
          { name: "", weight: "", score: "" },
          container.children.length,
        );
        container.appendChild(temp.firstChild);
        return;
      }

      var rmBtn = e.target.closest("[data-rmcomp]");
      if (rmBtn) {
        var rEl = rmBtn.closest("[data-comprow]");
        if (rEl) rEl.remove();
      }
    });
  }

  function renderDetails() {
    var el = $("courseDetails");
    if (!el) return;
    var c = findCourse(state.selected);
    if (!c) {
      el.innerHTML =
        '<p class="text-onv text-sm">Select a course to see its details.</p>';
      return;
    }

    var row = function (k, v, isUserData) {
      return (
        '<div class="flex justify-between gap-3"><span class="text-onv">' +
        k +
        '</span><span class="font-semibold text-pri text-end"' +
        (isUserData ? " data-user" : "") +
        ">" +
        v +
        "</span></div>"
      );
    };

    var hasComponents = Array.isArray(c.components) && c.components.length > 0;
    var actionButtonsHtml = "";
    if (c.componentsEditable) {
      if (hasComponents) {
        actionButtonsHtml +=
          '<button type="button" data-scores="' +
          esc(c.id) +
          '" class="px-3 py-2 rounded-lg bg-low text-pri text-sm font-semibold hover:bg-high">Enter component scores</button>' +
          '<button type="button" data-managecomps="' +
          esc(c.id) +
          '" class="px-3 py-2 rounded-lg bg-low text-pri text-xs font-semibold hover:bg-high">Edit / add components</button>';
      } else {
        actionButtonsHtml +=
          '<button type="button" data-managecomps="' +
          esc(c.id) +
          '" class="px-3 py-2 rounded-lg bg-low text-pri text-sm font-semibold hover:bg-high">Create components</button>';
      }
    }

    el.innerHTML =
      '<div><div class="text-[11px] font-semibold text-onv">' +
      esc(c.code) +
      '</div><div class="font-semibold text-pri" data-user>' +
      esc(c.name) +
      "</div></div>" +
      (c.description
        ? '<p class="text-xs text-onv" data-user>' + esc(c.description) + "</p>"
        : "") +
      row("Instructor", esc(c.professor || "—"), true) +
      row("Credits", esc(c.credits)) +
      row("Room", esc(c.room || "—")) +
      row("Schedule", esc(nextClassLabel(c))) +
      (c.attendanceRate != null
        ? row("Attendance", esc(Math.round(c.attendanceRate)) + "%")
        : "") +
      row(
        "Current grade",
        c.grade != null
          ? esc(Math.round(c.grade)) + "% (" + gradeLetter(c.grade) + ")"
          : "—",
      ) +
      actionButtonsHtml +
      '<div class="flex gap-2 pt-1"><a href="resources.html?course=' +
      encodeURIComponent(c.id) +
      '" class="flex-1 text-center px-3 py-2 rounded-lg bg-high text-pri text-sm font-semibold hover:opacity-80">Resources</a>' +
      '<a href="grades.html?course=' +
      encodeURIComponent(c.id) +
      '" class="flex-1 text-center px-3 py-2 rounded-lg bg-pri text-onpri text-sm font-semibold hover:opacity-90">Grades</a></div>' +
      '<button type="button" data-leave="' +
      esc(c.id) +
      '" class="px-3 py-2 rounded-lg bg-errc text-err text-sm font-semibold hover:opacity-80">Leave course</button>';
  }

  function renderClos() {
    var el = $("clos");
    if (!el) return;
    var c = findCourse(state.selected);
    var list;
    if (c) {
      list = c.clos.map(function (x) {
        return { code: x.code, text: x.text, pct: Number(x.pct) || 0 };
      });
    } else {
      var map = {};
      state.data.courses
        .filter(function (x) {
          return x.status === "active";
        })
        .forEach(function (course) {
          course.clos.forEach(function (x) {
            var key = course.code + " · " + x.code;
            map[key] = { code: key, text: x.text, pct: Number(x.pct) || 0 };
          });
        });
      list = Object.keys(map)
        .map(function (k) {
          return map[k];
        })
        .sort(function (a, b) {
          return a.pct - b.pct;
        })
        .slice(0, 6);
    }
    if (!list.length) {
      el.innerHTML =
        '<p class="text-sm text-onv">No learning outcome data yet.</p>';
      return;
    }

    el.innerHTML = list
      .map(function (x) {
        var bar =
          x.pct >= 75
            ? "bg-emerald-500"
            : x.pct >= 50
              ? "bg-amber-400"
              : "bg-err";
        return (
          '<div><div class="flex justify-between gap-2 text-xs font-semibold mb-1"><span class="text-pri">' +
          esc(x.code) +
          ' <span class="text-onv font-normal" data-user>' +
          esc(x.text) +
          '</span></span><span class="text-onv">' +
          x.pct +
          "%</span></div>" +
          '<div class="h-2 rounded-full bg-high overflow-hidden"><div class="h-full rounded-full ' +
          bar +
          '" style="width:' +
          window.qa.clamp(x.pct, 0, 100) +
          '%"></div></div></div>'
        );
      })
      .join("");
  }

  function renderDeadlines() {
    var c = findCourse(state.selected);
    var isAr = document.documentElement.lang === "ar";
    var awaitingLabel = isAr ? "بانتظار الرصد" : "Awaiting grade";

    var overdueList = (state.data.overdue || [])
      .filter(function (d) {
        return !c || d.course === c.code;
      })
      .sort(function (a, b) {
        return new Date(b.due) - new Date(a.due);
      });

    var upcomingList = state.data.deadlines
      .filter(function (d) {
        var n = daysUntil(d.due);
        if (n == null || n < 0) return false;
        return !c || d.course === c.code;
      })
      .sort(function (a, b) {
        return new Date(a.due) - new Date(b.due);
      });

    var count = $("deadlineCount");
    if (count) count.textContent = overdueList.length + upcomingList.length;
    var el = $("deadlines");
    if (!el) return;
    if (!overdueList.length && !upcomingList.length) {
      el.innerHTML = '<p class="text-sm text-onv">No upcoming deadlines.</p>';
      return;
    }

    var icons = { assignment: "assignment", quiz: "quiz", exam: "school" };

    var overdueHtml = overdueList
      .map(function (d) {
        return (
          '<div class="flex items-center gap-2 p-3 rounded-lg bg-errc text-err border border-err/30 text-sm">' +
          '<span class="material-symbols-outlined">' +
          (icons[d.type] || "event") +
          "</span>" +
          '<div class="flex-1 min-w-0"><div class="font-semibold truncate" data-user>' +
          esc(d.title) +
          "</div>" +
          '<div class="text-[11px] opacity-90">' +
          esc(d.course) +
          " · " +
          formatDate(d.due) +
          (d.hours ? " · " + esc(d.hours) + "h" : "") +
          "</div></div>" +
          '<span class="text-[11px] font-bold px-2 py-0.5 rounded bg-err text-white whitespace-nowrap">' +
          esc(awaitingLabel) +
          "</span></div>"
        );
      })
      .join("");

    var upcomingHtml = upcomingList
      .slice(0, 6)
      .map(function (d) {
        var n = daysUntil(d.due);
        var urgent = n <= 2;
        var when =
          n === 0 ? "Today" : n === 1 ? "Tomorrow" : "In " + n + " days";
        return (
          '<div class="flex items-center gap-2 p-3 rounded-lg ' +
          (urgent ? "bg-errc text-err" : "bg-low") +
          ' text-sm">' +
          '<span class="material-symbols-outlined ' +
          (urgent ? "" : "text-sec") +
          '">' +
          (icons[d.type] || "event") +
          "</span>" +
          '<div class="flex-1 min-w-0"><div class="font-semibold truncate ' +
          (urgent ? "" : "text-pri") +
          '" data-user>' +
          esc(d.title) +
          "</div>" +
          '<div class="text-[11px] ' +
          (urgent ? "" : "text-onv") +
          '">' +
          esc(d.course) +
          " · " +
          formatDate(d.due) +
          (d.hours ? " · " + esc(d.hours) + "h" : "") +
          "</div></div>" +
          '<span class="text-[11px] font-bold whitespace-nowrap">' +
          when +
          "</span></div>"
        );
      })
      .join("");

    el.innerHTML = overdueHtml + upcomingHtml;
  }

  function renderAnnouncements() {
    var el = $("announcements");
    if (!el) return;
    var c = findCourse(state.selected);
    var list = state.data.announcements
      .filter(function (a) {
        return !c || a.course === c.code;
      })
      .sort(function (a, b) {
        return new Date(b.date) - new Date(a.date);
      });
    if (!list.length) {
      el.innerHTML = '<p class="text-sm text-onv">No announcements.</p>';
      return;
    }

    el.innerHTML = list
      .slice(0, 5)
      .map(function (a) {
        return (
          '<div class="p-3 rounded-lg bg-low text-sm"><div class="flex justify-between gap-2">' +
          '<span class="font-semibold text-pri" data-user>' +
          esc(a.title) +
          '</span><span class="text-[11px] text-onv whitespace-nowrap">' +
          formatDate(a.date) +
          "</span></div>" +
          '<div class="text-[11px] font-semibold text-sec">' +
          esc(a.course) +
          "</div>" +
          '<p class="text-xs text-onv mt-0.5" data-user>' +
          esc(a.text) +
          "</p></div>"
        );
      })
      .join("");
  }

  function renderAll() {
    renderHeader();
    renderKpis();
    renderTabs();
    renderCourses();
    renderSchedule();
    renderDetails();
    renderClos();
    renderDeadlines();
    renderAnnouncements();
  }

  function renderSelection() {
    renderCourses();
    renderDetails();
    renderClos();
    renderDeadlines();
    renderAnnouncements();
  }

  function fetchAndRender(term) {
    return load(term).then(function (d) {
      state.data = d;
      state.term = d.term || term || "";
      state.selected = null;
      renderAll();
    });
  }

  function init() {
    state.view = readStore(CONFIG.viewKey) === "list" ? "list" : "grid";

    var join = $("joinCourse");
    if (join)
      join.addEventListener("click", function () {
        window.modal.open(
          "Join a course",
          '<label class="flex flex-col gap-1 text-xs font-semibold text-onv">Join code (from your professor)' +
            '<input name="code" autocomplete="off" class="' +
            window.modal.INPUT +
            ' uppercase"/></label>',
          function (m) {
            return window.api
              .post("/api/student/enroll", {
                joinCode: m.querySelector("[name=code]").value,
              })
              .then(function () {
                notify("You joined the course.");
                return fetchAndRender(state.term);
              });
          },
          { saveText: "Join" },
        );
      });

    var det = $("courseDetails");
    if (det)
      det.addEventListener("click", function (e) {
        var sc = e.target.closest("[data-scores]");
        if (sc) {
          var courseObj = findCourse(sc.getAttribute("data-scores"));
          if (
            !courseObj ||
            !courseObj.componentsEditable ||
            !courseObj.components.length
          )
            return;
          openComponentScoresModal(courseObj);
          return;
        }

        var mc = e.target.closest("[data-managecomps]");
        if (mc) {
          var courseForComps = findCourse(mc.getAttribute("data-managecomps"));
          if (!courseForComps || !courseForComps.componentsEditable) return;
          openManageComponentsModal(courseForComps);
          return;
        }

        var b = e.target.closest("[data-leave]");
        if (!b) return;
        var c = findCourse(b.getAttribute("data-leave"));
        if (!c) return;
        window.modal.open(
          "Leave course",
          '<p class="text-sm text-onv">Leave <b>' +
            esc(c.code) +
            "</b>? Your grades, attendance and tasks for this course will be removed.</p>",
          function () {
            return window.api
              .del("/api/student/enroll/" + encodeURIComponent(c.id))
              .then(function () {
                notify("You left the course.");
                return fetchAndRender(state.term);
              });
          },
          { saveText: "Leave", danger: true },
        );
      });

    var grid = $("courseGrid");
    if (grid)
      grid.addEventListener("click", function (e) {
        var b = e.target.closest("[data-course]");
        if (!b) return;
        var course = findCourse(b.getAttribute("data-course"));
        state.selected =
          course && state.selected !== course.id ? course.id : null;
        renderSelection();
      });

    var tabs = $("courseTabs");
    if (tabs)
      tabs.addEventListener("click", function (e) {
        var b = e.target.closest("[data-tab]");
        if (!b) return;
        state.tab = b.getAttribute("data-tab");
        renderTabs();
        renderCourses();
      });

    var search = $("courseSearch");
    if (search)
      search.addEventListener("input", function () {
        if (state.data) renderCourses();
      });

    var toggle = $("viewToggle");
    if (toggle)
      toggle.addEventListener("click", function () {
        state.view = state.view === "list" ? "grid" : "list";
        writeStore(CONFIG.viewKey, state.view);
        if (state.data) renderCourses();
      });

    var term = $("termSelect");
    if (term)
      term.addEventListener("change", function () {
        fetchAndRender(term.value).catch(function (err) {
          window.api.showLoadError(err);
        });
      });

    fetchAndRender("").catch(function (err) {
      window.api.showLoadError(err);
    });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
