/* Smart QA - public/js/pages/professor-documents.js
   Course documents: upload center (drag & drop), document library with filters,
   details panel, coverage by type, issues list, analyze / download / delete.

   Matches professor/documents.html (IDs: analyzeAll, uploadBtn, docStats, dropzone, fileInput,
   uploadType, uploadCourse, uploadQueue, docFilter, typeFilter, statusFilter, docRows, tfoot,
   docDetails, typeBreakdown, docIssues, meta).

     GET    /api/professor/documents              -> { documents: [...], courses: [...] }
     POST   /api/professor/documents              (multipart: file, type, courseId) -> { document }
     POST   /api/professor/documents/:id/analyze  -> { document }
     GET    /api/professor/documents/:id/download
     DELETE /api/professor/documents/:id
   If the server is unreachable the page switches to demo mode (local sample data).
*/
(function () {
  "use strict";

  var CONFIG = {
    base: "/api/professor/documents",
    maxBytes: 20 * 1024 * 1024,
    allowed: ["pdf", "doc", "docx", "ppt", "pptx"],
  };

  var TYPES = {
    syllabus: { label: "Syllabus", icon: "menu_book" },
    lecture: { label: "Lecture Slides", icon: "co_present" },
    exam: { label: "Exam / Quiz", icon: "assignment_turned_in" },
    assignment: { label: "Assignment", icon: "assignment" },
  };

  var state = {
    docs: [],
    courses: [],
    selected: null,
    demo: false,
    nextId: 1000,
    total: 0,
  };

  function $(id) {
    return document.getElementById(id);
  }

  var esc = window.qa.esc;

  function request(url, opts) {
    opts = opts || {};
    return window.api.request(url, {
      method: opts.method,
      body: opts.body,
      headers: opts.headers,
      timeout: opts.timeout,
    });
  }

  var notify = window.qa.notify;

  function formatSize(bytes) {
    if (!bytes) return "";
    if (bytes < 1024 * 1024)
      return Math.max(1, Math.round(bytes / 1024)) + " KB";
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  }

  function formatDate(d) {
    if (!d) return "—";
    var date = new Date(d);
    if (isNaN(date.getTime())) return esc(d);
    return date.toLocaleDateString(
      document.documentElement.lang === "ar" ? "ar" : "en-GB",
      { day: "2-digit", month: "short", year: "numeric" },
    );
  }

  function extOf(name) {
    var i = String(name).lastIndexOf(".");
    return i < 0
      ? ""
      : String(name)
          .slice(i + 1)
          .toLowerCase();
  }

  function courseLabel(doc) {
    if (doc.courseCode) return doc.courseCode;
    var c = state.courses.filter(function (x) {
      return String(x.id) === String(doc.courseId);
    })[0];
    return c ? c.code : "—";
  }

  function sample() {
    var today = new Date();
    function daysAgo(n) {
      var d = new Date(today);
      d.setDate(d.getDate() - n);
      return d.toISOString();
    }
    return {
      courses: [
        { id: 1, code: "CS301", name: "Database Systems" },
        { id: 2, code: "CS350", name: "Software Engineering" },
      ],
      documents: [
        {
          id: 1,
          name: "CS301_Syllabus.pdf",
          type: "syllabus",
          courseId: 1,
          uploadedAt: daysAgo(40),
          status: "analyzed",
          size: 480000,
          summary: { score: 88, pages: 12, clos: 6 },
          issues: [],
        },
        {
          id: 2,
          name: "Week5_Normalization.pptx",
          type: "lecture",
          courseId: 1,
          uploadedAt: daysAgo(20),
          status: "flagged",
          size: 3200000,
          summary: { score: 61, pages: 54, clos: 2 },
          issues: [
            {
              severity: "high",
              text: "Slide density is too high (avg. 120 words per slide).",
            },
            {
              severity: "medium",
              text: "No CLO mapping found for slides 30–54.",
            },
          ],
        },
        {
          id: 3,
          name: "Midterm_2026.docx",
          type: "exam",
          courseId: 1,
          uploadedAt: daysAgo(9),
          status: "analyzed",
          size: 210000,
          summary: { score: 79, pages: 6, clos: 4 },
          issues: [
            {
              severity: "medium",
              text: "CLO4 is assessed by only one question.",
            },
          ],
        },
        {
          id: 4,
          name: "Assignment3.pdf",
          type: "assignment",
          courseId: 2,
          uploadedAt: daysAgo(3),
          status: "pending",
          size: 150000,
          summary: null,
          issues: [],
        },
        {
          id: 5,
          name: "CS350_Syllabus.pdf",
          type: "syllabus",
          courseId: 2,
          uploadedAt: daysAgo(35),
          status: "analyzed",
          size: 520000,
          summary: { score: 84, pages: 10, clos: 5 },
          issues: [],
        },
      ],
    };
  }

  function load() {
    return request(CONFIG.base)
      .then(function (data) {
        state.docs = data.documents || [];
        state.courses = data.courses || [];
        state.total = data.total != null ? data.total : state.docs.length;
        state.demo = false;
      })
      .catch(function (err) {
        if (err && err.message === "unauthorized") throw err;
        if (!(window.api && window.api.demoEnabled())) throw err;
        var s = sample();
        state.docs = s.documents;
        state.courses = s.courses;
        state.demo = true;
        state.total = state.docs.length;
        notify("Demo mode: server not reachable.");
      });
  }

  function statusBadge(s) {
    var map = {
      analyzed: ["bg-emerald-100 text-emerald-900", "Analyzed"],
      pending: ["bg-amber-100 text-amber-900", "Pending"],
      flagged: ["bg-errc text-err", "Flagged"],
    };
    var m = map[s] || ["bg-high text-onv", esc(s)];
    return (
      '<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold ' +
      m[0] +
      '">' +
      m[1] +
      "</span>"
    );
  }

  function statCard(icon, label, value, tone) {
    var color =
      tone === "bad"
        ? "text-err"
        : tone === "warn"
          ? "text-amber-600"
          : "text-pri";
    return (
      '<div class="bg-card p-4 rounded-xl flex flex-col gap-1">' +
      '<div class="flex items-center gap-1 text-[11px] uppercase tracking-wider text-onv font-semibold">' +
      '<span class="material-symbols-outlined text-sec" style="font-size:18px">' +
      icon +
      "</span>" +
      esc(label) +
      "</div>" +
      '<div class="text-3xl font-bold ' +
      color +
      '">' +
      value +
      "</div></div>"
    );
  }

  function count(status) {
    return state.docs.filter(function (d) {
      return d.status === status;
    }).length;
  }

  function renderStats() {
    var el = $("docStats");
    if (el) {
      el.innerHTML =
        statCard("folder_open", "Documents", state.docs.length, "") +
        statCard("task_alt", "Analyzed", count("analyzed"), "") +
        statCard(
          "schedule",
          "Pending",
          count("pending"),
          count("pending") ? "warn" : "",
        ) +
        statCard(
          "flag",
          "Flagged",
          count("flagged"),
          count("flagged") ? "bad" : "",
        );
    }
    var meta = $("meta");
    if (meta && state.docs.length) {
      meta.textContent =
        state.docs.length +
        " documents · " +
        count("pending") +
        " pending analysis";
    }
  }

  function filteredDocs() {
    var q = ($("docFilter") ? $("docFilter").value : "").trim().toLowerCase();
    var type = $("typeFilter") ? $("typeFilter").value : "";
    var status = $("statusFilter") ? $("statusFilter").value : "";
    return state.docs.filter(function (d) {
      if (type && d.type !== type) return false;
      if (status && d.status !== status) return false;
      if (q && (d.name + " " + courseLabel(d)).toLowerCase().indexOf(q) < 0)
        return false;
      return true;
    });
  }

  function renderTable() {
    var body = $("docRows");
    if (!body) return;
    var list = filteredDocs();

    if (!list.length) {
      body.innerHTML =
        '<tr><td colspan="6" class="p-6 text-center text-onv">No documents found.</td></tr>';
    } else {
      body.innerHTML = list
        .map(function (d) {
          var t = TYPES[d.type] || { label: d.type, icon: "description" };
          var sel = state.selected === d.id ? " bg-low" : "";
          return (
            '<tr class="hover:bg-low cursor-pointer' +
            sel +
            '" data-id="' +
            esc(d.id) +
            '">' +
            '<td class="p-3"><div class="flex items-center gap-2"><span class="material-symbols-outlined text-sec">' +
            t.icon +
            "</span>" +
            '<div><div class="font-semibold text-pri" data-user>' +
            esc(d.name) +
            '</div><div class="text-[11px] text-onv">' +
            formatSize(d.size) +
            "</div></div></div></td>" +
            '<td class="p-3">' +
            esc(t.label) +
            "</td>" +
            '<td class="p-3">' +
            esc(courseLabel(d)) +
            "</td>" +
            '<td class="p-3 whitespace-nowrap">' +
            formatDate(d.uploadedAt) +
            "</td>" +
            '<td class="p-3">' +
            statusBadge(d.status) +
            "</td>" +
            '<td class="p-3"><div class="flex justify-end gap-1">' +
            (d.status === "pending"
              ? '<button data-act="analyze" data-id="' +
                esc(d.id) +
                '" class="p-1.5 rounded-lg hover:bg-high" title="Analyze" aria-label="Analyze"><span class="material-symbols-outlined">auto_awesome</span></button>'
              : "") +
            '<button data-act="download" data-id="' +
            esc(d.id) +
            '" class="p-1.5 rounded-lg hover:bg-high" title="Download" aria-label="Download"><span class="material-symbols-outlined">download</span></button>' +
            '<button data-act="delete" data-id="' +
            esc(d.id) +
            '" class="p-1.5 rounded-lg hover:bg-high text-err" title="Delete" aria-label="Delete"><span class="material-symbols-outlined">delete</span></button>' +
            "</div></td></tr>"
          );
        })
        .join("");
    }
    var foot = $("tfoot");
    if (foot)
      foot.textContent =
        "Showing " + list.length + " of " + state.total + " documents";
    renderMore();
  }

  function renderMore() {
    var foot = $("tfoot");
    if (!foot || state.docs.length >= state.total) return;
    var oldBtn = foot.querySelector("[data-load-more]");
    if (oldBtn) oldBtn.remove();
    var btn = document.createElement("button");
    btn.type = "button";
    btn.setAttribute("data-load-more", "1");
    btn.className =
      "ms-3 px-3 py-1 rounded-lg bg-high text-pri text-xs font-semibold hover:opacity-80";
    btn.textContent = "Load more";
    btn.addEventListener("click", loadMore);
    foot.appendChild(btn);
  }

  function loadMore() {
    request(CONFIG.base + "?limit=50&offset=" + state.docs.length)
      .then(function (d) {
        state.docs = state.docs.concat(d.documents || []);
        state.total = d.total != null ? d.total : state.docs.length;
        renderAll();
      })
      .catch(function () {
        notify("Could not load more documents.");
      });
  }

  function renderDetails() {
    var el = $("docDetails");
    if (!el) return;
    var d = state.docs.filter(function (x) {
      return x.id === state.selected;
    })[0];
    if (!d) {
      el.innerHTML =
        '<p class="text-onv text-sm">Select a document to see its analysis summary.</p>';
      return;
    }
    var t = TYPES[d.type] || { label: d.type };
    var s = d.summary;
    var row = function (k, v) {
      return (
        '<div class="flex justify-between gap-3"><span class="text-onv">' +
        k +
        '</span><span class="font-semibold text-pri text-end">' +
        v +
        "</span></div>"
      );
    };
    el.innerHTML =
      '<div class="font-semibold text-pri break-words" data-user>' +
      esc(d.name) +
      "</div>" +
      row("Type", esc(t.label)) +
      row("Course", esc(courseLabel(d))) +
      row("Uploaded", formatDate(d.uploadedAt)) +
      row("Status", statusBadge(d.status)) +
      (s
        ? row("Quality score", esc(s.score) + "%") +
          row("Pages / slides", esc(s.pages)) +
          row("CLOs detected", esc(s.clos)) +
          (s.skills
            ? row("Tasks found", esc(s.skills.tasks)) +
              row("Highest skill level", esc(s.skills.top)) +
              row("Skills", esc(s.skills.tags.join(", ") || "—"))
            : "")
        : '<p class="text-xs text-onv">Not analyzed yet.</p>') +
      (d.status === "pending"
        ? '<button data-act="analyze" data-id="' +
          esc(d.id) +
          '" class="inline-flex items-center justify-center gap-1 px-4 py-2 rounded-lg bg-pri text-onpri text-sm font-semibold hover:opacity-90"><span class="material-symbols-outlined">auto_awesome</span>Analyze now</button>'
        : "");
  }

  function renderBreakdown() {
    var el = $("typeBreakdown");
    if (!el) return;
    var total = state.docs.length || 1;
    el.innerHTML = Object.keys(TYPES)
      .map(function (k) {
        var n = state.docs.filter(function (d) {
          return d.type === k;
        }).length;
        var pct = Math.round((n / total) * 100);
        return (
          '<div><div class="flex justify-between text-xs font-semibold mb-1"><span class="text-pri">' +
          TYPES[k].label +
          '</span><span class="text-onv">' +
          n +
          "</span></div>" +
          '<div class="h-2 rounded-full bg-high overflow-hidden"><div class="h-full rounded-full bg-sec" style="width:' +
          pct +
          '%"></div></div></div>'
        );
      })
      .join("");
  }

  function renderIssues() {
    var el = $("docIssues");
    if (!el) return;
    var items = [];
    state.docs.forEach(function (d) {
      (d.issues || []).forEach(function (i) {
        items.push({ doc: d, issue: i });
      });
    });
    if (!items.length) {
      el.innerHTML = '<p class="text-sm text-onv">No issues found.</p>';
      return;
    }
    el.innerHTML = items
      .slice(0, 6)
      .map(function (x) {
        var high = x.issue.severity === "high";
        return (
          '<div class="flex gap-2 p-3 rounded-lg ' +
          (high ? "bg-errc text-err" : "bg-amber-100 text-amber-900") +
          ' text-sm">' +
          '<span class="material-symbols-outlined">' +
          (high ? "error" : "warning") +
          "</span>" +
          '<div><b class="break-all" data-user>' +
          esc(x.doc.name) +
          '</b><p class="text-xs">' +
          esc(x.issue.text) +
          "</p></div></div>"
        );
      })
      .join("");
  }

  function renderCourseSelect() {
    var sel = $("uploadCourse");
    if (!sel || sel.dataset.ready) return;
    sel.innerHTML = state.courses
      .map(function (c) {
        return (
          '<option value="' +
          esc(c.id) +
          '" data-user>' +
          esc(c.code + " — " + c.name) +
          "</option>"
        );
      })
      .join("");
    sel.dataset.ready = "1";
  }

  function renderAll() {
    renderCourseSelect();
    renderStats();
    renderTable();
    renderDetails();
    renderBreakdown();
    renderIssues();
  }

  function findDoc(id) {
    return state.docs.filter(function (d) {
      return String(d.id) === String(id);
    })[0];
  }

  function analyzeDoc(id) {
    var d = findDoc(id);
    if (!d) return Promise.resolve();

    if (state.demo) {
      var score = 55 + Math.floor(Math.random() * 40);
      d.summary = {
        score: score,
        pages: 8 + Math.floor(Math.random() * 40),
        clos: 2 + Math.floor(Math.random() * 4),
      };
      d.status = score < 65 ? "flagged" : "analyzed";
      d.issues =
        score < 65
          ? [
              {
                severity: "medium",
                text: "Low alignment with course learning outcomes.",
              },
            ]
          : [];
      return Promise.resolve();
    }
    return request(CONFIG.base + "/" + encodeURIComponent(id) + "/analyze", {
      method: "POST",
      timeout: 150000,
    }).then(function (res) {
      var updated = res.document || res;
      Object.keys(updated).forEach(function (k) {
        d[k] = updated[k];
      });
    });
  }

  function analyzePending() {
    var pending = state.docs.filter(function (d) {
      return d.status === "pending";
    });
    if (!pending.length) {
      notify("No pending documents.");
      return;
    }

    var btn = $("analyzeAll");
    if (btn) btn.disabled = true;

    var okCount = 0;
    var failCount = 0;

    pending
      .reduce(function (p, d) {
        return p.then(function () {
          return analyzeDoc(d.id).then(
            function () {
              okCount++;
            },
            function () {
              failCount++;
            },
          );
        });
      }, Promise.resolve())
      .then(function () {
        notify(
          okCount +
            " analyzed" +
            (failCount ? ", " + failCount + " failed" : "") +
            ".",
        );
      })
      .then(function () {
        if (btn) btn.disabled = false;
        renderAll();
      });
  }

  function deleteDoc(id) {
    var d = findDoc(id);
    if (!d || !window.confirm('Delete "' + d.name + '"?')) return;

    var done = function () {
      state.docs = state.docs.filter(function (x) {
        return String(x.id) !== String(id);
      });
      if (state.selected === d.id) state.selected = null;
      state.total = Math.max(0, state.total - 1);
      renderAll();
      notify("Document deleted.");
    };
    if (state.demo) return done();
    request(CONFIG.base + "/" + encodeURIComponent(id), { method: "DELETE" })
      .then(done)
      .catch(function (e) {
        notify(e.message || "Could not delete the document.");
      });
  }

  function downloadDoc(id) {
    var d = findDoc(id);
    if (!d) return;
    if (state.demo) return notify("Download is not available in demo mode.");
    window.api.professor.downloadDocument(id, d.name).catch(function () {
      notify("Could not download the file.");
    });
  }

  function queueItem(file) {
    var q = $("uploadQueue");
    var el = document.createElement("div");
    el.className = "flex flex-col gap-1 p-3 rounded-lg bg-low";
    el.innerHTML =
      '<div class="flex justify-between gap-2 text-sm"><span class="font-semibold text-pri truncate" data-user>' +
      esc(file.name) +
      "</span>" +
      '<span class="q-status text-xs text-onv">Waiting…</span></div>' +
      '<div class="h-1.5 rounded-full bg-high overflow-hidden"><div class="q-bar h-full w-0 bg-sec transition-all"></div></div>';
    if (q) q.appendChild(el);
    return {
      status: function (text, bad) {
        var s = el.querySelector(".q-status");
        s.textContent = text;
        s.className = "q-status text-xs " + (bad ? "text-err" : "text-onv");
      },
      progress: function (p) {
        el.querySelector(".q-bar").style.width = p + "%";
      },
      remove: function (ms) {
        setTimeout(function () {
          el.remove();
        }, ms);
      },
    };
  }

  function uploadFile(file) {
    var ui = queueItem(file);
    var type = $("uploadType") ? $("uploadType").value : "syllabus";
    var courseId = $("uploadCourse") ? $("uploadCourse").value : "";
    var week =
      type === "lecture" && $("uploadWeek") ? $("uploadWeek").value : "";

    if (CONFIG.allowed.indexOf(extOf(file.name)) < 0) {
      ui.status("Unsupported file type", true);
      ui.remove(4000);
      return Promise.resolve();
    }
    if (file.size > CONFIG.maxBytes) {
      ui.status("Larger than 20 MB", true);
      ui.remove(4000);
      return Promise.resolve();
    }

    function added(doc) {
      state.docs.unshift(doc);
      state.total++;
      ui.progress(100);
      ui.status("Uploaded");
      ui.remove(2500);
      renderAll();
    }

    if (state.demo) {
      ui.progress(100);
      added({
        id: state.nextId++,
        name: file.name,
        type: type,
        courseId: courseId,
        uploadedAt: new Date().toISOString(),
        status: "pending",
        size: file.size,
        summary: null,
        issues: [],
      });
      return Promise.resolve();
    }

    var fd = new FormData();
    fd.append("file", file);
    fd.append("type", type);
    fd.append("courseId", courseId);
    if (week) fd.append("week", week);

    return window.api
      .upload(CONFIG.base, fd, function (p) {
        ui.progress(p);
        ui.status("Uploading…");
      })
      .then(function (body) {
        added(
          body.document || {
            id: state.nextId++,
            name: file.name,
            type: type,
            courseId: courseId,
            uploadedAt: new Date().toISOString(),
            status: "pending",
            size: file.size,
            summary: null,
            issues: [],
          },
        );
      })
      .catch(function (err) {
        ui.status(err.message || "Upload failed", true);
        ui.remove(5000);
      });
  }

  function handleFiles(fileList) {
    var files = Array.prototype.slice.call(fileList || []);
    if (!files.length) return;
    files
      .reduce(function (p, f) {
        return p.then(function () {
          return uploadFile(f);
        });
      }, Promise.resolve())
      .then(function () {
        var input = $("fileInput");
        if (input) input.value = "";
      });
  }

  function initDropzone() {
    var zone = $("dropzone");
    var input = $("fileInput");
    if (input)
      input.addEventListener("change", function () {
        handleFiles(input.files);
      });

    var btn = $("uploadBtn");
    if (btn && input)
      btn.addEventListener("click", function () {
        input.click();
      });

    if (!zone) return;
    ["dragenter", "dragover"].forEach(function (ev) {
      zone.addEventListener(ev, function (e) {
        e.preventDefault();
        zone.classList.add("border-sec", "bg-high");
      });
    });
    ["dragleave", "drop"].forEach(function (ev) {
      zone.addEventListener(ev, function (e) {
        e.preventDefault();
        zone.classList.remove("border-sec", "bg-high");
      });
    });
    zone.addEventListener("drop", function (e) {
      if (e.dataTransfer) handleFiles(e.dataTransfer.files);
    });
  }

  function initEvents() {
    var uploadType = $("uploadType");
    var uploadWeek = $("uploadWeek");
    if (uploadType && uploadWeek) {
      uploadType.addEventListener("change", function () {
        var isLecture = uploadType.value === "lecture";
        uploadWeek.classList.toggle("hidden", !isLecture);
        if (!isLecture) uploadWeek.value = "";
      });
    }
    ["docFilter", "typeFilter", "statusFilter"].forEach(function (id) {
      var el = $(id);
      if (el)
        el.addEventListener(
          id === "docFilter" ? "input" : "change",
          renderTable,
        );
    });

    var all = $("analyzeAll");
    if (all) all.addEventListener("click", analyzePending);

    document.addEventListener("click", function (e) {
      var actBtn = e.target.closest("[data-act]");
      if (actBtn) {
        e.stopPropagation();
        var id = actBtn.getAttribute("data-id");
        var act = actBtn.getAttribute("data-act");
        if (act === "analyze") {
          actBtn.disabled = true;
          analyzeDoc(id)
            .then(function () {
              notify("Analysis complete.");
            })
            .catch(function (err) {
              actBtn.disabled = false;
              notify(err.message || "Analysis failed.");
            })
            .then(renderAll);
        } else if (act === "download") downloadDoc(id);
        else if (act === "delete") deleteDoc(id);
        return;
      }
      var row = e.target.closest("#docRows tr[data-id]");
      if (row) {
        var doc = findDoc(row.getAttribute("data-id"));
        state.selected = doc ? doc.id : null;
        renderTable();
        renderDetails();
      }
    });
  }

  document.addEventListener("DOMContentLoaded", function () {
    initEvents();
    initDropzone();
    load()
      .then(renderAll)
      .catch(function (err) {
        window.api.showLoadError(err);
      });
  });
})();
