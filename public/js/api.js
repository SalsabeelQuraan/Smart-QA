/* Smart QA - public/js/api.js
   Shared API client, loaded on every page after toast.js and before layout.js.
   Exposes window.api with:
     - config            : endpoints, storage keys, redirects (edit here once)
     - session helpers   : getUser, setSession, updateUser, clearSession, isAuthed
     - request helpers   : request, get, post, put, patch, del, upload, download
     - guards            : guard(role), redirectIfAuthed(), logout()
     - endpoint wrappers : api.auth.*, api.student.*, api.professor.*

   Behaviour:
     - Uses cookie-based authentication (credentials: "same-origin") and JSON headers.
     - Normalizes errors to Error { status, data, message } (status = 0 for network errors).
     - On 401 clears the session and redirects to login (disable per call with { auth: false }).
     - Works from root pages (index/login/register/settings) and from /professor and /student.
     - Does nothing on its own: pages that don't call it are not affected. The role guard is
       opt-in (api.guard()) so pages keep working in demo mode without a server.
*/
(function (global) {
  "use strict";

  var store = {
    read: function (key, area) {
      try {
        if (area) return area.getItem(key);
        return localStorage.getItem(key) || sessionStorage.getItem(key);
      } catch (e) {
        return null;
      }
    },
    write: function (key, value, area) {
      try {
        (area || localStorage).setItem(key, value);
      } catch (e) {}
    },
    remove: function (key, area) {
      try {
        (area || localStorage).removeItem(key);
      } catch (e) {}
    },
  };
  global.qaStore = store;
  var read = store.read,
    write = store.write,
    remove = store.remove;

  var config = {
    baseUrl: "",
    userKey: "qa-user",
    langKey: "qa-lang",
    timeoutMs: 15000,
    loginPage: "login.html",
    dashboards: {
      professor: "professor/dashboard.html",
      student: "student/dashboard.html",
    },
  };

  var redirecting401 = false;

  // Remove legacy token storage left over from pre-cookie sessions.
  remove("qa-token");
  remove("qa-token", sessionStorage);

  function tApi(key, fallback) {
    var i18n = global.qaI18n;
    if (i18n && typeof i18n.t === "function") {
      var val = i18n.t(key);
      if (val && val !== key) return val;
    }
    return fallback;
  }

  function parseUser(raw) {
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch (e) {
      return null;
    }
  }

  function getUser() {
    var primary = parseUser(read(config.userKey, localStorage));
    if (primary) return primary;
    return parseUser(read(config.userKey, sessionStorage));
  }

  function isAuthed() {
    return !!getUser();
  }

  function clearSession() {
    [localStorage, sessionStorage].forEach(function (area) {
      remove(config.userKey, area);
    });
  }

  function setSession(data, remember) {
    var area = remember === false ? sessionStorage : localStorage;
    var other = remember === false ? localStorage : sessionStorage;
    remove(config.userKey, other);
    if (data && data.user) {
      write(config.userKey, JSON.stringify(data.user), area);
    }
  }

  function updateUser(patch) {
    var user = Object.assign({}, getUser() || {}, patch || {});
    var area =
      read(config.userKey, localStorage) != null
        ? localStorage
        : read(config.userKey, sessionStorage) != null
          ? sessionStorage
          : localStorage;
    write(config.userKey, JSON.stringify(user), area);
    return user;
  }

  function rootPrefix() {
    return /\/(professor|student)\/[^/]*$/.test(global.location.pathname)
      ? "../"
      : "";
  }

  function loginUrl() {
    return rootPrefix() + config.loginPage;
  }

  function dashboardUrl(role) {
    var target = config.dashboards[role] || config.dashboards.student;
    return rootPrefix() + target;
  }

  function notify(msg) {
    if (typeof global.toast === "function") return global.toast(msg);
    if (typeof global.showToast === "function") return global.showToast(msg);
  }

  function buildUrl(path, params) {
    var url = /^https?:\/\//i.test(path) ? path : config.baseUrl + path;
    if (params) {
      var qs = Object.keys(params)
        .filter(function (k) {
          return params[k] != null && params[k] !== "" && params[k] !== "all";
        })
        .map(function (k) {
          return encodeURIComponent(k) + "=" + encodeURIComponent(params[k]);
        })
        .join("&");
      if (qs) url += (url.indexOf("?") >= 0 ? "&" : "?") + qs;
    }
    return url;
  }

  function makeError(message, status, data) {
    var err = new Error(message);
    err.status = status;
    err.data = data || null;
    return err;
  }

  function handleUnauthorized() {
    clearSession();
    if (redirecting401) return;
    var targetLogin = loginUrl();
    if (global.location.pathname.indexOf(config.loginPage) === -1) {
      redirecting401 = true;
      global.location.href = targetLogin;
    }
  }

  function request(path, options) {
    options = options || {};
    var method = (options.method || "GET").toUpperCase();
    var headers = Object.assign(
      { Accept: "application/json" },
      options.headers || {},
    );
    var init = { method: method, credentials: "same-origin", headers: headers };

    if (options.body != null) {
      if (typeof FormData !== "undefined" && options.body instanceof FormData) {
        init.body = options.body;
      } else {
        headers["Content-Type"] = headers["Content-Type"] || "application/json";
        init.body =
          typeof options.body === "string"
            ? options.body
            : JSON.stringify(options.body);
      }
    }

    var controller =
      typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = null;
    if (controller) {
      init.signal = controller.signal;
      timer = setTimeout(function () {
        controller.abort();
      }, options.timeout || config.timeoutMs);
      if (options.signal) {
        if (options.signal.aborted) controller.abort();
        else
          options.signal.addEventListener("abort", function () {
            controller.abort();
          });
      }
    }

    return fetch(buildUrl(path, options.params), init)
      .then(function (res) {
        clearTimeout(timer);

        if (res.status === 401 && options.auth !== false) {
          handleUnauthorized();
          throw makeError("unauthorized", 401);
        }
        if (options.raw) {
          if (!res.ok) throw makeError("HTTP " + res.status, res.status);
          return res;
        }
        return res.text().then(function (text) {
          var data = {};
          if (text) {
            try {
              data = JSON.parse(text);
            } catch (e) {
              data = { message: text };
            }
          }
          if (!res.ok) {
            throw makeError(
              (data && (data.message || data.error)) || "HTTP " + res.status,
              res.status,
              data,
            );
          }
          return data;
        });
      })
      .catch(function (err) {
        clearTimeout(timer);
        if (err && err.status != null) throw err;
        var aborted = err && err.name === "AbortError";
        throw makeError(aborted ? "timeout" : "network", 0);
      });
  }

  function get(path, params, opts) {
    return request(
      path,
      Object.assign({}, opts, { method: "GET", params: params }),
    );
  }
  function post(path, body, opts) {
    return request(
      path,
      Object.assign({}, opts, {
        method: "POST",
        body: body == null ? {} : body,
      }),
    );
  }
  function put(path, body, opts) {
    return request(
      path,
      Object.assign({}, opts, {
        method: "PUT",
        body: body == null ? {} : body,
      }),
    );
  }
  function patch(path, body, opts) {
    return request(
      path,
      Object.assign({}, opts, {
        method: "PATCH",
        body: body == null ? {} : body,
      }),
    );
  }
  function del(path, body, opts) {
    return request(
      path,
      Object.assign({}, opts, { method: "DELETE", body: body }),
    );
  }

  function upload(path, formData, onProgress, opts) {
    opts = opts || {};
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      xhr.open(opts.method || "POST", buildUrl(path, opts.params));
      xhr.setRequestHeader("Accept", "application/json");
      if (opts.headers) {
        Object.keys(opts.headers).forEach(function (k) {
          xhr.setRequestHeader(k, opts.headers[k]);
        });
      }
      xhr.withCredentials = true;

      if (xhr.upload && typeof onProgress === "function") {
        xhr.upload.onprogress = function (e) {
          if (e.lengthComputable)
            onProgress(Math.round((e.loaded / e.total) * 100));
        };
      }
      xhr.onload = function () {
        var data = {};
        try {
          if (xhr.responseText) data = JSON.parse(xhr.responseText);
        } catch (e) {}
        if (xhr.status === 401 && opts.auth !== false) {
          handleUnauthorized();
          return reject(makeError("unauthorized", 401));
        }
        if (xhr.status >= 200 && xhr.status < 300) return resolve(data);
        reject(
          makeError(
            (data && (data.message || data.error)) || "HTTP " + xhr.status,
            xhr.status,
            data,
          ),
        );
      };
      xhr.onerror = function () {
        reject(makeError("network", 0));
      };
      xhr.ontimeout = function () {
        reject(makeError("timeout", 0));
      };
      xhr.timeout = opts.timeout || 120000;
      xhr.send(formData);
    });
  }

  function download(path, filename, params) {
    return request(path, { params: params, raw: true })
      .then(function (res) {
        var cd = res.headers.get("Content-Disposition") || "";
        var star = /filename\*=UTF-8''([^;]+)/i.exec(cd);
        var plain = /filename="?([^";]+)"?/i.exec(cd);
        var serverName = "";
        try {
          serverName = star
            ? decodeURIComponent(star[1])
            : plain
              ? plain[1]
              : "";
        } catch (e) {}

        return res.blob().then(function (blob) {
          return { blob: blob, name: serverName || filename || "download" };
        });
      })
      .then(function (file) {
        var url = URL.createObjectURL(file.blob);
        var a = document.createElement("a");
        a.href = url;
        a.download = file.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () {
          URL.revokeObjectURL(url);
        }, 1000);
      });
  }

  function guard(role) {
    role = role || (document.body && document.body.getAttribute("data-role"));
    var user = getUser();
    if (!isAuthed() || !user) {
      global.location.href = loginUrl();
      return false;
    }
    if (role && user.role && user.role !== role) {
      global.location.href = dashboardUrl(user.role);
      return false;
    }
    return true;
  }

  function redirectIfAuthed() {
    var user = getUser();
    if (isAuthed() && user && user.role) {
      global.location.href = dashboardUrl(user.role);
      return true;
    }
    return false;
  }

  function logout(redirect) {
    var done = function () {
      clearSession();
      if (redirect !== false) global.location.href = loginUrl();
    };
    return request("/api/auth/logout", {
      method: "POST",
      body: {},
      auth: false,
    }).then(done, done);
  }

  var auth = {
    login: function (email, password, remember) {
      return post(
        "/api/auth/login",
        { email: email, password: password, remember: !!remember },
        { auth: false },
      ).then(function (d) {
        redirecting401 = false;
        setSession(d, !!remember);
        return d;
      });
    },
    register: function (payload) {
      return post("/api/auth/register", payload, { auth: false }).then(
        function (d) {
          if (d && d.user) {
            redirecting401 = false;
            setSession(d, true);
          }
          return d;
        },
      );
    },
    me: function () {
      return get("/api/auth/me").then(function (d) {
        var u = d.user || d;
        if (u && (u.email || u.name)) updateUser(u);
        return d;
      });
    },
    updateProfile: function (payload) {
      return put("/api/auth/profile", payload).then(function (d) {
        updateUser(Object.assign({}, payload, d && d.user));
        return d;
      });
    },
    changePassword: function (currentPassword, newPassword) {
      return put("/api/auth/password", {
        currentPassword: currentPassword,
        newPassword: newPassword,
      });
    },
    savePreferences: function (prefs) {
      return put("/api/auth/preferences", prefs);
    },
    deleteAccount: function (password) {
      return del("/api/auth/account", { password: password }).then(
        function (d) {
          clearSession();
          return d;
        },
      );
    },
    logout: logout,
  };

  function enc(v) {
    return encodeURIComponent(v);
  }

  var student = {
    dashboard: function () {
      return get("/api/student/dashboard");
    },
    courses: function (term) {
      return get("/api/student/courses", { term: term });
    },
    exams: function () {
      return get("/api/student/exams");
    },
    grades: function (term) {
      return get("/api/student/grades", { term: term });
    },
    achievements: function () {
      return get("/api/student/achievements");
    },
    planner: function (params) {
      return get("/api/student/planner", params);
    },
    resources: function () {
      return get("/api/student/resources");
    },
    resourceView: function (id) {
      return post("/api/student/resources/" + enc(id) + "/view");
    },
    resourceSave: function (id, saved) {
      return post("/api/student/resources/" + enc(id) + "/save", {
        saved: !!saved,
      });
    },
    resourceComplete: function (id, completed) {
      return post("/api/student/resources/" + enc(id) + "/complete", {
        completed: !!completed,
      });
    },
    resourceDownload: function (id, name) {
      return download("/api/student/resources/" + enc(id) + "/download", name);
    },
  };

  var professor = {
    dashboard: function (course) {
      return get("/api/professor/dashboard", { course: course });
    },

    documents: function () {
      return get("/api/professor/documents");
    },
    uploadDocument: function (formData, onProgress) {
      return upload("/api/professor/documents", formData, onProgress);
    },
    analyzeDocument: function (id) {
      return post("/api/professor/documents/" + enc(id) + "/analyze");
    },
    deleteDocument: function (id) {
      return del("/api/professor/documents/" + enc(id));
    },
    downloadDocument: function (id, name) {
      return download(
        "/api/professor/documents/" + enc(id) + "/download",
        name,
      );
    },

    exams: function () {
      return get("/api/professor/exams");
    },
    analyzeExam: function (id) {
      return post("/api/professor/exams/" + enc(id) + "/analyze");
    },

    lectures: function () {
      return get("/api/professor/lectures");
    },
    analyzeLecture: function (id) {
      return post("/api/professor/lectures/" + enc(id) + "/analyze");
    },

    recommendations: function () {
      return get("/api/professor/recommendations");
    },
    recommendationAction: function (id, action) {
      return post("/api/professor/recommendations/" + enc(id) + "/" + action);
    },

    reports: function () {
      return get("/api/professor/reports");
    },
    report: function (id) {
      return get("/api/professor/reports/" + enc(id));
    },
    createReport: function (cfg) {
      return post("/api/professor/reports", cfg);
    },
    retryReport: function (id) {
      return post("/api/professor/reports/" + enc(id) + "/retry");
    },
    deleteReport: function (id) {
      return del("/api/professor/reports/" + enc(id));
    },
    downloadReport: function (id, name) {
      return download("/api/professor/reports/" + enc(id) + "/download", name);
    },
    createSchedule: function (cfg) {
      return post("/api/professor/reports/schedules", cfg);
    },
    deleteSchedule: function (id) {
      return del("/api/professor/reports/schedules/" + enc(id));
    },

    risk: function (course) {
      return get("/api/professor/risk", { course: course });
    },
    notifyStudents: function (studentIds) {
      return post("/api/professor/risk/notify", { studentIds: studentIds });
    },
    createIntervention: function (studentId, type) {
      return post("/api/professor/risk/interventions", {
        studentId: studentId,
        type: type,
      });
    },
  };

  function demoEnabled() {
    var host = global.location.hostname;
    if (host !== "localhost" && host !== "127.0.0.1") return false;
    try {
      var q = new URLSearchParams(global.location.search).get("demo");
      if (q === "1") localStorage.setItem("qa-demo", "1");
      if (q === "0") localStorage.removeItem("qa-demo");
      return localStorage.getItem("qa-demo") === "1";
    } catch (e) {
      return false;
    }
  }

  function showLoadError(err, retry) {
    if (err && err.message === "unauthorized") return;
    var old = document.getElementById("loadError");
    if (old) old.remove();
    var main = document.querySelector("main");
    if (!main) return;

    var box = document.createElement("div");
    box.id = "loadError";
    box.setAttribute("role", "alert");
    box.className =
      "flex flex-wrap items-center justify-between gap-3 p-4 mt-6 rounded-xl bg-errc text-err text-sm";

    var msg = document.createElement("span");
    msg.className = "font-semibold";
    msg.textContent =
      err && err.status === 429
        ? tApi(
            "api.rateLimitMsg",
            "Too many requests. Please wait a moment and try again.",
          )
        : tApi(
            "api.loadErrorMsg",
            "Could not load data from the server. Please check your connection and try again.",
          );

    var btn = document.createElement("button");
    btn.type = "button";
    btn.className =
      "px-4 py-2 rounded-lg bg-err text-white font-semibold hover:opacity-90";
    btn.textContent = tApi("api.retryBtn", "Retry");
    btn.addEventListener("click", function () {
      if (typeof retry === "function") {
        box.remove();
        retry();
      } else global.location.reload();
    });

    box.appendChild(msg);
    box.appendChild(btn);
    main.insertBefore(box, main.firstChild);
  }

  global.api = {
    config: config,

    getUser: getUser,
    setSession: setSession,
    updateUser: updateUser,
    clearSession: clearSession,
    isAuthed: isAuthed,

    request: request,
    get: get,
    post: post,
    put: put,
    patch: patch,
    del: del,
    upload: upload,
    download: download,

    guard: guard,
    redirectIfAuthed: redirectIfAuthed,
    logout: logout,
    loginUrl: loginUrl,
    dashboardUrl: dashboardUrl,
    notify: notify,
    demoEnabled: demoEnabled,
    showLoadError: showLoadError,

    csvCell: function (v) {
      var s = String(v == null ? "" : v);
      if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
      return '"' + s.replace(/"/g, '""') + '"';
    },
    auth: auth,
    student: student,
    professor: professor,
  };
})(window);
