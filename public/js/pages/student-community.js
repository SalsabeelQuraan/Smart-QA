/* Smart QA - public/js/pages/student-community.js : questions, answers and shared resources per course */
(function () {
  "use strict";

  var M = window.modal;
  var A = window.api;
  var esc = M.esc;
  var INPUT = M.INPUT;
  var read = window.qaStore.read;

  var CONFIG = {
    langKey: "qa-lang",
  };

  var i18n = null;
  var state = { courses: [], courseId: "", posts: [], tab: "all" };
  var bound = false;
  var postSeq = 0;

  function $(id) {
    return document.getElementById(id);
  }
  function notify(m) {
    A.notify(m);
  }
  function t(key, params) {
    if (!i18n || typeof i18n.t !== "function") return key;
    return i18n.t(key, params);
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
  function getSelectedCourse() {
    return (
      state.courses.find(function (c) {
        return String(c.id) === String(state.courseId);
      }) || null
    );
  }

  function loadPosts() {
    var seq = ++postSeq;
    if (!state.courseId) {
      state.posts = [];
      render();
      return Promise.resolve();
    }
    return A.get("/api/student/community", { courseId: state.courseId })
      .then(function (d) {
        if (seq !== postSeq) return;
        state.posts = d.posts || [];
        render();
      })
      .catch(function (err) {
        if (seq !== postSeq) return;
        A.showLoadError(err, loadPosts);
      });
  }

  function render() {
    document.title = t("community.pageTitle");

    var meta = $("meta");
    if (meta) {
      var currentCourse = getSelectedCourse();
      meta.textContent = currentCourse
        ? t("community.metaCoursePosts", {
            course: currentCourse.code,
            count: state.posts.length,
          })
        : t("community.joinToUse");
    }

    var tabs = $("tabs");
    if (tabs) {
      var defs = [
        ["all", t("community.tabAll"), state.posts.length],
        [
          "question",
          t("community.tabQuestions"),
          state.posts.filter(function (p) {
            return p.kind === "question";
          }).length,
        ],
        [
          "share",
          t("community.tabShared"),
          state.posts.filter(function (p) {
            return p.kind === "share";
          }).length,
        ],
      ];
      tabs.innerHTML = defs
        .map(function (tabItem) {
          var active = state.tab === tabItem[0];
          return (
            '<button type="button" data-tab="' +
            tabItem[0] +
            '" aria-pressed="' +
            (active ? "true" : "false") +
            '" class="px-3 py-1.5 rounded-lg text-sm font-semibold ' +
            (active ? "bg-pri text-onpri" : "bg-low text-onv hover:bg-high") +
            '">' +
            esc(tabItem[1]) +
            ' <span class="text-[11px] opacity-75">' +
            tabItem[2] +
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
        : '<div class="p-8 text-center text-onv text-sm">' +
          esc(t("community.emptyPosts")) +
          "</div>";
    }
  }

  function delBtn(id) {
    return (
      '<button type="button" data-del="' +
      esc(id) +
      '" class="px-2 py-0.5 rounded-lg bg-errc text-err text-[11px] font-semibold">' +
      esc(t("community.deleteBtn")) +
      "</button>"
    );
  }

  function card(p) {
    var isQ = p.kind === "question";
    var href = safeUrl(p.url);
    var answers = (p.answers || [])
      .map(function (a) {
        return (
          '<div class="p-3 rounded-lg bg-card text-sm flex flex-col gap-1">' +
          '<div class="flex items-center justify-between gap-2 text-[11px] text-onv"><span data-user>' +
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
      esc(isQ ? t("community.kindQuestion") : t("community.kindShared")) +
      " · <span data-user>" +
      esc(p.author) +
      "</span> · " +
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
          '<div class="flex gap-2 pt-1"><input data-answer maxlength="2000" placeholder="' +
          esc(t("community.answerPlaceholder")) +
          '" class="' +
          INPUT +
          '"/>' +
          '<button type="button" data-reply="' +
          esc(p.id) +
          '" class="px-4 py-2 rounded-lg bg-pri text-onpri text-sm font-semibold hover:opacity-90 whitespace-nowrap">' +
          esc(t("community.replyBtn")) +
          "</button></div>"
        : "") +
      "</article>"
    );
  }

  function post(kind) {
    if (!state.courseId) return notify(t("community.joinFirst"));
    var share = kind === "share";
    var body =
      field(
        share ? t("community.fieldTitle") : t("community.fieldQuestion"),
        '<input name="title" maxlength="150" class="' + INPUT + '"/>',
      ) +
      (share
        ? field(
            t("community.fieldLink"),
            '<input name="url" placeholder="' +
              esc(t("community.linkPlaceholder")) +
              '" class="' +
              INPUT +
              '"/>',
          )
        : "") +
      field(
        share ? t("community.fieldNote") : t("community.fieldDetails"),
        '<textarea name="body" rows="4" maxlength="2000" class="' +
          INPUT +
          '"></textarea>',
      );
    M.open(
      share ? t("community.modalShareTitle") : t("community.modalAskTitle"),
      body,
      function (m) {
        var title = val(m, "title").trim();
        var url = share ? val(m, "url").trim() : "";
        var note = val(m, "body").trim();
        if (!title) {
          notify(t("community.errTitleReq"));
          return Promise.reject(new Error("validation"));
        }
        if (share && !url && !note) {
          notify(t("community.errShareEmpty"));
          return Promise.reject(new Error("validation"));
        }
        if (share && url && !safeUrl(url)) {
          notify(
            t("community.errInvalidUrl") || "Please enter a valid http(s) URL.",
          );
          return Promise.reject(new Error("validation"));
        }
        return A.post("/api/student/community", {
          courseId: state.courseId,
          kind: kind,
          title: title,
          url: url,
          body: note,
        }).then(function () {
          notify(t("community.postedToast"));
          return loadPosts();
        });
      },
      { saveText: t("community.modalPostSave") },
    );
  }

  function submitReply(btn) {
    if (!btn || btn.disabled) return;
    var postEl = btn.closest("[data-post]");
    var inp = postEl ? postEl.querySelector("[data-answer]") : null;
    var text = inp ? inp.value.trim() : "";
    if (!text) return;
    var postId = btn.getAttribute("data-reply");
    btn.disabled = true;
    A.post(
      "/api/student/community/" + encodeURIComponent(postId) + "/answers",
      { body: text },
    )
      .then(function () {
        notify(t("community.answerPostedToast"));
        return loadPosts();
      })
      .catch(function (err) {
        notify((err && err.message) || t("community.answerPostFailed"));
      })
      .finally(function () {
        btn.disabled = false;
      });
  }

  function bindEvents() {
    var postsEl = $("posts");
    if (postsEl) {
      postsEl.addEventListener("keydown", function (e) {
        if (e.key !== "Enter" || e.isComposing) return;
        var inp = e.target.closest("[data-answer]");
        if (!inp) return;
        e.preventDefault();
        var postEl = inp.closest("[data-post]");
        var btn = postEl ? postEl.querySelector("[data-reply]") : null;
        submitReply(btn);
      });

      postsEl.addEventListener("click", function (e) {
        var r = e.target.closest("[data-reply]");
        if (r) {
          submitReply(r);
          return;
        }
        var d = e.target.closest("[data-del]");
        if (d) {
          var id = d.getAttribute("data-del");
          M.open(
            t("community.deleteModalTitle"),
            '<p class="text-sm text-onv">' +
              esc(t("community.deleteModalBody")) +
              "</p>",
            function () {
              return A.del(
                "/api/student/community/" + encodeURIComponent(id),
              ).then(function () {
                notify(t("community.deletedToast"));
                return loadPosts();
              });
            },
            { saveText: t("community.deleteModalSave"), danger: true },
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
        state.courseId = sel.value;
        loadPosts();
      });
    }

    window.addEventListener("qa:prefs", async function (e) {
      var nextLang = e && e.detail && e.detail.lang;
      if (nextLang && i18n && typeof i18n.setLang === "function") {
        await i18n.setLang(nextLang);
        render();
      }
    });
  }

  function loadCourses() {
    var sel = $("courseSelect");
    var prevCourseId = state.courseId;
    return A.student
      .courses()
      .then(function (d) {
        state.courses = (d.courses || []).filter(function (c) {
          return c.status === "active";
        });
        var keepPrev = state.courses.some(function (c) {
          return String(c.id) === String(prevCourseId);
        });
        if (sel) {
          sel.innerHTML = state.courses
            .map(function (c) {
              var selected =
                keepPrev && String(c.id) === String(prevCourseId)
                  ? " selected"
                  : "";
              return (
                '<option value="' +
                esc(String(c.id)) +
                '"' +
                selected +
                " data-user>" +
                esc(c.code + " — " + c.name) +
                "</option>"
              );
            })
            .join("");
          state.courseId = state.courses.length ? sel.value : "";
        } else {
          state.courseId = keepPrev
            ? String(prevCourseId)
            : state.courses.length
              ? String(state.courses[0].id)
              : "";
        }
        return loadPosts();
      })
      .catch(function (err) {
        A.showLoadError(err, loadCourses);
      });
  }

  async function init() {
    var savedLang = read(CONFIG.langKey) === "ar" ? "ar" : "en";
    if (window.qaI18n && typeof window.qaI18n.init === "function") {
      i18n = await window.qaI18n.init(savedLang);
    }
    if (!bound) {
      bindEvents();
      bound = true;
    }
    loadCourses();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
