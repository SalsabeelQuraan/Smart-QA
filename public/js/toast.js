/* Smart QA - public/js/toast.js
   Tiny toast notifier, loaded first on every page (before api.js and layout.js).

   Uses the <div id="toast"> that every page already contains (fixed, bottom-center,
   opacity-0 + transition-opacity). If the element is missing it is created.

   API:
     toast('Saved.')                          -> default message, 2.8 s
     toast('Failed', { type: 'error' })       -> type: 'info' | 'success' | 'error' | 'warning'
     toast('Saved', { duration: 4000 })       -> custom duration in ms (0 = stay until next toast)
     toast.success(msg) / toast.error(msg) / toast.warning(msg) / toast.info(msg)
     toast.hide()
   Also exposed as window.showToast (same function).

   Behaviour:
     - One toast at a time: a new message replaces the current one and restarts the timer.
     - Messages are inserted as text (safe against HTML injection).
     - Announced to screen readers (role="status", aria-live="polite"; errors use "assertive").
     - Colors for the types are applied through inline styles so they work without extra CSS.
*/
(function (global) {
  "use strict";

  var DEFAULT_MS = 2800;
  var ERROR_MS = 4200;
  var timer = null;
  var queued = null;
  var queueScheduled = false;

  var TYPES = {
    info: { bg: "", color: "", icon: "" },
    success: {
      bg: "rgb(var(--sec))",
      color: "rgb(var(--onpri))",
      icon: "check_circle",
    },
    error: {
      bg: "rgb(var(--err))",
      color: "rgb(var(--onpri))",
      icon: "error",
    },
    warning: {
      bg: "rgb(var(--acc))",
      color: "rgb(var(--onpri))",
      icon: "warning",
    },
  };

  function resolveMessage(message, params) {
    var raw = String(message);
    var i18n = global.qaI18n;
    if (i18n && typeof i18n.t === "function") {
      var translated = i18n.t(raw, params);
      if (translated && translated !== raw) return translated;
    }
    return raw;
  }

  function syncCenterAxis(el) {
    var isRtl =
      document.documentElement.dir === "rtl" ||
      (document.body && document.body.dir === "rtl");
    el.classList.toggle("-translate-x-1/2", !isRtl);
    el.classList.toggle("translate-x-1/2", isRtl);
  }

  function getEl() {
    var el = document.getElementById("toast");
    if (el) return el;
    if (!document.body) return null;

    el = document.createElement("div");
    el.id = "toast";
    el.className =
      "fixed bottom-6 start-1/2 -translate-x-1/2 bg-pri text-onpri px-4 py-2 rounded-lg text-sm shadow-lg opacity-0 transition-opacity pointer-events-none z-[60]";
    document.body.appendChild(el);
    return el;
  }

  function hide() {
    clearTimeout(timer);
    queued = null;
    var el = document.getElementById("toast");
    if (el) {
      el.classList.add("opacity-0");
      el.style.pointerEvents = "none";
    }
  }

  function show(message, options) {
    if (message == null || message === "") return;
    var opts =
      typeof options === "number" ? { duration: options } : options || {};

    var el = getEl();
    if (!el) {
      queued = { message: message, options: opts };
      if (!queueScheduled) {
        queueScheduled = true;
        document.addEventListener(
          "DOMContentLoaded",
          function () {
            queueScheduled = false;
            var pending = queued;
            queued = null;
            if (pending) show(pending.message, pending.options);
          },
          { once: true },
        );
      }
      return;
    }

    var type = TYPES[opts.type] ? opts.type : "info";
    var style = TYPES[type];
    var finalText = resolveMessage(message, opts.params);

    syncCenterAxis(el);
    el.setAttribute("data-toast-type", type);
    el.setAttribute("role", type === "error" ? "alert" : "status");
    el.setAttribute("aria-live", type === "error" ? "assertive" : "polite");

    el.textContent = "";
    if (style.icon) {
      var ic = document.createElement("span");
      ic.className = "material-symbols-outlined";
      ic.setAttribute("aria-hidden", "true");
      ic.style.cssText =
        "font-size:18px;vertical-align:middle;margin-inline-end:6px";
      ic.textContent = style.icon;
      el.appendChild(ic);
    }
    el.appendChild(document.createTextNode(finalText));

    el.style.backgroundColor = style.bg;
    el.style.color = style.color;
    el.style.pointerEvents = "none";

    el.classList.add("opacity-0");
    void el.offsetWidth;
    el.classList.remove("opacity-0");

    clearTimeout(timer);
    var rawMs = opts.duration != null ? Number(opts.duration) : DEFAULT_MS;
    var ms = Number.isFinite(rawMs) && rawMs >= 0 ? rawMs : DEFAULT_MS;
    if (ms > 0) timer = setTimeout(hide, ms);
  }

  show.show = show;
  show.hide = hide;
  show.info = function (m, o) {
    return show(m, Object.assign({}, o, { type: "info" }));
  };
  show.success = function (m, o) {
    return show(m, Object.assign({}, o, { type: "success" }));
  };
  show.error = function (m, o) {
    return show(
      m,
      Object.assign({}, o, {
        type: "error",
        duration: o && o.duration != null ? o.duration : ERROR_MS,
      }),
    );
  };
  show.warning = function (m, o) {
    return show(m, Object.assign({}, o, { type: "warning" }));
  };

  global.toast = show;
  global.showToast = show;
})(window);
