/* Smart QA - public/js/password-policy.js
   Shared password policy and strength check for browser pages.
*/
(function (global) {
  "use strict";

  var UNICODE_LETTER_RE = (function () {
    try {
      return new RegExp("\\p{L}", "u");
    } catch (e) {
      return /[A-Za-z]/;
    }
  })();

  var PASSWORD_POLICY = Object.freeze({
    minLength: 10,
    maxBytes: 72,
    hasLetter: UNICODE_LETTER_RE,
    hasDigit: /\d/,
  });

  var utf8Encoder =
    typeof TextEncoder !== "undefined" ? new TextEncoder() : null;

  function charLength(str) {
    if (typeof Array.from === "function") {
      return Array.from(str).length;
    }
    return str.length;
  }

  function utf8Bytes(str) {
    var val = typeof str === "string" ? str : "";
    if (utf8Encoder) {
      try {
        return utf8Encoder.encode(val).length;
      } catch (e) {}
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
    var length = charLength(val);
    var byteLength = utf8Bytes(val);

    var minLengthOk = length >= PASSWORD_POLICY.minLength;
    var maxBytesOk = byteLength <= PASSWORD_POLICY.maxBytes;
    var hasLetterOk = PASSWORD_POLICY.hasLetter.test(val);
    var hasDigitOk = PASSWORD_POLICY.hasDigit.test(val);

    var failedKeys = [];
    if (!minLengthOk) failedKeys.push("minLength");
    if (!maxBytesOk) failedKeys.push("maxBytes");
    if (!hasLetterOk) failedKeys.push("hasLetter");
    if (!hasDigitOk) failedKeys.push("hasDigit");

    var score = 4 - failedKeys.length;

    return Object.freeze({
      length: length,
      byteLength: byteLength,
      minLength: minLengthOk,
      withinMaxBytes: maxBytesOk,
      hasLetter: hasLetterOk,
      hasDigit: hasDigitOk,
      failedKeys: Object.freeze(failedKeys),
      score: score,
      valid: failedKeys.length === 0,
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
