(function () {
  "use strict";

  var btn = document.getElementById("confirmBtn");
  var statusEl = document.getElementById("status");
  var params = new URLSearchParams(window.location.search);
  var token = (params.get("token") || "").trim();

  if (!btn) return;
  if (!/^[a-fA-F0-9]{64}$/.test(token)) {
    btn.disabled = true;
    if (statusEl) {
      statusEl.className = "msg err";
      statusEl.textContent = "Invalid verification link.";
    }
    return;
  }

  try {
    if (window.history && typeof window.history.replaceState === "function") {
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  } catch (e) {}

  btn.addEventListener("click", function () {
    btn.disabled = true;
    if (statusEl) {
      statusEl.className = "msg";
      statusEl.textContent = "Verifying...";
    }

    fetch("/api/auth/verify-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ token: token }),
    })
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
        if (res.ok) {
          if (statusEl) {
            statusEl.className = "msg ok";
            statusEl.textContent = "Email verified! Redirecting...";
          }
          setTimeout(function () {
            window.location.href = "/login.html?verified=1";
          }, 800);
        } else {
          if (statusEl) {
            statusEl.className = "msg err";
            statusEl.textContent =
              res.status === 429
                ? "Too many attempts. Please wait a moment and try again."
                : (res.data && res.data.message) ||
                  "Verification link invalid or expired.";
          }
          btn.disabled = false;
        }
      })
      .catch(function () {
        if (statusEl) {
          statusEl.className = "msg err";
          statusEl.textContent = "Network error. Please try again.";
        }
        btn.disabled = false;
      });
  });
})();
