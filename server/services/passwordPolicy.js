/* Smart QA - server/services/passwordPolicy.js
   Single source of truth for password policy on the server (and exposed to clients).
*/
const MAX_BCRYPT_BYTES = 72;

const PASSWORD_POLICY = Object.freeze({
    minLength: 10,
    maxLength: MAX_BCRYPT_BYTES,
    maxBytes: MAX_BCRYPT_BYTES,
    hasLetter: /[A-Za-z]/,
    hasDigit: /\d/,
    bcryptRounds: 10,
});

function strongEnough(pw) {
    if (typeof pw !== 'string') return false;
    return (
        pw.length >= PASSWORD_POLICY.minLength &&
        pw.length <= PASSWORD_POLICY.maxLength &&
        Buffer.byteLength(pw, 'utf8') <= PASSWORD_POLICY.maxBytes &&
        PASSWORD_POLICY.hasLetter.test(pw) &&
        PASSWORD_POLICY.hasDigit.test(pw)
    );
}

function weakPasswordMsg() {
    return `Password must be ${PASSWORD_POLICY.minLength}–${PASSWORD_POLICY.maxLength} characters (up to ${PASSWORD_POLICY.maxBytes} bytes) and include both letters and numbers.`;
}

function clientPasswordPolicy() {
    return Object.freeze({
        minLength: PASSWORD_POLICY.minLength,
        maxLength: PASSWORD_POLICY.maxLength,
        maxBytes: PASSWORD_POLICY.maxBytes,
        requireLetter: true,
        requireDigit: true,
    });
}

module.exports = {
    PASSWORD_POLICY,
    MAX_BCRYPT_BYTES,
    strongEnough,
    weakPasswordMsg,
    clientPasswordPolicy,
};
