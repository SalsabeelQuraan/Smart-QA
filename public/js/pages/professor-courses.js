/* Smart QA - public/js/pages/professor-courses.js
   Course management for the professor dashboard: add / edit / delete course, students,
   CLOs, assessments, grades (with CSV import), attendance (+ summary), announcements (+ history),
   community (+ answers) and resources. */
(function () {
  "use strict";

  var M = window.modal;
  var A = window.api;
  var esc = M.esc;
  var INPUT = M.INPUT;

  function notify(msg) {
    A.notify(msg);
  }
  function refresh() {
    if (window.qaDashboard) window.qaDashboard.refresh(false);
  }
  function findCourse(id) {
    var list = window.qaDashboard ? window.qaDashboard.courses() : [];
    return list.filter(function (c) {
      return String(c.id) === String(id);
    })[0];
  }
  function field(label, input) {
    return (
      '<label class="flex flex-col gap-1 text-xs font-semibold text-onv">' +
      esc(label) +
      input +
      "</label>"
    );
  }
  function val(m, name) {
    var el = m.querySelector('[name="' + name + '"]');
    return el ? el.value : "";
  }
  function base(id) {
    return "/api/professor/courses/" + encodeURIComponent(id);
  }

  var DAY_MAP = {
    sun: 0,
    sunday: 0,
    mon: 1,
    monday: 1,
    tue: 2,
    tuesday: 2,
    wed: 3,
    wednesday: 3,
    thu: 4,
    thursday: 4,
  };
  var DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu"];

  function padHm(hm) {
    var parts = String(hm || "").split(":");
    if (parts.length !== 2) return String(hm || "");
    return parts[0].padStart(2, "0") + ":" + parts[1].padStart(2, "0");
  }

  function toMinutes(hm) {
    var parts = String(hm || "").split(":");
    if (parts.length !== 2) return -1;
    var h = parseInt(parts[0], 10);
    var m = parseInt(parts[1], 10);
    if (isNaN(h) || isNaN(m) || h < 0 || h > 23 || m < 0 || m > 59) return -1;
    return h * 60 + m;
  }

  function parseScheduleWithErrors(text) {
    var schedule = [];
    var invalid = [];
    String(text || "")
      .split(/\r?\n|,/)
      .map(function (part) {
        return part.trim();
      })
      .filter(Boolean)
      .forEach(function (item) {
        var m = item.match(
          /^(sun|mon|tue|wed|thu|sunday|monday|tuesday|wednesday|thursday)\s+(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})(?:\s+@?\s*(.+))?$/i,
        );
        if (!m) {
          invalid.push(item);
          return;
        }
        var startFmt = padHm(m[2]);
        var endFmt = padHm(m[3]);
        var startMin = toMinutes(startFmt);
        var endMin = toMinutes(endFmt);
        if (startMin < 0 || endMin < 0 || endMin <= startMin) {
          invalid.push(item);
          return;
        }
        schedule.push({
          day: DAY_MAP[m[1].toLowerCase()],
          start: startFmt,
          end: endFmt,
          room: m[4] ? m[4].trim() : "",
        });
      });
    return { schedule: schedule, invalid: invalid };
  }

  function formatScheduleText(sched) {
    if (!Array.isArray(sched) || !sched.length) return "";
    return sched
      .map(function (s) {
        var d = DAY_NAMES[Number(s.day)] || "";
        return (
          d +
          " " +
          (s.start || "") +
          "-" +
          (s.end || "") +
          (s.room ? " @" + s.room : "")
        ).trim();
      })
      .join(", ");
  }

  function openAddCourse() {
    var body =
      field(
        "Course code (for example CS301)",
        '<input name="code" class="' + INPUT + '"/>',
      ) +
      field("Course name", '<input name="name" class="' + INPUT + '"/>') +
      field(
        "Term * (required, for example Fall 2026)",
        '<input name="term" required class="' + INPUT + '"/>',
      ) +
      field(
        "Term start date (first day of week 1)",
        '<input name="termStart" type="date" class="' + INPUT + '"/>',
      ) +
      '<div class="grid grid-cols-2 gap-3">' +
      field(
        "Credit hours",
        '<input name="credits" type="number" min="1" max="8" value="3" class="' +
          INPUT +
          '"/>',
      ) +
      field(
        "Default room",
        '<input name="room" placeholder="e.g. IT-204" class="' + INPUT + '"/>',
      ) +
      "</div>" +
      field(
        "Weekly schedule (e.g. Sun 09:00-10:30, Tue 09:00-10:30)",
        '<input name="schedule" placeholder="Sun 09:00-10:30, Tue 09:00-10:30" class="' +
          INPUT +
          '"/>',
      );

    M.open(
      "Add course",
      body,
      function (m) {
        var term = val(m, "term").trim();
        if (!term) {
          return Promise.reject(new Error("Term is required."));
        }
        var parsedSched = parseScheduleWithErrors(val(m, "schedule"));
        if (parsedSched.invalid.length) {
          return Promise.reject(
            new Error(
              "Invalid schedule format: " +
                parsedSched.invalid.join(", ") +
                ". Use e.g. Sun 09:00-10:30 with end time after start time.",
            ),
          );
        }
        var credits = parseInt(val(m, "credits"), 10) || 3;
        return A.post("/api/professor/courses", {
          code: val(m, "code").trim(),
          name: val(m, "name").trim(),
          term: term,
          termStart: val(m, "termStart"),
          credits: credits,
          room: val(m, "room").trim(),
          schedule: parsedSched.schedule,
        }).then(function (res) {
          refresh();
          setTimeout(function () {
            if (res && res.course) showJoinCode(res.course);
          }, 0);
        });
      },
      { saveText: "Create" },
    );
  }

  function openEditCourse(id) {
    var c = findCourse(id);
    if (!c) return;
    var body =
      field(
        "Course name",
        '<input name="name" value="' +
          esc(c.name || "") +
          '" class="' +
          INPUT +
          '"/>',
      ) +
      field(
        "Term * (required)",
        '<input name="term" required value="' +
          esc(c.term || "") +
          '" class="' +
          INPUT +
          '"/>',
      ) +
      field(
        "Term start date (first day of week 1)",
        '<input name="termStart" type="date" value="' +
          esc(String(c.termStart || c.term_start || "").slice(0, 10)) +
          '" class="' +
          INPUT +
          '"/>',
      ) +
      '<div class="grid grid-cols-2 gap-3">' +
      field(
        "Credit hours",
        '<input name="credits" type="number" min="1" max="8" value="' +
          esc(c.credits || 3) +
          '" class="' +
          INPUT +
          '"/>',
      ) +
      field(
        "Default room",
        '<input name="room" value="' +
          esc(c.room || "") +
          '" class="' +
          INPUT +
          '"/>',
      ) +
      "</div>" +
      field(
        "Weekly schedule (e.g. Sun 09:00-10:30, Tue 09:00-10:30)",
        '<input name="schedule" value="' +
          esc(formatScheduleText(c.schedule)) +
          '" class="' +
          INPUT +
          '"/>',
      );

    M.open(
      "Edit course — " + (c.code || ""),
      body,
      function (m) {
        var term = val(m, "term").trim();
        if (!term) {
          return Promise.reject(new Error("Term is required."));
        }
        var parsedSched = parseScheduleWithErrors(val(m, "schedule"));
        if (parsedSched.invalid.length) {
          return Promise.reject(
            new Error(
              "Invalid schedule format: " +
                parsedSched.invalid.join(", ") +
                ". Use e.g. Sun 09:00-10:30 with end time after start time.",
            ),
          );
        }
        return A.put(base(id), {
          name: val(m, "name").trim(),
          term: term,
          termStart: val(m, "termStart"),
          credits: parseInt(val(m, "credits"), 10) || 3,
          room: val(m, "room").trim(),
          schedule: parsedSched.schedule,
        }).then(function () {
          notify("Course updated.");
          refresh();
        });
      },
      { saveText: "Save" },
    );
  }

  function showJoinCode(c) {
    M.open(
      "Course created",
      '<p class="text-sm text-onv">Give this join code to your students:</p>' +
        '<div class="text-3xl font-bold text-pri select-all tracking-widest">' +
        esc(c.joinCode) +
        "</div>",
      function () {
        return Promise.resolve();
      },
      { saveText: "Done", hideCancel: true },
    );
  }

  function openStudents(id) {
    A.get(base(id) + "/students")
      .then(function (d) {
        var students = d.students || [];
        var w = M.open(
          "Enrolled students",
          '<div data-list class="flex flex-col gap-2"></div>',
          function () {
            return Promise.resolve();
          },
          { saveText: "Close", hideCancel: true },
        );

        function render() {
          var listEl = w.querySelector("[data-list]");
          if (!listEl) return;
          listEl.innerHTML = students.length
            ? students
                .map(function (s) {
                  var uid = s.userId || s.id;
                  return (
                    '<div class="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-low text-sm">' +
                    '<div class="min-w-0"><div class="font-semibold text-pri truncate" data-user>' +
                    esc(s.name || "Student") +
                    '</div><div class="text-[11px] text-onv" data-user>' +
                    esc(s.universityId || "") +
                    "</div></div>" +
                    '<button type="button" data-rmstudent="' +
                    esc(uid) +
                    '" class="px-2.5 py-1 rounded-lg bg-errc text-err text-xs font-semibold">Remove</button></div>'
                  );
                })
                .join("")
            : '<p class="text-xs text-onv">No students enrolled yet.</p>';
        }
        render();

        w.addEventListener("click", function (e) {
          var b = e.target.closest("[data-rmstudent]");
          if (!b) return;
          var uid = b.getAttribute("data-rmstudent");
          if (!window.confirm("Remove this student from the course?")) return;
          A.del(base(id) + "/students/" + encodeURIComponent(uid))
            .then(function () {
              students = students.filter(function (s) {
                return String(s.userId || s.id) !== String(uid);
              });
              render();
              notify("Student removed.");
              refresh();
            })
            .catch(function (err) {
              notify(err.message || "Could not remove student.");
            });
        });
      })
      .catch(function (err) {
        notify(err.message || "Could not load students.");
      });
  }

  function openSetTopics(id) {
    var c = findCourse(id);
    if (!c) return;
    var text = (c.topics || [])
      .map(function (t) {
        return (
          t.name +
          " | " +
          (t.week || "") +
          ((t.keywords || []).length ? " | " + t.keywords.join(", ") : "")
        );
      })
      .join("\n");
    var body =
      '<p class="text-xs text-onv">One topic per line: <b>Name | week | keywords (optional)</b>, for example <b>Normalization | 6 | 1NF, 2NF, BCNF</b></p>' +
      '<textarea name="topics" rows="8" class="' +
      INPUT +
      '">' +
      esc(text) +
      "</textarea>";
    M.open("Set syllabus topics", body, function (m) {
      var topics = val(m, "topics")
        .split(/\r?\n/)
        .map(function (line) {
          var p = line.split("|").map(function (x) {
            return x.trim();
          });
          return {
            name: p[0],
            week: parseInt(p[1], 10) || null,
            keywords: (p[2] || "")
              .split(",")
              .map(function (k) {
                return k.trim();
              })
              .filter(Boolean),
          };
        })
        .filter(function (t) {
          return t.name;
        });
      return A.put(base(id) + "/topics", { topics: topics }).then(function () {
        notify("Topics saved.");
        refresh();
      });
    });
  }

  function openSetClos(id) {
    var c = findCourse(id);
    if (!c) return;
    var text = (c.clos || [])
      .map(function (x) {
        return x.code + (x.text ? ": " + x.text : "");
      })
      .join("\n");
    var body =
      '<p class="text-xs text-onv">One CLO per line, for example <b>CLO1: Explain core concepts</b></p>' +
      '<textarea name="clos" rows="6" class="' +
      INPUT +
      '">' +
      esc(text) +
      "</textarea>";
    M.open("Set CLOs", body, function (m) {
      var missingDesc = [];
      var clos = val(m, "clos")
        .split(/\r?\n/)
        .map(function (line) {
          var trimmed = line.trim();
          if (!trimmed) return null;
          var i = trimmed.indexOf(":");
          var code = (i < 0 ? trimmed : trimmed.slice(0, i)).trim();
          var desc = i < 0 ? "" : trimmed.slice(i + 1).trim();
          if (!code) return null;
          if (!desc) {
            missingDesc.push(code);
            return null;
          }
          return { code: code, text: desc };
        })
        .filter(Boolean);

      if (missingDesc.length) {
        return Promise.reject(
          new Error(
            "Add a description for: " +
              missingDesc.join(", ") +
              " (format: CLO1: Description).",
          ),
        );
      }

      return A.put(base(id) + "/clos", { clos: clos }).then(function () {
        notify("CLOs saved.");
        refresh();
      });
    });
  }

  function confirmPreviewIfNeeded(courseId, payload) {
    return A.post(base(courseId) + "/assessments/preview", payload).then(
      function (pv) {
        if (pv && pv.warnings && pv.warnings.length) {
          var msg = pv.warnings
            .map(function (w) {
              return "• " + w.title + ": " + w.text;
            })
            .join("\n");
          if (pv.before && pv.after) {
            msg +=
              "\n\nAcademic Load Index: " +
              pv.before.value +
              " → " +
              pv.after.value;
          }
          if (pv.risk) {
            msg +=
              "\nPredicted fail risk: " +
              pv.risk.before +
              "% → " +
              pv.risk.after +
              "%";
          }
          if (pv.suggestion) {
            msg +=
              "\n\nBetter date: " +
              pv.suggestion.dueAt +
              " (Week " +
              pv.suggestion.week +
              ", index " +
              pv.suggestion.ali +
              ")";
          }
          msg += "\n\nSave it anyway?";
          if (!window.confirm(msg)) {
            throw new Error(
              "Not saved. Change the date or weight and try again.",
            );
          }
        }
      },
    );
  }

  function openAddAssessment(id) {
    var c = findCourse(id);
    var defaultRoom = (c && c.room) || "";

    var body =
      field(
        "Title (for example Midterm Exam)",
        '<input name="title" class="' + INPUT + '"/>',
      ) +
      '<div class="grid grid-cols-2 gap-3">' +
      field(
        "Type",
        '<select name="type" class="' +
          INPUT +
          '"><option value="assignment">Assignment</option><option value="quiz">Quiz</option><option value="exam">Exam</option></select>',
      ) +
      field(
        "Room / Location (optional)",
        '<input name="room" value="' +
          esc(defaultRoom) +
          '" placeholder="e.g. IT-204" class="' +
          INPUT +
          '"/>',
      ) +
      "</div>" +
      '<div class="grid grid-cols-2 gap-3">' +
      field(
        "Due date",
        '<input name="dueAt" type="date" class="' + INPUT + '"/>',
      ) +
      field(
        "Weight (% of the grade)",
        '<input name="weight" type="number" min="1" max="100" class="' +
          INPUT +
          '"/>',
      ) +
      "</div>" +
      '<div class="grid grid-cols-2 gap-3">' +
      field(
        "Duration in minutes (for quizzes/exams)",
        '<input name="duration" type="number" min="0" max="300" class="' +
          INPUT +
          '"/>',
      ) +
      field(
        "CLOs covered (for example CLO1,CLO2)",
        '<input name="clos" class="' + INPUT + '"/>',
      ) +
      "</div>" +
      '<div class="grid grid-cols-2 gap-3">' +
      field(
        "Estimated student hours (optional)",
        '<input name="estHours" type="number" min="0.5" max="60" step="0.5" class="' +
          INPUT +
          '"/>',
      ) +
      field(
        "Difficulty (optional)",
        '<select name="difficulty" class="' +
          INPUT +
          '"><option value="">Default for the type</option><option value="1">1 - Very easy</option><option value="2">2 - Easy</option><option value="3">3 - Medium</option><option value="4">4 - Hard</option><option value="5">5 - Very hard</option></select>',
      ) +
      "</div>";

    M.open("Add assessment", body, function (m) {
      var title = val(m, "title").trim();
      if (!title) {
        return Promise.reject(new Error("Assessment title is required."));
      }
      var payload = {
        title: title,
        type: val(m, "type"),
        room: val(m, "room").trim(),
        dueAt: val(m, "dueAt"),
        weight: val(m, "weight"),
        duration: val(m, "duration"),
        estHours: val(m, "estHours"),
        difficulty: val(m, "difficulty"),
        clos: val(m, "clos")
          .split(",")
          .map(function (x) {
            return x.trim();
          })
          .filter(Boolean),
      };
      return confirmPreviewIfNeeded(id, payload)
        .then(function () {
          return A.post(base(id) + "/assessments", payload);
        })
        .then(function () {
          notify("Assessment added.");
          refresh();
        });
    });
  }

  function findStudentInput(root, studentId) {
    var target = String(studentId);
    var inputs = root.querySelectorAll("[data-student]");
    for (var i = 0; i < inputs.length; i++) {
      if (inputs[i].getAttribute("data-student") === target) return inputs[i];
    }
    return null;
  }

  function openGrading(id) {
    A.get(base(id) + "/grades")
      .then(function (d) {
        if (!d.students.length)
          return notify("No students have joined this course yet.");
        if (!d.assessments.length) return notify("Add an assessment first.");

        var scoreOf = {};
        d.scores.forEach(function (s) {
          scoreOf[s.studentId + ":" + s.assessmentId] = s.score;
        });

        var body =
          field(
            "Assessment",
            '<select name="assessment" class="' +
              INPUT +
              '">' +
              d.assessments
                .map(function (a) {
                  return (
                    '<option value="' +
                    esc(a.id) +
                    '">' +
                    esc(a.title + " (" + a.weight + "%)") +
                    "</option>"
                  );
                })
                .join("") +
              "</select>",
          ) +
          field(
            "Import from CSV: two columns, university_id and score",
            '<input name="csv" type="file" accept=".csv,text/csv" class="' +
              INPUT +
              '"/>',
          ) +
          '<p class="text-xs text-onv">Score out of 100. Leave a field empty if the student is not graded yet.</p>' +
          d.students
            .map(function (s) {
              return (
                '<div class="flex items-center justify-between gap-3"><div class="min-w-0">' +
                '<div class="font-semibold text-pri truncate" data-user>' +
                esc(s.name) +
                "</div>" +
                '<div class="text-[11px] text-onv" data-user>' +
                esc(s.universityId || "") +
                "</div></div>" +
                '<input type="number" min="0" max="100" step="0.5" data-student="' +
                esc(s.userId) +
                '" placeholder="—" class="' +
                INPUT +
                ' !w-24"/></div>'
              );
            })
            .join("");

        var w = M.open("Enter grades", body, function (m) {
          var aid = val(m, "assessment");
          var scores = Array.prototype.map.call(
            m.querySelectorAll("[data-student]"),
            function (inp) {
              return {
                studentId: inp.getAttribute("data-student"),
                score: inp.value === "" ? null : Number(inp.value),
              };
            },
          );
          return A.put(
            base(id) + "/assessments/" + encodeURIComponent(aid) + "/grades",
            {
              scores: scores,
            },
          ).then(function () {
            notify("Grades saved.");
            refresh();
          });
        });

        var sel = w.querySelector('[name="assessment"]');
        function fill() {
          Array.prototype.forEach.call(
            w.querySelectorAll("[data-student]"),
            function (inp) {
              var v =
                scoreOf[inp.getAttribute("data-student") + ":" + sel.value];
              inp.value = v == null ? "" : v;
            },
          );
        }
        sel.addEventListener("change", fill);
        fill();

        var csv = w.querySelector('[name="csv"]');
        if (csv) {
          csv.addEventListener("change", function () {
            var f = csv.files && csv.files[0];
            if (!f) return;
            var reader = new FileReader();
            reader.onload = function () {
              var byId = {};
              d.students.forEach(function (s) {
                if (s.universityId)
                  byId[String(s.universityId).trim()] = s.userId;
              });
              var ok = 0,
                bad = 0;
              String(reader.result)
                .replace(/^\ufeff/, "")
                .split(/\r?\n/)
                .forEach(function (line, idx) {
                  var p = line.split(/[,;\t]/);
                  if (p.length < 2) return;
                  var key = p[0].trim().replace(/^"|"$/g, "");
                  var raw = p[1].trim().replace(/^"|"$/g, "");
                  if (
                    idx === 0 &&
                    /^(university_id|student_id|id)$/i.test(key)
                  ) {
                    return;
                  }
                  var score = Number(raw);
                  if (!key || raw === "" || isNaN(score)) return;
                  var uid = byId[key];
                  var inp = uid != null ? findStudentInput(w, uid) : null;
                  if (!inp || score < 0 || score > 100) {
                    bad++;
                    return;
                  }
                  inp.value = score;
                  ok++;
                });
              notify(
                ok +
                  " scores loaded" +
                  (bad ? ", " + bad + " rows skipped" : "") +
                  ". Review them, then press Save.",
              );
            };
            reader.readAsText(f);
          });
        }
      })
      .catch(function (err) {
        notify(err.message || "Could not load the students.");
      });
  }

  function openAttendance(id) {
    A.get(base(id) + "/attendance")
      .then(function (d) {
        if (!d.students.length)
          return notify("No students have joined this course yet.");

        var w = M.open(
          "Attendance",
          '<div class="flex items-end justify-between gap-2">' +
            field(
              "Lecture date",
              '<input name="date" type="date" value="' +
                esc(d.date) +
                '" class="' +
                INPUT +
                '"/>',
            ) +
            '<button type="button" data-attsummary class="px-3 py-2 rounded-lg bg-high text-pri text-xs font-semibold hover:opacity-80">Summary</button>' +
            "</div>" +
            '<div data-summarybox class="hidden p-3 rounded-lg bg-low text-xs flex flex-col gap-1.5"></div>' +
            '<p data-info class="text-xs text-onv"></p><div data-list class="flex flex-col gap-2"></div>',
          function (m) {
            var records = Array.prototype.map.call(
              m.querySelectorAll("[data-student]"),
              function (cb) {
                return {
                  studentId: cb.getAttribute("data-student"),
                  present: cb.checked,
                };
              },
            );
            return A.put(base(id) + "/attendance", {
              date: val(m, "date"),
              records: records,
            }).then(function () {
              notify("Attendance saved.");
              refresh();
            });
          },
        );

        function render(data) {
          var infoEl = w.querySelector("[data-info]");
          var listEl = w.querySelector("[data-list]");
          if (infoEl) {
            infoEl.textContent =
              "Tick the students who attended. Lectures recorded so far: " +
              data.sessions;
          }
          if (listEl) {
            listEl.innerHTML = data.students
              .map(function (s) {
                return (
                  '<label class="flex items-center justify-between gap-3 cursor-pointer"><span class="min-w-0">' +
                  '<span class="block font-semibold text-pri truncate" data-user>' +
                  esc(s.name) +
                  "</span>" +
                  '<span class="block text-[11px] text-onv" data-user>' +
                  esc(s.universityId || "") +
                  "</span></span>" +
                  '<input type="checkbox" data-student="' +
                  esc(s.userId) +
                  '" class="w-5 h-5 accent-[rgb(var(--sec))]"' +
                  (s.present ? " checked" : "") +
                  "/></label>"
                );
              })
              .join("");
          }
        }
        render(d);

        var dateEl = w.querySelector('[name="date"]');
        if (dateEl) {
          dateEl.addEventListener("change", function (e) {
            if (!e.target.value) return;
            A.get(base(id) + "/attendance", { date: e.target.value })
              .then(render)
              .catch(function (err) {
                notify(err.message);
              });
          });
        }

        var sumBtn = w.querySelector("[data-attsummary]");
        if (sumBtn) {
          sumBtn.addEventListener("click", function () {
            var box = w.querySelector("[data-summarybox]");
            A.get(base(id) + "/attendance/summary")
              .then(function (s) {
                var rows = s.students || s.summary || [];
                var totalSessions =
                  s.totalSessions != null ? s.totalSessions : s.sessions;
                box.classList.remove("hidden");
                box.innerHTML = rows.length
                  ? '<div class="font-semibold text-pri">Attendance Summary (' +
                    esc(totalSessions != null ? totalSessions : 0) +
                    " sessions)</div>" +
                    rows
                      .map(function (r) {
                        var rate =
                          r.attendanceRate != null
                            ? Math.round(r.attendanceRate)
                            : r.rate != null
                              ? Math.round(r.rate)
                              : 0;
                        return (
                          '<div class="flex justify-between gap-2"><span data-user>' +
                          esc(r.name || r.studentName || "") +
                          '</span><span class="font-semibold text-pri">' +
                          esc(rate) +
                          "%</span></div>"
                        );
                      })
                      .join("")
                  : '<div class="text-onv">No attendance summary available yet.</div>';
              })
              .catch(function (err) {
                notify(err.message || "Could not load summary.");
              });
          });
        }
      })
      .catch(function (err) {
        notify(err.message || "Could not load the students.");
      });
  }

  function openAnnounce(id) {
    var body =
      field("Title", '<input name="title" class="' + INPUT + '"/>') +
      field(
        "Message",
        '<textarea name="text" rows="3" class="' + INPUT + '"></textarea>',
      ) +
      '<div class="text-xs font-semibold text-onv pt-2">Sent announcements</div><div data-annlist class="flex flex-col gap-2"></div>';

    var w = M.open(
      "Announcement to all students",
      body,
      function (m) {
        var title = val(m, "title").trim();
        var text = val(m, "text").trim();
        if (!title || !text) {
          return Promise.reject(
            new Error("Both title and message are required."),
          );
        }
        return A.post(base(id) + "/announcements", {
          title: title,
          text: text,
        }).then(function (r) {
          var sent = Number(r && r.sent) || 0;
          notify(
            "Sent to " + sent + " student" + (sent === 1 ? "" : "s") + ".",
          );
          loadAnnouncements();
        });
      },
      { saveText: "Send", keepOpen: true },
    );

    function loadAnnouncements() {
      A.get(base(id) + "/announcements")
        .then(function (d) {
          var annEl = w.querySelector("[data-annlist]");
          if (!annEl) return;
          var list = d.announcements || d || [];
          annEl.innerHTML = list.length
            ? list
                .map(function (a) {
                  return (
                    '<div class="p-2.5 rounded-lg bg-low text-xs"><div class="font-semibold text-pri">' +
                    esc(a.title || "") +
                    '</div><div class="text-onv mt-0.5">' +
                    esc(a.text || a.body || "") +
                    "</div></div>"
                  );
                })
                .join("")
            : '<p class="text-xs text-onv">No previous announcements.</p>';
        })
        .catch(function () {});
    }
    loadAnnouncements();
  }

  function openResources(id) {
    var body =
      field("Title", '<input name="title" class="' + INPUT + '"/>') +
      field(
        "Type",
        '<select name="type" class="' +
          INPUT +
          '"><option value="document">Document</option><option value="slides">Slides</option><option value="exam">Past exam</option><option value="video">Video</option><option value="link">Link</option></select>',
      ) +
      field(
        "File (PDF, DOC, DOCX, PPT, PPTX, max 20 MB)",
        '<input name="file" type="file" accept=".pdf,.doc,.docx,.ppt,.pptx" class="' +
          INPUT +
          '"/>',
      ) +
      field(
        "or a link (videos and web pages)",
        '<input name="url" placeholder="https://" class="' + INPUT + '"/>',
      ) +
      '<div class="grid grid-cols-2 gap-3">' +
      field(
        "Week (optional)",
        '<input name="week" type="number" min="1" max="16" class="' +
          INPUT +
          '"/>',
      ) +
      field(
        "Description (optional)",
        '<input name="description" class="' + INPUT + '"/>',
      ) +
      "</div>" +
      '<div class="text-xs font-semibold text-onv pt-2">Your uploaded resources</div><div data-list class="flex flex-col gap-2"></div>';

    var w = M.open(
      "Add resource",
      body,
      function (m) {
        var fd = new FormData();
        ["title", "type", "url", "week", "description"].forEach(function (n) {
          fd.append(n, val(m, n));
        });
        var fileInput = m.querySelector('[name="file"]');
        var file = fileInput && fileInput.files && fileInput.files[0];
        if (file) fd.append("file", file);
        return A.upload(base(id) + "/resources", fd).then(function () {
          notify("Resource added.");
          loadList();
        });
      },
      { saveText: "Upload", keepOpen: true },
    );

    function loadList() {
      A.get(base(id) + "/resources").then(function (d) {
        var listEl = w.querySelector("[data-list]");
        if (!listEl) return;
        listEl.innerHTML = d.resources.length
          ? d.resources
              .map(function (r) {
                return (
                  '<div class="flex items-center gap-2 p-2 rounded-lg bg-low text-sm"><span class="flex-1 min-w-0 truncate">' +
                  esc(r.title) +
                  ' <span class="text-[11px] text-onv">' +
                  esc(r.type) +
                  "</span></span>" +
                  '<button type="button" data-delres="' +
                  esc(r.id) +
                  '" class="px-2 py-1 rounded-lg bg-errc text-err text-xs font-semibold">Delete</button></div>'
                );
              })
              .join("")
          : '<p class="text-xs text-onv">Nothing uploaded yet.</p>';
      });
    }
    loadList();

    w.addEventListener("click", function (e) {
      var b = e.target.closest("[data-delres]");
      if (!b) return;
      if (!window.confirm("Delete this resource?")) return;
      A.del(
        base(id) +
          "/resources/" +
          encodeURIComponent(b.getAttribute("data-delres")),
      )
        .then(function () {
          notify("Resource deleted.");
          loadList();
        })
        .catch(function (err) {
          notify(err.message);
        });
    });
  }

  function openDelete(id) {
    var c = findCourse(id);
    if (!c) return;
    var body =
      '<p class="text-sm text-onv">This permanently deletes <b>' +
      esc(c.code) +
      " — " +
      esc(c.name) +
      "</b> with its assessments, grades, attendance, resources and the enrolled students' records for it.</p>" +
      field(
        "Type the course code to confirm",
        '<input name="confirm" class="' + INPUT + '"/>',
      );
    M.open(
      "Delete course",
      body,
      function (m) {
        if (
          val(m, "confirm").trim().toUpperCase() !==
          String(c.code).toUpperCase()
        ) {
          return Promise.reject(new Error("The code does not match."));
        }
        return A.del(base(id)).then(function () {
          notify("Course deleted.");
          refresh();
        });
      },
      { saveText: "Delete", danger: true },
    );
  }

  function openCommunity(id) {
    A.get(base(id) + "/community")
      .then(function (d) {
        var rawPosts = d.posts || [];
        var answersByParent = {};
        var posts = [];

        rawPosts.forEach(function (p) {
          var pid = p.parentId != null ? p.parentId : p.parent_id;
          if (p.kind === "answer" && pid != null) {
            var key = String(pid);
            if (!answersByParent[key]) answersByParent[key] = [];
            answersByParent[key].push(p);
          } else if (pid == null) {
            posts.push(p);
          }
        });

        posts = posts.map(function (p) {
          var existing = Array.isArray(p.answers) ? p.answers.slice() : [];
          var nested = answersByParent[String(p.id)] || [];
          return Object.assign({}, p, { answers: existing.concat(nested) });
        });

        var w = M.open(
          "Community posts",
          '<div data-list class="flex flex-col gap-3"></div>',
          function () {
            return Promise.resolve();
          },
          { saveText: "Close", hideCancel: true },
        );

        function render() {
          var listEl = w.querySelector("[data-list]");
          if (!listEl) return;
          listEl.innerHTML = posts.length
            ? posts
                .map(function (p) {
                  var answers = Array.isArray(p.answers) ? p.answers : [];
                  return (
                    '<div class="p-3 rounded-lg bg-low text-sm flex flex-col gap-2">' +
                    '<div class="flex items-start gap-2"><div class="flex-1 min-w-0">' +
                    '<div class="text-[11px] text-onv">' +
                    esc(p.kind) +
                    " · <span data-user>" +
                    esc(p.author) +
                    "</span></div>" +
                    '<div class="font-semibold text-pri">' +
                    esc(p.title || "") +
                    "</div>" +
                    (p.body
                      ? '<div class="text-onv whitespace-pre-wrap break-words" data-user>' +
                        esc(p.body) +
                        "</div>"
                      : "") +
                    (p.url
                      ? '<div class="text-sec break-all" data-user>' +
                        esc(p.url) +
                        "</div>"
                      : "") +
                    "</div>" +
                    '<button type="button" data-delpost="' +
                    esc(p.id) +
                    '" class="px-2 py-1 rounded-lg bg-errc text-err text-xs font-semibold">Delete</button></div>' +
                    (answers.length
                      ? '<div class="flex flex-col gap-1 ps-2 border-s-2 border-high">' +
                        answers
                          .map(function (ans) {
                            return (
                              '<div class="text-xs"><span class="font-semibold text-pri" data-user>' +
                              esc(ans.author || "Instructor") +
                              ':</span> <span class="text-onv" data-user>' +
                              esc(ans.text || ans.body || "") +
                              "</span></div>"
                            );
                          })
                          .join("") +
                        "</div>"
                      : "") +
                    '<div class="flex gap-2">' +
                    '<input type="text" data-ansinput="' +
                    esc(p.id) +
                    '" placeholder="Write a reply..." class="' +
                    INPUT +
                    ' !py-1.5 text-xs flex-1"/>' +
                    '<button type="button" data-ansbtn="' +
                    esc(p.id) +
                    '" class="px-3 py-1.5 rounded-lg bg-pri text-onpri text-xs font-semibold">Reply</button>' +
                    "</div></div>"
                  );
                })
                .join("")
            : '<p class="text-sm text-onv">No posts yet.</p>';
        }
        render();

        w.addEventListener("click", function (e) {
          var ansBtn = e.target.closest("[data-ansbtn]");
          if (ansBtn) {
            var pidAns = ansBtn.getAttribute("data-ansbtn");
            var inputs = w.querySelectorAll("[data-ansinput]");
            var inp = null;
            for (var i = 0; i < inputs.length; i++) {
              if (inputs[i].getAttribute("data-ansinput") === pidAns) {
                inp = inputs[i];
                break;
              }
            }
            var replyText = inp ? inp.value.trim() : "";
            if (!replyText) return notify("Enter a reply first.");
            A.post(
              base(id) +
                "/community/" +
                encodeURIComponent(pidAns) +
                "/answers",
              {
                text: replyText,
                body: replyText,
              },
            )
              .then(function (res) {
                posts = posts.map(function (p) {
                  if (String(p.id) !== String(pidAns)) return p;
                  var nextAns = Array.isArray(p.answers)
                    ? p.answers.slice()
                    : [];
                  nextAns.push(
                    res.answer || { author: "Instructor", text: replyText },
                  );
                  return Object.assign({}, p, { answers: nextAns });
                });
                render();
                notify("Reply posted.");
              })
              .catch(function (err) {
                notify(err.message || "Could not post reply.");
              });
            return;
          }

          var b = e.target.closest("[data-delpost]");
          if (!b) return;
          var pid = b.getAttribute("data-delpost");
          if (
            !window.confirm(
              "Delete this post? Answers under it will also be deleted.",
            )
          ) {
            return;
          }
          A.del(base(id) + "/community/" + encodeURIComponent(pid))
            .then(function () {
              posts = posts.filter(function (p) {
                return String(p.id) !== pid;
              });
              render();
              notify("Post deleted.");
            })
            .catch(function (err) {
              notify(err.message || "Could not delete the post.");
            });
        });
      })
      .catch(function (err) {
        notify(err.message || "Could not load the posts.");
      });
  }

  function openImportExam(id) {
    A.get(base(id) + "/assessments")
      .catch(function () {
        return { assessments: [] };
      })
      .then(function (d) {
        var assessments = (d && d.assessments) || [];
        var assessmentOptions =
          '<option value="">Do not link to an assessment</option>' +
          assessments
            .map(function (a) {
              return (
                '<option value="' +
                esc(a.id) +
                '">' +
                esc(
                  (a.title || "Assessment") +
                    (a.type ? " (" + a.type + ")" : "") +
                    (a.weight != null ? " — " + a.weight + "%" : ""),
                ) +
                "</option>"
              );
            })
            .join("");

        var body =
          field(
            "Title (for example Midterm)",
            '<input name="title" class="' + INPUT + '"/>',
          ) +
          '<div class="grid grid-cols-2 gap-3">' +
          field(
            "Type",
            '<select name="kind" class="' +
              INPUT +
              '"><option>Midterm</option><option>Quiz</option><option>Final</option><option>Exam</option></select>',
          ) +
          field(
            "Exam date",
            '<input name="date" type="date" class="' + INPUT + '"/>',
          ) +
          field(
            "Exam duration in minutes (optional)",
            '<input name="duration" type="number" min="10" max="300" class="' +
              INPUT +
              '"/>',
          ) +
          field(
            "Sync grades with assessment (optional)",
            '<select name="assessment" class="' +
              INPUT +
              '">' +
              assessmentOptions +
              "</select>",
          ) +
          "</div>" +
          field(
            "Results file (CSV)",
            '<input name="file" type="file" accept=".csv,text/csv" class="' +
              INPUT +
              '"/>',
          ) +
          '<p class="text-xs text-onv">First row: <b>student_id,Q1,Q2...</b>. Second row: <b>max,1,1,...</b> (maximum score of each question). ' +
          "Optional rows (first cell is the row name): <b>text</b> (question wording), <b>clo</b> (CLO1...), <b>bloom</b> (Remember...Create), " +
          "<b>type</b> (MCQ, TF, Short, Essay, Problem), <b>time</b> (average seconds). " +
          "Then one row per student with the score of each question (at least 6 students).</p>";

        M.open(
          "Import exam results",
          body,
          function (m) {
            var fileInput = m.querySelector('[name="file"]');
            var file = fileInput && fileInput.files && fileInput.files[0];
            if (!file) return Promise.reject(new Error("Choose a CSV file."));
            var assessmentId = val(m, "assessment");
            return new Promise(function (resolve, reject) {
              var r = new FileReader();
              r.onload = function () {
                resolve(r.result);
              };
              r.onerror = function () {
                reject(new Error("Could not read the file."));
              };
              r.readAsText(file);
            })
              .then(function (csv) {
                return A.post(base(id) + "/exams", {
                  title: val(m, "title").trim(),
                  kind: val(m, "kind"),
                  date: val(m, "date"),
                  duration: val(m, "duration"),
                  assessmentId: assessmentId || null,
                  csv: csv,
                });
              })
              .then(function (res) {
                var synced =
                  res && Number(res.updatedGrades) > 0
                    ? " (" + res.updatedGrades + " grades updated)"
                    : "";
                notify(
                  "Exam analyzed" + synced + ". Open Exam Analysis to see it.",
                );
                refresh();
              });
          },
          { saveText: "Import" },
        );
      });
  }

  function openManageAssessments(id) {
    var c = findCourse(id);
    var defaultRoom = (c && c.room) || "";

    A.get(base(id) + "/assessments")
      .then(function (d) {
        var list = d.assessments || [];
        var w = M.open(
          "Manage assessments",
          '<div data-list class="flex flex-col gap-2"></div>',
          function () {
            return Promise.resolve();
          },
          { saveText: "Close", hideCancel: true },
        );

        function render() {
          var listEl = w.querySelector("[data-list]");
          if (!listEl) return;
          listEl.innerHTML = list.length
            ? list
                .map(function (a) {
                  return (
                    '<div class="flex items-center gap-2 p-2 rounded-lg bg-low text-sm">' +
                    '<span class="flex-1 min-w-0 truncate">' +
                    esc(a.title) +
                    ' <span class="text-[11px] text-onv">' +
                    esc(a.type) +
                    " · " +
                    esc(a.weight) +
                    "% · " +
                    esc(String(a.due_at || a.dueAt || "").slice(0, 10)) +
                    (a.duration ? " · " + esc(a.duration) + "m" : "") +
                    (a.room ? " · " + esc(a.room) : "") +
                    "</span></span>" +
                    '<button type="button" data-editassess="' +
                    esc(a.id) +
                    '" class="px-2 py-1 rounded-lg bg-high text-pri text-xs font-semibold">Edit</button>' +
                    '<button type="button" data-delassess="' +
                    esc(a.id) +
                    '" class="px-2 py-1 rounded-lg bg-errc text-err text-xs font-semibold">Delete</button></div>'
                  );
                })
                .join("")
            : '<p class="text-xs text-onv">No assessments yet.</p>';
        }
        render();

        w.addEventListener("click", function (e) {
          var eb = e.target.closest("[data-editassess]");
          if (eb) {
            var aidEdit = eb.getAttribute("data-editassess");
            var item = list.filter(function (x) {
              return String(x.id) === String(aidEdit);
            })[0];
            if (!item) return;

            var curEst =
              item.est_hours != null
                ? item.est_hours
                : item.estHours != null
                  ? item.estHours
                  : "";
            var curDiff =
              item.difficulty != null && item.difficulty !== ""
                ? String(item.difficulty)
                : "";
            var curDur =
              item.duration != null && item.duration !== ""
                ? String(item.duration)
                : "";
            var curRoom = item.room != null ? String(item.room) : defaultRoom;

            var editBody =
              field(
                "Title",
                '<input name="title" value="' +
                  esc(item.title || "") +
                  '" class="' +
                  INPUT +
                  '"/>',
              ) +
              '<div class="grid grid-cols-2 gap-3">' +
              field(
                "Type",
                '<select name="type" class="' +
                  INPUT +
                  '"><option value="assignment"' +
                  (item.type === "assignment" ? " selected" : "") +
                  '>Assignment</option><option value="quiz"' +
                  (item.type === "quiz" ? " selected" : "") +
                  '>Quiz</option><option value="exam"' +
                  (item.type === "exam" ? " selected" : "") +
                  ">Exam</option></select>",
              ) +
              field(
                "Room / Location",
                '<input name="room" value="' +
                  esc(curRoom) +
                  '" placeholder="e.g. IT-204" class="' +
                  INPUT +
                  '"/>',
              ) +
              "</div>" +
              '<div class="grid grid-cols-2 gap-3">' +
              field(
                "Due date",
                '<input name="dueAt" type="date" value="' +
                  esc(String(item.due_at || item.dueAt || "").slice(0, 10)) +
                  '" class="' +
                  INPUT +
                  '"/>',
              ) +
              field(
                "Weight (%)",
                '<input name="weight" type="number" min="1" max="100" value="' +
                  esc(item.weight != null ? item.weight : "") +
                  '" class="' +
                  INPUT +
                  '"/>',
              ) +
              "</div>" +
              '<div class="grid grid-cols-2 gap-3">' +
              field(
                "Duration in minutes",
                '<input name="duration" type="number" min="0" max="300" value="' +
                  esc(curDur) +
                  '" class="' +
                  INPUT +
                  '"/>',
              ) +
              field(
                "CLOs covered",
                '<input name="clos" value="' +
                  esc(
                    Array.isArray(item.clos)
                      ? item.clos.join(", ")
                      : item.clos || "",
                  ) +
                  '" class="' +
                  INPUT +
                  '"/>',
              ) +
              "</div>" +
              '<div class="grid grid-cols-2 gap-3">' +
              field(
                "Estimated student hours",
                '<input name="estHours" type="number" min="0.5" max="60" step="0.5" value="' +
                  esc(curEst) +
                  '" class="' +
                  INPUT +
                  '"/>',
              ) +
              field(
                "Difficulty",
                '<select name="difficulty" class="' +
                  INPUT +
                  '"><option value=""' +
                  (curDiff === "" ? " selected" : "") +
                  '>Default for the type</option><option value="1"' +
                  (curDiff === "1" ? " selected" : "") +
                  '>1 - Very easy</option><option value="2"' +
                  (curDiff === "2" ? " selected" : "") +
                  '>2 - Easy</option><option value="3"' +
                  (curDiff === "3" ? " selected" : "") +
                  '>3 - Medium</option><option value="4"' +
                  (curDiff === "4" ? " selected" : "") +
                  '>4 - Hard</option><option value="5"' +
                  (curDiff === "5" ? " selected" : "") +
                  ">5 - Very hard</option></select>",
              ) +
              "</div>";

            M.open("Edit assessment", editBody, function (em) {
              var title = val(em, "title").trim();
              if (!title) {
                return Promise.reject(
                  new Error("Assessment title is required."),
                );
              }

              var rawDuration = val(em, "duration");
              var rawEstHours = val(em, "estHours");
              var rawDifficulty = val(em, "difficulty");
              var rawWeight = val(em, "weight");
              var rawRoom = val(em, "room").trim();

              var updatedPayload = {
                title: title,
                type: val(em, "type"),
                room: rawRoom,
                dueAt: val(em, "dueAt"),
                weight: rawWeight === "" ? item.weight : Number(rawWeight),
                duration: rawDuration === "" ? 0 : Number(rawDuration),
                estHours: rawEstHours === "" ? null : Number(rawEstHours),
                difficulty:
                  rawDifficulty === "" ? null : parseInt(rawDifficulty, 10),
                clos: val(em, "clos")
                  .split(",")
                  .map(function (x) {
                    return x.trim();
                  })
                  .filter(Boolean),
              };

              return confirmPreviewIfNeeded(
                id,
                Object.assign({ id: aidEdit }, updatedPayload),
              )
                .then(function () {
                  return A.put(
                    base(id) + "/assessments/" + encodeURIComponent(aidEdit),
                    updatedPayload,
                  );
                })
                .then(function (res) {
                  var nextItem = Object.assign(
                    {},
                    item,
                    res && res.assessment ? res.assessment : {},
                    {
                      title: updatedPayload.title,
                      type: updatedPayload.type,
                      room: updatedPayload.room,
                      due_at: updatedPayload.dueAt,
                      weight: updatedPayload.weight,
                      duration: updatedPayload.duration,
                      est_hours: updatedPayload.estHours,
                      estHours: updatedPayload.estHours,
                      difficulty: updatedPayload.difficulty,
                      clos: updatedPayload.clos,
                    },
                  );
                  list = list.map(function (x) {
                    return String(x.id) === String(aidEdit) ? nextItem : x;
                  });
                  render();
                  notify("Assessment updated.");
                  refresh();
                });
            });
            return;
          }

          var b = e.target.closest("[data-delassess]");
          if (!b) return;
          var aid = b.getAttribute("data-delassess");
          if (
            !window.confirm(
              "Delete this assessment? Students' grades for it will be removed.",
            )
          )
            return;
          A.del(base(id) + "/assessments/" + encodeURIComponent(aid))
            .then(function () {
              list = list.filter(function (a) {
                return String(a.id) !== aid;
              });
              render();
              notify("Assessment deleted.");
              refresh();
            })
            .catch(function (err) {
              notify(err.message || "Could not delete.");
            });
        });
      })
      .catch(function (err) {
        notify(err.message || "Could not load the assessments.");
      });
  }

  function openSettings(id) {
    var c = findCourse(id);
    if (!c) return;
    var levels =
      '<option value="">Auto (from course code)</option>' +
      [1, 2, 3, 4]
        .map(function (n) {
          return (
            '<option value="' +
            n +
            '"' +
            (Number(c.level) === n ? " selected" : "") +
            ">Level " +
            n +
            "</option>"
          );
        })
        .join("");
    var body =
      field(
        "Course level",
        '<select name="level" class="' + INPUT + '">' + levels + "</select>",
      ) +
      field(
        "Lectures per week",
        '<input name="sessions" type="number" min="1" max="7" value="' +
          esc(c.sessionsPerWeek || 2) +
          '" class="' +
          INPUT +
          '"/>',
      );
    M.open("Course settings", body, function (m) {
      return A.put(base(id) + "/settings", {
        level: val(m, "level"),
        sessionsPerWeek: val(m, "sessions"),
      }).then(function () {
        notify("Settings saved.");
        refresh();
      });
    });
  }

  function openExamPrecheck(id) {
    var body =
      '<p class="text-xs text-onv">One question per line: <b>text | type | CLO | bloom</b>. Only the text is required. Types: MCQ, TF, Short, Essay, Problem.</p>' +
      '<textarea name="questions" rows="8" class="' +
      INPUT +
      '"></textarea>' +
      field(
        "Exam duration in minutes",
        '<input name="duration" type="number" min="10" max="300" class="' +
          INPUT +
          '"/>',
      ) +
      '<div data-out class="flex flex-col gap-2"></div>';

    M.open(
      "Check exam draft",
      body,
      function (m) {
        return A.post(base(id) + "/exams/precheck", {
          questions: val(m, "questions"),
          duration: val(m, "duration"),
        }).then(function (r) {
          var out = m.querySelector("[data-out]");
          if (!out) return;
          out.innerHTML =
            (r.warnings.length
              ? r.warnings
                  .map(function (w) {
                    var high = w.severity === "high";
                    return (
                      '<div class="p-3 rounded-lg text-sm ' +
                      (high ? "bg-errc text-err" : "bg-high text-pri") +
                      '"><b>' +
                      esc(w.title) +
                      '</b><p class="text-xs">' +
                      esc(w.text) +
                      "</p></div>"
                    );
                  })
                  .join("")
              : '<div class="p-3 rounded-lg bg-high text-pri text-sm">No problems found. The draft looks ready.</div>') +
            '<div class="text-[11px] text-onv">' +
            r.questions
              .map(function (q) {
                return esc(
                  q.id +
                    " · " +
                    q.type +
                    " · " +
                    q.clo +
                    " · " +
                    q.bloom +
                    (q.slideMatch != null
                      ? " · slides " + q.slideMatch + "%"
                      : ""),
                );
              })
              .join("<br>") +
            "</div>";
        });
      },
      { saveText: "Check", keepOpen: true },
    );
  }

  var ACTIONS = {
    edit: openEditCourse,
    students: openStudents,
    grade: openGrading,
    attendance: openAttendance,
    assessment: openAddAssessment,
    clos: openSetClos,
    announce: openAnnounce,
    resources: openResources,
    remove: openDelete,
    community: openCommunity,
    exam: openImportExam,
    delassess: openManageAssessments,
    topics: openSetTopics,
    settings: openSettings,
    precheck: openExamPrecheck,
  };

  document.addEventListener("DOMContentLoaded", function () {
    var cards = document.getElementById("courseCards");
    if (cards)
      cards.addEventListener("click", function (e) {
        var b = e.target.closest("[data-act]");
        if (b && ACTIONS[b.getAttribute("data-act")])
          ACTIONS[b.getAttribute("data-act")](b.getAttribute("data-id"));
      });
    var add = document.getElementById("addCourse");
    if (add) add.addEventListener("click", openAddCourse);
  });
})();
