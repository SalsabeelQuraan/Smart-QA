/* Smart QA - server/services/docText.js
   Reads a PDF or DOCX in a child process (memory cap + 30 s timeout) so a bad file cannot crash the server. */
const path = require('path');
const { fork } = require('child_process');
const { officeLimit } = require('../limit');

function parseInWorker(file, ext) {
    return officeLimit(
        () =>
            new Promise((resolve, reject) => {
                let settled = false;
                const finishResolve = (val) => {
                    if (settled) return;
                    settled = true;
                    clearTimeout(timer);
                    resolve(val);
                };
                const finishReject = (err) => {
                    if (settled) return;
                    settled = true;
                    clearTimeout(timer);
                    reject(err);
                };

                const child = fork(path.join(__dirname, 'parseWorker.js'), [], {
                    execArgv: ['--max-old-space-size=256'],
                });

                const timer = setTimeout(() => {
                    child.kill('SIGKILL');
                    finishReject(new Error('the file took too long to read.'));
                }, 30000);

                child.once('message', (m) => {
                    if (m && m.ok) finishResolve(m);
                    else finishReject(new Error((m && m.error) || 'the file could not be read.'));
                });
                child.once('error', (e) => {
                    finishReject(e);
                });
                child.once('exit', (code, signal) => {
                    finishReject(new Error(`the file could not be read (${signal || code || 'exit'}).`));
                });

                child.send({ file: file, ext: ext });
            }),
    );
}

module.exports = { parseInWorker };
