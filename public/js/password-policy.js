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
    var val = typeof str === "string" ? str : "";
    if (typeof TextEncoder !== "undefined") {
      return new TextEncoder().encode(val).length;
    }
    var bytes = 0;
    for (var i = 0; i < val.length; i++) {
      var code = val.charCodeAt(i);
      if (code <= 0x7f) bytes += 1;
      else if (code <= 0x7ff) bytes += 2;
      else if (code >= 0xd800 && code <= 0xdbff && i + 1 < val.length) {
        bytes += 4;
        i += 1;
      } else bytes += 3;
    }
    return bytes;
  }

  function evaluate(pw) {
    var val = typeof pw === "string" ? pw : "";
    var minLengthOk = val.length >= PASSWORD_POLICY.minLength;
    var maxBytesOk = utf8Bytes(val) <= PASSWORD_POLICY.maxBytes;
    var hasLetterOk = PASSWORD_POLICY.hasLetter.test(val);
    var hasDigitOk = PASSWORD_POLICY.hasDigit.test(val);
    var score =
      (minLengthOk ? 1 : 0) +
      (maxBytesOk ? 1 : 0) +
      (hasLetterOk ? 1 : 0) +
      (hasDigitOk ? 1 : 0);

    return Object.freeze({
      minLength: minLengthOk,
      withinMaxBytes: maxBytesOk,
      hasLetter: hasLetterOk,
      hasDigit: hasDigitOk,
      score: score,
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
