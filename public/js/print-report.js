// Smart-qa public/js/print-report.js
(function () {
  "use strict";

  window.addEventListener("load", function () {
    window.print();
  });

  window.addEventListener("afterprint", function () {
    if (window.opener && !window.opener.closed) {
      window.close();
    }
  });
})();
