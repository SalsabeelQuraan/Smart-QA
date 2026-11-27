/* Smart QA - server/services/docText.js
   Reads a PDF or DOCX in a child process (memory cap + 30 s timeout) so a bad file cannot crash the server. */
const path = require('path');
const { fork } = require('child_process');

// Reads a PDF or DOCX in a child process with a memory cap and a time limit
function parseInWorker(file, ext) {
    return new Promise((resolve, reject) => {
        const child = fork(path.join(__dirname, 'parseWorker.js'), [], { execArgv: ['--max-old-space-size=256'] });
        const timer = setTimeout(() => {
            child.kill('SIGKILL');
            reject(new Error('the file took too long to read.'));
        }, 30000);
        child.once('message', (m) => {
            clearTimeout(timer);
            if (m.ok) resolve(m);
            else reject(new Error(m.error));
        });
        child.once('error', (e) => {
            clearTimeout(timer);
            reject(e);
        });
        child.once('exit', () => {
            clearTimeout(timer);
            reject(new Error('the file could not be read.'));
        }); // ignored if it already answered
        child.send({ file: file, ext: ext });
    });
}

module.exports = { parseInWorker };
