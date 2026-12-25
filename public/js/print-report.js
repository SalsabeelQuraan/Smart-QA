// Smart-qa public/js/print-report.js
(function () {
  "use strict";

  var printTriggered = false;

  window.addEventListener("load", function () {
    if (printTriggered) return;
    printTriggered = true;
    setTimeout(function () {
      window.print();
    }, 150);
  });

  window.addEventListener("afterprint", function () {
    if (!window.opener || window.opener.closed) return;
    setTimeout(function () {
      if (window.opener && !window.opener.closed) {
        window.close();
      }
    }, 250);
  });
})();
