/* Smart QA - public/js/password-policy.js
   Shared password policy and strength check for browser pages.
*/
(function (global) {
  "use strict";

  var PASSWORD_POLICY = Object.freeze({
    minLength: 10,
    maxBytes: 72,
    hasLetter: /[A-Za-z]/,
    hasDigit: /\d/,
  });

  function utf8Bytes(str) {
    if (typeof TextEncoder !== "undefined") {
      return new TextEncoder().encode(str).length;
    }
    return unescape(encodeURIComponent(str)).length;
  }

  function evaluate(pw) {
    var val = typeof pw === "string" ? pw : "";
    var minLengthOk = val.length >= PASSWORD_POLICY.minLength;
    var maxBytesOk = utf8Bytes(val) <= PASSWORD_POLICY.maxBytes;
    var hasLetterOk = PASSWORD_POLICY.hasLetter.test(val);
    var hasDigitOk = PASSWORD_POLICY.hasDigit.test(val);

    return Object.freeze({
      minLength: minLengthOk,
      withinMaxBytes: maxBytesOk,
      hasLetter: hasLetterOk,
      hasDigit: hasDigitOk,
      valid: minLengthOk && maxBytesOk && hasLetterOk && hasDigitOk,
    });
  }

  function strongEnough(pw) {
    return evaluate(pw).valid;
  }

  global.qaPasswordPolicy = Object.freeze({
    policy: PASSWORD_POLICY,
    evaluate: evaluate,
    strongEnough: strongEnough,
    utf8Bytes: utf8Bytes,
  });
})(window);
