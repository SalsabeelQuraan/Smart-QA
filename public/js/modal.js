/* Smart QA - public/js/modal.js : one modal for the whole app.

   modal.open(title, bodyHtml, onSave, options)

     title     text shown at the top (it is escaped for you)
     bodyHtml  HTML of the form or message. Escape any user text with modal.esc(...)
     onSave    function(wrapper) that must return a Promise.
               If the Promise rejects, the error message is shown inside the modal and it stays open.
               If it resolves, the modal closes.
     options   { saveText: 'Save', danger: false, hideCancel: false, keepOpen: false, disableBackdropClose: false }

   Returns the modal element, so you can query inputs inside it:  wrapper.querySelector('[name=title]')
   Also exposed: modal.esc(text), modal.close(wrap), and modal.INPUT (the Tailwind classes used for inputs). */
(function (global) {
  "use strict";

  var INPUT =
    "px-3 py-2 bg-low rounded-lg text-sm focus:outline-none focus:ring-1 focus:ring-sec w-full";

  var modalSeq = 0;

  function tModal(key, fallback) {
    var i18n = global.qaI18n;
    if (i18n && typeof i18n.t === "function") {
      var val = i18n.t(key);
      if (val && val !== key) return val;
    }
    return fallback;
  }

  function esc(v) {
    if (global.qa && typeof global.qa.esc === "function") {
      return global.qa.esc(v);
    }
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

  function closeModal(wrap) {
    if (!wrap) return;
    if (typeof wrap._qaClose === "function") {
      wrap._qaClose();
    } else if (wrap.parentNode) {
      wrap.remove();
    }
  }

  function open(title, bodyHtml, onSave, opts) {
    opts = opts || {};
    var titleId = "qa-modal-title-" + ++modalSeq;
    var closeLabel = tModal("modal.closeAria", "Close");
    var cancelLabel = tModal("modal.cancelBtn", "Cancel");
    var saveLabel = opts.saveText || tModal("modal.saveBtn", "Save");
    var fallbackError = tModal("modal.defaultError", "Something went wrong.");
    var safeBody = bodyHtml == null ? "" : String(bodyHtml);

    var wrap = document.createElement("div");
    wrap.className =
      "fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4";
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-modal", "true");
    wrap.setAttribute("aria-labelledby", titleId);
    wrap.innerHTML =
      '<div class="bg-card rounded-xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 flex flex-col gap-3 shadow-xl">' +
      '<div class="flex justify-between items-center">' +
      '<h3 id="' +
      titleId +
      '" class="text-lg font-semibold text-pri">' +
      esc(title) +
      "</h3>" +
      '<button type="button" data-x class="p-1 rounded-lg hover:bg-high" aria-label="' +
      esc(closeLabel) +
      '"><span class="material-symbols-outlined">close</span></button>' +
      "</div>" +
      '<div class="flex flex-col gap-3">' +
      safeBody +
      "</div>" +
      '<div data-err class="hidden text-sm text-err" role="alert"></div>' +
      '<div class="flex justify-end gap-2 pt-2">' +
      (opts.hideCancel
        ? ""
        : '<button type="button" data-x class="px-4 py-2 rounded-lg bg-high text-pri text-sm font-semibold hover:opacity-80">' +
          esc(cancelLabel) +
          "</button>") +
      '<button type="button" data-ok class="px-4 py-2 rounded-lg ' +
      (opts.danger ? "bg-err text-onpri" : "bg-pri text-onpri") +
      ' text-sm font-semibold hover:opacity-90 disabled:opacity-60">' +
      esc(saveLabel) +
      "</button>" +
      "</div></div>";
    document.body.appendChild(wrap);

    var previous = document.activeElement;
    var closed = false;
    var saving = false;

    function close() {
      if (closed) return;
      closed = true;
      wrap._qaClose = null;
      wrap.remove();
      document.removeEventListener("keydown", onKey);
      if (
        previous &&
        previous !== document.body &&
        previous.isConnected &&
        typeof previous.focus === "function"
      ) {
        previous.focus();
      }
    }

    wrap._qaClose = close;

    function onKey(e) {
      if (e.key === "Escape") {
        if (saving) return;
        return close();
      }
      if (e.key !== "Tab") return;

      var items = Array.prototype.filter.call(
        wrap.querySelectorAll("button, input, select, textarea, a[href]"),
        function (el) {
          return !el.disabled && el.offsetParent !== null;
        },
      );
      if (!items.length) return;
      var first = items[0];
      var last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKey);

    wrap.addEventListener("click", function (e) {
      if (e.target.closest("[data-x]")) {
        if (saving) return;
        return close();
      }
      if (e.target === wrap && !opts.disableBackdropClose) {
        if (saving) return;
        return close();
      }

      var ok = e.target.closest("[data-ok]");
      if (!ok || saving) return;

      var err = wrap.querySelector("[data-err]");
      if (err) err.classList.add("hidden");
      saving = true;
      ok.disabled = true;

      Promise.resolve()
        .then(function () {
          return typeof onSave === "function" ? onSave(wrap) : undefined;
        })
        .then(function () {
          saving = false;
          if (closed || !wrap.isConnected) return;
          if (opts.keepOpen) {
            ok.disabled = false;
            return;
          }
          close();
        })
        .catch(function (ex) {
          saving = false;
          if (closed || !wrap.isConnected) return;
          ok.disabled = false;
          if (err) {
            err.textContent = (ex && ex.message) || fallbackError;
            err.classList.remove("hidden");
          }
        });
    });

    var firstField = wrap.querySelector("input, select, textarea");
    if (firstField) firstField.focus();

    return wrap;
  }

  global.modal = { open: open, close: closeModal, esc: esc, INPUT: INPUT };
})(window);
