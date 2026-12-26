/* Smart QA - public/js/i18n-ar.js
   Unified i18n engine supporting:
   1) Key-based lookup via window.qaI18n.t(key, params) from /i18n/{en,ar}.json
   2) DOM dictionary/pattern translation + AI fallback (/api/i18n/*) + RTL handling. */
(function (global) {
  "use strict";

  var LANG_KEY = "qa-lang";
  var AI_KEY = "qa-ai-i18n";
  var AI_CACHE_MAX = 800;

  var LOCALE_CANDIDATES = {
    ar: ["/i18n/ar.json"],
    en: ["/i18n/en.json"],
  };

  var locales = {
    ar: { raw: {}, dict: {}, nouns: {}, patterns: {} },
    en: { raw: {}, dict: {}, nouns: {}, patterns: {} },
  };

  var compiledPatterns = [];
  var localesLoadedPromise = null;
  var lang = "en";

  var ATTRS = ["placeholder", "title", "aria-label"];
  var SKIP = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEXTAREA: 1 };
  var textOrig = new WeakMap();
  var attrOrig = new WeakMap();
  var missing = {};
  var debug = /[?&]i18ndebug=1/.test(global.location.search);

  var aiCache = {};
  var aiPending = {};
  var aiAsked = {};
  var aiTimer = null;
  var aiFlushing = false;

  function readLangStore() {
    if (global.qaStore && typeof global.qaStore.read === "function") {
      return global.qaStore.read(LANG_KEY) === "ar" ? "ar" : "en";
    }
    try {
      return localStorage.getItem(LANG_KEY) === "ar" ? "ar" : "en";
    } catch (e) {
      return "en";
    }
  }

  function loadAiCache() {
    if (global.qaStore && typeof global.qaStore.read === "function") {
      try {
        var stored = global.qaStore.read(AI_KEY);
        if (stored) {
          aiCache = JSON.parse(stored) || {};
          return;
        }
      } catch (e) {}
    }
    try {
      aiCache = JSON.parse(localStorage.getItem(AI_KEY) || "{}") || {};
    } catch (e) {
      aiCache = {};
    }
  }

  function trimAiCache(targetMax) {
    var max = targetMax == null ? AI_CACHE_MAX : targetMax;
    var keys = Object.keys(aiCache);
    if (keys.length <= max) return;
    var drop = keys.length - max;
    for (var i = 0; i < drop; i++) {
      delete aiCache[keys[i]];
    }
  }

  function aiSave() {
    trimAiCache(AI_CACHE_MAX);
    var serialized = "";
    try {
      serialized = JSON.stringify(aiCache);
    } catch (e) {
      return;
    }
    if (global.qaStore && typeof global.qaStore.write === "function") {
      global.qaStore.write(AI_KEY, serialized);
      return;
    }
    try {
      localStorage.setItem(AI_KEY, serialized);
    } catch (e) {
      trimAiCache(Math.floor(AI_CACHE_MAX / 2));
      try {
        localStorage.setItem(AI_KEY, JSON.stringify(aiCache));
      } catch (e2) {}
    }
  }

  loadAiCache();

  function resolveNested(obj, path) {
    if (!obj || !path) return undefined;
    if (Object.prototype.hasOwnProperty.call(obj, path)) return obj[path];
    var parts = String(path).split(".");
    var cur = obj;
    for (var i = 0; i < parts.length; i++) {
      var seg = parts[i];
      if (
        seg === "__proto__" ||
        seg === "constructor" ||
        seg === "prototype" ||
        cur == null ||
        typeof cur !== "object" ||
        !Object.prototype.hasOwnProperty.call(cur, seg)
      ) {
        return undefined;
      }
      cur = cur[seg];
    }
    return cur;
  }

  function interpolate(tpl, params) {
    var str = String(tpl);
    if (!params) return str;
    return str.replace(/\{([^}]+)\}/g, function (match, token) {
      var key = token.trim();
      if (
        !Array.isArray(params) &&
        typeof params === "object" &&
        Object.prototype.hasOwnProperty.call(params, key) &&
        params[key] != null
      ) {
        return String(params[key]);
      }
      var idx = Number(key);
      if (
        Number.isInteger(idx) &&
        idx >= 0 &&
        Array.isArray(params) &&
        params[idx] != null
      ) {
        return String(params[idx]);
      }
      return match;
    });
  }

  function t(key, params) {
    if (!key) return "";
    var active = locales[lang] || locales.en;
    var fallback = locales.en || {};
    var val = resolveNested(active.raw, key);
    if (val === undefined) val = resolveNested(fallback.raw, key);
    if (val === undefined || typeof val !== "string") return key;
    return interpolate(val, params);
  }

  function escapeRegex(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function templateToRegex(tpl) {
    var escaped = escapeRegex(tpl).replace(/\\\{(\d+)\\\}/g, "(.+?)");
    return new RegExp("^" + escaped + "$");
  }

  function formatPattern(tpl, args) {
    return String(tpl).replace(/\{(\d+)\}/g, function (_, idx) {
      var val = args[Number(idx)];
      return val != null ? String(val) : "";
    });
  }

  function buildPatternMatchers(enPatterns, arPatterns) {
    var list = [];
    if (!enPatterns || !arPatterns) return list;

    Object.keys(enPatterns).forEach(function (key) {
      var enTpl = enPatterns[key];
      var arTpl = arPatterns[key];
      if (!enTpl || !arTpl) return;

      if (
        key === "priorityLevel" ||
        key === "riskLevel" ||
        key === "effortLevel"
      ) {
        var levels = { High: "عالٍ", Medium: "متوسط", Low: "منخفض" };
        list.push([
          /^(High|Medium|Low) (?:priority|risk|effort)$/,
          function (m) {
            return formatPattern(arTpl, [levels[m[1]] || m[1]]);
          },
        ]);
        return;
      }

      if (key === "countNoun") {
        list.push([
          /^(\d+) (.+)$/,
          function (m) {
            var nouns = locales.ar.nouns || {};
            var noun = nouns[m[2].toLowerCase()] || nouns[m[2]];
            return noun ? m[1] + " " + noun : null;
          },
        ]);
        return;
      }

      if (key === "showingOf") {
        list.push([
          /^Showing (\d+) of (\d+) (.+)$/,
          function (m) {
            var nouns = locales.ar.nouns || {};
            var noun = nouns[m[3].toLowerCase()] || nouns[m[3]] || m[3];
            return formatPattern(arTpl, [m[1], m[2], noun]);
          },
        ]);
        return;
      }

      var rx = templateToRegex(enTpl);
      list.push([
        rx,
        function (m) {
          return formatPattern(arTpl, m.slice(1));
        },
      ]);
    });

    return list;
  }

  function fetchFirstAvailable(urls) {
    var idx = 0;
    function next() {
      if (idx >= urls.length) return Promise.resolve({});
      var url = urls[idx++];
      return fetch(url, { cache: "no-store" })
        .then(function (res) {
          if (!res.ok) return next();
          return res.json().catch(function () {
            return {};
          });
        })
        .catch(function () {
          return next();
        });
    }
    return next();
  }

  function loadLocales() {
    if (localesLoadedPromise) return localesLoadedPromise;

    localesLoadedPromise = Promise.all(
      ["en", "ar"].map(function (code) {
        return fetchFirstAvailable(LOCALE_CANDIDATES[code]).then(
          function (data) {
            var safe = data && typeof data === "object" ? data : {};
            locales[code] = {
              raw: safe,
              dict: safe.dict || {},
              nouns: safe.nouns || {},
              patterns: safe.patterns || {},
            };
          },
        );
      }),
    )
      .then(function () {
        compiledPatterns = buildPatternMatchers(
          locales.en.patterns,
          locales.ar.patterns,
        );
        return locales;
      })
      .catch(function () {
        return locales;
      });

    return localesLoadedPromise;
  }

  function applyDirection(nextLang) {
    var isAr = nextLang === "ar";
    var dir = isAr ? "rtl" : "ltr";
    document.documentElement.setAttribute("dir", dir);
    document.documentElement.setAttribute("lang", isAr ? "ar" : "en");
    if (document.body) {
      document.body.setAttribute("dir", dir);
    }
  }

  function toTemplate(text) {
    var nums = [];
    var tpl = text.replace(/\d+(?:\.\d+)?/g, function (m) {
      nums.push(m);
      return "{" + (nums.length - 1) + "}";
    });
    return { tpl: tpl, nums: nums };
  }

  function fillTemplate(tpl, nums) {
    return tpl.replace(/\{(\d+)\}/g, function (_, i) {
      return nums[i] != null ? nums[i] : "";
    });
  }

  function aiLookup(key) {
    var tmpl = toTemplate(key);
    var hit = aiCache[tmpl.tpl];
    return hit ? fillTemplate(hit, tmpl.nums) : null;
  }

  function aiQueue(key) {
    var tpl = toTemplate(key).tpl;
    if (aiCache[tpl] || aiAsked[tpl]) return;
    aiAsked[tpl] = 1;
    aiPending[tpl] = 1;
    clearTimeout(aiTimer);
    aiTimer = setTimeout(aiFlush, 800);
  }

  function aiFlush() {
    if (aiFlushing) return;
    var list = Object.keys(aiPending).slice(0, 40);
    if (!list.length || !global.api) return;
    aiFlushing = true;
    list.forEach(function (k) {
      delete aiPending[k];
    });

    global.api
      .post("/api/i18n/translate", { strings: list }, { auth: false })
      .then(function (res) {
        if (res && res.translations && typeof res.translations === "object") {
          Object.assign(aiCache, res.translations);
          aiSave();
          if (lang === "ar") applyDomTranslation("ar");
        }
      })
      .catch(function () {})
      .then(function () {
        aiFlushing = false;
        if (Object.keys(aiPending).length) {
          aiTimer = setTimeout(aiFlush, 200);
        }
      });
  }

  function aiLoadDictionary() {
    if (!global.api) return Promise.resolve();
    return global.api
      .get("/api/i18n/dictionary", null, { auth: false })
      .then(function (res) {
        if (res && res.translations && typeof res.translations === "object") {
          Object.assign(aiCache, res.translations);
          aiSave();
        }
      })
      .catch(function () {});
  }

  function tr(text) {
    var key = String(text || "").trim();
    if (!key) return null;
    var dict = locales.ar.dict || {};
    if (Object.prototype.hasOwnProperty.call(dict, key)) return dict[key];

    if (key.indexOf(" · ") > 0) {
      var changed = false;
      var out = key.split(" · ").map(function (p) {
        var r = tr(p);
        if (r !== null) {
          changed = true;
          return r;
        }
        return p;
      });
      return changed ? out.join(" · ") : null;
    }

    for (var i = 0; i < compiledPatterns.length; i++) {
      var m = key.match(compiledPatterns[i][0]);
      if (m) {
        var r2 = compiledPatterns[i][1](m);
        if (r2 !== null) return r2;
      }
    }

    if (lang === "ar" && /[A-Za-z]{3,}/.test(key) && key.length <= 200) {
      var ai = aiLookup(key);
      if (ai !== null) return ai;
      aiQueue(key);
    }
    if (debug && /[A-Za-z]{3,}/.test(key)) missing[key] = 1;
    return null;
  }

  function textNode(node, toArabic) {
    if (!toArabic) {
      if (textOrig.has(node)) {
        node.nodeValue = textOrig.get(node);
        textOrig.delete(node);
      }
      return;
    }
    var res = tr(node.nodeValue);
    if (res === null) return;
    var v = node.nodeValue;
    if (!textOrig.has(node)) textOrig.set(node, v);
    var leadMatch = v.match(/^\s*/);
    var trailMatch = v.match(/\s*$/);
    node.nodeValue =
      (leadMatch ? leadMatch[0] : "") + res + (trailMatch ? trailMatch[0] : "");
  }

  function attrs(el, toArabic) {
    ATTRS.forEach(function (a) {
      if (!el.hasAttribute(a)) return;
      var saved = attrOrig.get(el) || {};
      if (!toArabic) {
        if (saved[a] != null) {
          el.setAttribute(a, saved[a]);
          delete saved[a];
        }
        return;
      }
      var res = tr(el.getAttribute(a));
      if (res === null) return;
      if (saved[a] == null) saved[a] = el.getAttribute(a);
      attrOrig.set(el, saved);
      el.setAttribute(a, res);
    });
  }

  function isExcludedElement(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.hasAttribute("data-user")) return true;
    if (SKIP[el.tagName]) return true;
    if (el.classList && el.classList.contains("material-symbols-outlined")) {
      return true;
    }
    if (typeof el.closest === "function") {
      if (
        el.closest(
          "[data-user], .material-symbols-outlined, script, style, noscript, textarea",
        )
      ) {
        return true;
      }
    }
    return false;
  }

  function walk(node, toArabic) {
    if (!node) return;
    if (node.nodeType === 3) {
      if (isExcludedElement(node.parentElement)) return;
      return textNode(node, toArabic);
    }
    if (node.nodeType !== 1) return;
    if (isExcludedElement(node)) return;
    attrs(node, toArabic);
    for (var c = node.firstChild; c; c = c.nextSibling) walk(c, toArabic);
  }

  var observer = new MutationObserver(function (list) {
    if (lang !== "ar" || aiFlushing) return;
    observer.disconnect();
    list.forEach(function (m) {
      if (m.type === "childList") {
        Array.prototype.forEach.call(m.addedNodes, function (n) {
          walk(n, true);
        });
      } else if (m.type === "characterData") {
        if (!isExcludedElement(m.target.parentElement)) {
          textNode(m.target, true);
        }
      }
    });
    observe();
  });

  function observe() {
    if (!document.body) return;
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  }

  function applyDomTranslation(nextLang) {
    observer.disconnect();
    applyDirection(nextLang);
    if (document.body) {
      walk(document.body, nextLang === "ar");
    }
    if (nextLang === "ar") observe();
  }

  async function setLang(next) {
    lang = next === "ar" ? "ar" : "en";
    await loadLocales();
    applyDomTranslation(lang);
    return lang;
  }

  async function init(initialLang) {
    lang =
      initialLang === "ar" || initialLang === "en"
        ? initialLang
        : readLangStore();
    await loadLocales();
    applyDomTranslation(lang);
    return global.qaI18n;
  }

  document.addEventListener("DOMContentLoaded", function () {
    init(readLangStore())
      .then(function () {
        return aiLoadDictionary();
      })
      .then(function () {
        if (lang === "ar") applyDomTranslation("ar");
      });

    if (debug) {
      setTimeout(function () {
        console.log(
          "Untranslated:",
          JSON.stringify(Object.keys(missing), null, 1),
        );
      }, 3000);
    }
  });

  global.addEventListener("qa:prefs", function (e) {
    setLang(e && e.detail && e.detail.lang ? e.detail.lang : readLangStore());
  });
  global.addEventListener("storage", function (e) {
    if (e.key === LANG_KEY) setLang(readLangStore());
  });
  global.i18nMissing = function () {
    return Object.keys(missing);
  };

  global.qaI18n = {
    init: init,
    setLang: setLang,
    t: t,
    getLang: function () {
      return lang;
    },
  };
})(window);
