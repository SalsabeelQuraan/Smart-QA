/* Smart QA - public/js/common.js
   Small helpers shared by the dashboard pages (loaded after api.js):
   window.qa = { esc (HTML escape), notify (toast), size (fit an SVG to its box),
                 onResize (debounced resize hooks), kpi (KPI card HTML),
                 donut (SVG donut ring), clamp, sum, mean, round, rng } */
(function (g) {
  "use strict";

  var DONUT_COLORS = {
    pri: "text-pri",
    sec: "text-sec",
    err: "text-err",
    good: "text-emerald-500",
    warn: "text-amber-500",
    info: "text-sky-500",
  };

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      }[c];
    });
  }

  function notify(msg) {
    if (g.api && typeof g.api.notify === "function") g.api.notify(msg);
  }

  function size(svg, defW, defH) {
    var fallbackW = Number.isFinite(Number(defW)) ? Number(defW) : 0;
    var fallbackH = Number.isFinite(Number(defH)) ? Number(defH) : 0;
    if (!svg) return { W: fallbackW, H: fallbackH };
    var r = svg.getBoundingClientRect();
    var W = Math.round(r.width) || fallbackW;
    var H = Math.round(r.height) || fallbackH;
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
    return { W: W, H: H };
  }

  function clamp(n, minVal, maxVal) {
    var num = Number(n);
    var lo = Number(minVal);
    var hi = Number(maxVal);
    if (!Number.isFinite(num)) return Number.isFinite(lo) ? lo : 0;
    if (Number.isFinite(lo) && num < lo) num = lo;
    if (Number.isFinite(hi) && num > hi) num = hi;
    return num;
  }

  function sum(arr) {
    if (!Array.isArray(arr) || !arr.length) return 0;
    return arr.reduce(function (acc, val) {
      var num = Number(val);
      return acc + (Number.isFinite(num) ? num : 0);
    }, 0);
  }

  function mean(arr) {
    if (!Array.isArray(arr) || !arr.length) return 0;
    return sum(arr) / arr.length;
  }

  function round(val, decimals) {
    var num = Number(val);
    if (!Number.isFinite(num)) return 0;
    var d =
      decimals == null
        ? 0
        : Math.max(0, Math.min(10, parseInt(decimals, 10) || 0));
    var factor = Math.pow(10, d);
    return Math.round(num * factor) / factor;
  }

  function rng(seed) {
    var state = Number(seed) >>> 0 || 2166136261;
    return function next() {
      state = (state + 0x6d2b79f5) >>> 0;
      var t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function donutColorClass(color) {
    var key = String(color || "").trim();
    if (!key) return "text-sec";
    if (DONUT_COLORS[key]) return DONUT_COLORS[key];
    var candidate = /^text-/.test(key) ? key : "text-" + key;
    return /^[a-zA-Z0-9\-]+(\/[0-9]+)?$/.test(candidate)
      ? candidate
      : "text-sec";
  }

  function donut(svg, items) {
    if (!svg) return;
    if (svg.classList && typeof svg.classList.remove === "function") {
      svg.classList.remove("rotate-90", "-rotate-90");
    }
    if (typeof svg.setAttribute === "function") {
      svg.setAttribute("viewBox", "0 0 36 36");
    }
    var list = Array.isArray(items) ? items : [];
    var safeItems = list.map(function (item) {
      var rawVal = Number(item && item.value);
      return {
        value: Number.isFinite(rawVal) && rawVal > 0 ? rawVal : 0,
        color: item && item.color,
        title: item && item.title != null ? String(item.title) : "",
      };
    });

    var total = sum(
      safeItems.map(function (i) {
        return i.value;
      }),
    );

    var acc = 0;
    var html =
      '<g transform="rotate(-90 18 18)">' +
      '<circle cx="18" cy="18" r="15.915" fill="none" stroke="currentColor" class="text-high" stroke-width="4"></circle>';

    if (total > 0) {
      safeItems.forEach(function (i) {
        if (i.value <= 0) return;
        var pct = (i.value / total) * 100;
        var rem = Math.max(0, 100 - pct);
        var cls = donutColorClass(i.color);
        var titleTag = i.title ? "<title>" + esc(i.title) + "</title>" : "";
        html +=
          '<circle cx="18" cy="18" r="15.915" fill="none" stroke="currentColor" class="' +
          esc(cls) +
          '" stroke-width="4" stroke-dasharray="' +
          pct.toFixed(2) +
          " " +
          rem.toFixed(2) +
          '" stroke-dashoffset="' +
          (-acc).toFixed(2) +
          '">' +
          titleTag +
          "</circle>";
        acc += pct;
      });
    }

    html += "</g>";
    svg.innerHTML = html;
  }

  function kpi(icon, label, value, sub, tone) {
    var color =
      tone === "bad"
        ? "text-err"
        : tone === "warn"
          ? "text-acc"
          : tone === "good"
            ? "text-sec"
            : "text-pri";
    return (
      '<div class="bg-card p-4 rounded-xl flex flex-col gap-1">' +
      '<div class="flex items-center gap-1 text-[11px] uppercase tracking-wider text-onv font-semibold">' +
      '<span class="material-symbols-outlined text-sec" style="font-size:18px">' +
      esc(icon) +
      "</span>" +
      esc(label) +
      "</div>" +
      '<div class="text-3xl font-bold ' +
      color +
      '">' +
      esc(value) +
      "</div>" +
      (sub ? '<div class="text-xs text-onv">' + esc(sub) + "</div>" : "") +
      "</div>"
    );
  }

  var fns = [];
  var timer = null;
  function onResize(fn) {
    if (typeof fn !== "function") return function () {};
    fns.push(fn);
    return function () {
      var idx = fns.indexOf(fn);
      if (idx >= 0) fns.splice(idx, 1);
    };
  }
  g.addEventListener("resize", function () {
    clearTimeout(timer);
    timer = setTimeout(function () {
      fns.forEach(function (f) {
        try {
          f();
        } catch (e) {}
      });
    }, 150);
  });

  g.qa = {
    esc: esc,
    notify: notify,
    size: size,
    onResize: onResize,
    kpi: kpi,
    donut: donut,
    clamp: clamp,
    sum: sum,
    mean: mean,
    round: round,
    rng: rng,
  };
})(window);
