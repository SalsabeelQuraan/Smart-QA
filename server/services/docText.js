/* Smart QA - server/services/docText.js
   Reads a PDF or DOCX in a child process (memory cap + 30 s timeout) so a bad file cannot crash the server. */
const path = require('path');
const { fork } = require('child_process');
const { officeLimit } = require('../limit');

const WORKER_TIMEOUT_MS = 30000;

function parseInWorker(file, ext) {
    return officeLimit(
        () =>
            new Promise((resolve, reject) => {
                let settled = false;
                const child = fork(path.join(__dirname, 'parseWorker.js'), [], {
                    execArgv: ['--max-old-space-size=256'],
                });

                const cleanup = () => {
                    clearTimeout(timer);
                    child.removeAllListeners();
                    if (!child.killed) {
                        try {
                            child.kill('SIGKILL');
                        } catch (_) {}
                    }
                };

                const finishResolve = (val) => {
                    if (settled) return;
                    settled = true;
                    cleanup();
                    resolve(val);
                };

                const finishReject = (err) => {
                    if (settled) return;
                    settled = true;
                    cleanup();
                    reject(err);
                };

                const timer = setTimeout(() => {
                    finishReject(new Error('the file took too long to read.'));
                }, WORKER_TIMEOUT_MS);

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

                if (!child.connected) {
                    finishReject(new Error('worker disconnected before receiving file.'));
                    return;
                }

                try {
                    child.send({ file, ext });
                } catch (err) {
                    finishReject(err);
                }
            }),
    );
}

module.exports = { parseInWorker };
