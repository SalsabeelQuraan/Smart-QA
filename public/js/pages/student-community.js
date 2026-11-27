/* Smart QA - public/js/pages/student-community.js : questions, answers and shared resources per course */
(function () {
  "use strict";

  var M = window.modal;
  var A = window.api;
  var esc = M.esc;
  var INPUT = M.INPUT;

  var state = { courses: [], course: "", posts: [], tab: "all" };
  var bound = false;

  function $(id) {
    return document.getElementById(id);
  }
  function notify(m) {
    A.notify(m);
  }
  function fdate(d) {
    var x = new Date(d);
    return isNaN(x.getTime())
      ? ""
      : x.toLocaleDateString(
          document.documentElement.lang === "ar" ? "ar" : "en-GB",
          { day: "2-digit", month: "short" },
        );
  }
  function field(label, input) {
    return (
      '<label class="flex flex-col gap-1 text-xs font-semibold text-onv">' +
      esc(label) +
      input +
      "</label>"
    );
  }
  function val(m, n) {
    var el = m.querySelector("[name=" + n + "]");
    return el ? el.value : "";
  }
  function safeUrl(u) {
    var s = String(u || "").trim();
    return /^https?:\/\//i.test(s) ? s : "";
  }

  function loadPosts() {
    if (!state.course) {
      state.posts = [];
      return render();
    }
    return A.get("/api/student/community", { course: state.course })
      .then(function (d) {
        state.posts = d.posts || [];
        render();
      })
      .catch(function (err) {
        A.showLoadError(err, loadPosts);
      });
  }

  function render() {
    var meta = $("meta");
    if (meta)
      meta.textContent = state.course
        ? state.course + " · " + state.posts.length + " posts"
        : "Join a course to use the community.";

    var tabs = $("tabs");
    if (tabs) {
      var defs = [
        ["all", "All", state.posts.length],
        [
          "question",
          "Questions",
          state.posts.filter(function (p) {
            return p.kind === "question";
          }).length,
        ],
        [
          "share",
          "Shared",
          state.posts.filter(function (p) {
            return p.kind === "share";
          }).length,
        ],
      ];
      tabs.innerHTML = defs
        .map(function (t) {
          var active = state.tab === t[0];
          return (
            '<button type="button" data-tab="' +
            t[0] +
            '" aria-pressed="' +
            (active ? "true" : "false") +
            '" class="px-3 py-1.5 rounded-lg text-sm font-semibold ' +
            (active ? "bg-pri text-onpri" : "bg-low text-onv hover:bg-high") +
            '">' +
            t[1] +
            ' <span class="text-[11px] opacity-75">' +
            t[2] +
            "</span></button>"
          );
        })
        .join("");
    }

    var postsEl = $("posts");
    if (postsEl) {
      var list = state.posts.filter(function (p) {
        return state.tab === "all" || p.kind === state.tab;
      });
      postsEl.innerHTML = list.length
        ? list.map(card).join("")
        : '<div class="p-8 text-center text-onv text-sm">Nothing here yet. Be the first to post!</div>';
    }
  }

  function delBtn(id) {
    return (
      '<button type="button" data-del="' +
      esc(id) +
      '" class="px-2 py-0.5 rounded-lg bg-errc text-err text-[11px] font-semibold">Delete</button>'
    );
  }

  function card(p) {
    var isQ = p.kind === "question";
    var href = safeUrl(p.url);
    var answers = (p.answers || [])
      .map(function (a) {
        return (
          '<div class="p-3 rounded-lg bg-card text-sm flex flex-col gap-1">' +
          '<div class="flex items-center justify-between gap-2 text-[11px] text-onv"><span>' +
          esc(a.author) +
          " · " +
          fdate(a.createdAt) +
          "</span>" +
          (a.mine ? delBtn(a.id) : "") +
          "</div>" +
          '<p class="text-pri whitespace-pre-wrap" data-user>' +
          esc(a.body) +
          "</p></div>"
        );
      })
      .join("");

    return (
      '<article data-post="' +
      esc(p.id) +
      '" class="p-4 rounded-xl bg-low flex flex-col gap-2">' +
      '<div class="flex items-start justify-between gap-2"><div class="min-w-0">' +
      '<div class="text-[11px] font-semibold text-onv flex items-center gap-1"><span class="material-symbols-outlined" style="font-size:16px">' +
      (isQ ? "help" : "share") +
      "</span>" +
      (isQ ? "Question" : "Shared") +
      " · " +
      esc(p.author) +
      " · " +
      fdate(p.createdAt) +
      "</div>" +
      '<h3 class="font-semibold text-pri" data-user>' +
      esc(p.title) +
      "</h3></div>" +
      (p.mine ? delBtn(p.id) : "") +
      "</div>" +
      (p.body
        ? '<p class="text-sm text-onv whitespace-pre-wrap" data-user>' +
          esc(p.body) +
          "</p>"
        : "") +
      (href
        ? '<a href="' +
          esc(href) +
          '" target="_blank" rel="noopener noreferrer" class="text-sm font-semibold text-sec hover:underline break-all" data-user>' +
          esc(href) +
          "</a>"
        : "") +
      (isQ
        ? (answers
            ? '<div class="flex flex-col gap-2 pt-1">' + answers + "</div>"
            : "") +
          '<div class="flex gap-2 pt-1"><input data-answer maxlength="2000" placeholder="Write an answer..." class="' +
          INPUT +
          '"/>' +
          '<button type="button" data-reply="' +
          esc(p.id) +
          '" class="px-4 py-2 rounded-lg bg-pri text-onpri text-sm font-semibold hover:opacity-90 whitespace-nowrap">Reply</button></div>'
        : "") +
      "</article>"
    );
  }

  function post(kind) {
    if (!state.course) return notify("Join a course first.");
    var share = kind === "share";
    var body =
      field(
        share ? "Title" : "Your question",
        '<input name="title" maxlength="150" class="' + INPUT + '"/>',
      ) +
      (share
        ? field(
            "Link (optional)",
            '<input name="url" placeholder="https://" class="' + INPUT + '"/>',
          )
        : "") +
      field(
        share ? "Note (optional if you add a link)" : "Details (optional)",
        '<textarea name="body" rows="4" maxlength="2000" class="' +
          INPUT +
          '"></textarea>',
      );
    M.open(
      share ? "Share a resource" : "Ask a question",
      body,
      function (m) {
        var title = val(m, "title").trim();
        var url = share ? val(m, "url").trim() : "";
        var note = val(m, "body").trim();
        if (!title) {
          notify("Please enter a title.");
          return Promise.reject(new Error("validation"));
        }
        if (share && !url && !note) {
          notify("Add a link or a note to share.");
          return Promise.reject(new Error("validation"));
        }
        return A.post("/api/student/community", {
          course: state.course,
          kind: kind,
          title: title,
          url: url,
          body: note,
        }).then(function () {
          notify("Posted.");
          return loadPosts();
        });
      },
      { saveText: "Post" },
    );
  }

  function bindEvents() {
    var postsEl = $("posts");
    if (postsEl) {
      postsEl.addEventListener("click", function (e) {
        var r = e.target.closest("[data-reply]");
        if (r) {
          var postEl = r.closest("[data-post]");
          var inp = postEl ? postEl.querySelector("[data-answer]") : null;
          var text = inp ? inp.value.trim() : "";
          if (!text) return;
          r.disabled = true;
          A.post(
            "/api/student/community/" +
              r.getAttribute("data-reply") +
              "/answers",
            { body: text },
          )
            .then(function () {
              r.disabled = false;
              notify("Answer posted.");
              return loadPosts();
            })
            .catch(function (err) {
              r.disabled = false;
              notify(err.message || "Could not post the answer.");
            });
          return;
        }
        var d = e.target.closest("[data-del]");
        if (d) {
          var id = d.getAttribute("data-del");
          M.open(
            "Delete post",
            '<p class="text-sm text-onv">This cannot be undone. Answers under a question are deleted with it.</p>',
            function () {
              return A.del("/api/student/community/" + id).then(function () {
                notify("Deleted.");
                return loadPosts();
              });
            },
            { saveText: "Delete", danger: true },
          );
        }
      });
    }

    var tabsEl = $("tabs");
    if (tabsEl) {
      tabsEl.addEventListener("click", function (e) {
        var b = e.target.closest("[data-tab]");
        if (b) {
          state.tab = b.getAttribute("data-tab");
          render();
        }
      });
    }

    var askBtn = $("askBtn");
    if (askBtn) {
      askBtn.addEventListener("click", function () {
        post("question");
      });
    }

    var shareBtn = $("shareBtn");
    if (shareBtn) {
      shareBtn.addEventListener("click", function () {
        post("share");
      });
    }

    var sel = $("courseSelect");
    if (sel) {
      sel.addEventListener("change", function () {
        state.course = sel.value;
        loadPosts();
      });
    }
  }

  function loadCourses() {
    var sel = $("courseSelect");
    return A.student
      .courses()
      .then(function (d) {
        state.courses = (d.courses || []).filter(function (c) {
          return c.status === "active";
        });
        if (sel) {
          sel.innerHTML = state.courses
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
          state.course = state.courses.length ? sel.value : "";
        } else {
          state.course = state.courses.length ? state.courses[0].code : "";
        }
        return loadPosts();
      })
      .catch(function (err) {
        A.showLoadError(err, loadCourses);
      });
  }

  function init() {
    if (!bound) {
      bindEvents();
      bound = true;
    }
    loadCourses();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
