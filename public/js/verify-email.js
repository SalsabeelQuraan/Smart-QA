(function () {
  "use strict";

  var btn = document.getElementById("confirmBtn");
  var statusEl = document.getElementById("status");
  var params = new URLSearchParams(window.location.search);
  var token = (params.get("token") || "").trim();
  var TIMEOUT_MS = 15000;
  var verified = false;

  function tMsg(key, fallback) {
    var i18n = window.qaI18n;
    if (i18n && typeof i18n.t === "function") {
      var val = i18n.t(key);
      if (val && val !== key) return val;
    }
    return fallback;
  }

  function readStoredLang() {
    if (window.qaStore && typeof window.qaStore.read === "function") {
      return window.qaStore.read("qa-lang") || "";
    }
    try {
      return (
        localStorage.getItem("qa-lang") ||
        sessionStorage.getItem("qa-lang") ||
        ""
      );
    } catch (e) {
      return "";
    }
  }

  function applyStoredDirection() {
    var lang = readStoredLang();
    if (lang === "ar" || lang === "en") {
      document.documentElement.lang = lang;
      document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    }
  }

  function setStatus(cls, text, isError) {
    if (!statusEl) return;
    statusEl.className = cls;
    statusEl.setAttribute("role", isError ? "alert" : "status");
    statusEl.setAttribute("aria-live", isError ? "assertive" : "polite");
    statusEl.textContent = text;
  }

  applyStoredDirection();

  if (!btn) return;
  if (!/^[a-fA-F0-9]{64}$/.test(token)) {
    btn.disabled = true;
    setStatus(
      "msg err",
      tMsg("auth.invalidVerifyLink", "Invalid verification link."),
      true,
    );
    return;
  }

  try {
    if (window.history && typeof window.history.replaceState === "function") {
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  } catch (e) {}

  btn.addEventListener("click", function () {
    if (verified) return;
    btn.disabled = true;
    setStatus("msg", tMsg("auth.verifying", "Verifying..."), false);

    var controller =
      typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = null;
    var init = {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      credentials: "same-origin",
      body: JSON.stringify({ token: token }),
    };

    if (controller) {
      init.signal = controller.signal;
      timer = setTimeout(function () {
        controller.abort();
      }, TIMEOUT_MS);
    }

    fetch("/api/auth/verify-email", init)
      .then(function (r) {
        return r.text().then(function (txt) {
          var data = null;
          if (txt) {
            try {
              data = JSON.parse(txt);
            } catch (e) {
              data = null;
            }
          }
          return { ok: r.ok, status: r.status, data: data };
        });
      })
      .then(function (res) {
        clearTimeout(timer);
        if (res.ok) {
          verified = true;
          setStatus(
            "msg ok",
            tMsg(
              "auth.emailVerifiedRedirect",
              "Email verified! Redirecting...",
            ),
            false,
          );
          setTimeout(function () {
            window.location.href = "/login.html?verified=1";
          }, 800);
        } else {
          var msg =
            res.status === 429
              ? tMsg(
                  "auth.tooManyAttempts",
                  "Too many attempts. Please wait a moment and try again.",
                )
              : (res.data && res.data.message) ||
                tMsg(
                  "auth.verifyExpired",
                  "Verification link invalid or expired.",
                );
          setStatus("msg err", msg, true);
          btn.disabled = false;
        }
      })
      .catch(function (err) {
        clearTimeout(timer);
        var isTimeout = err && err.name === "AbortError";
        setStatus(
          "msg err",
          isTimeout
            ? tMsg("api.timeoutMsg", "Request timed out. Please try again.")
            : tMsg("api.loadErrorMsg", "Network error. Please try again."),
          true,
        );
        btn.disabled = false;
      });
  });
})();
