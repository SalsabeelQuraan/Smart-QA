// Smart QA - server/services/parseWorker.js
// Runs in a separate process: a bad file can only crash this worker, never the server
const fs = require('fs');
const pdfParse = require('pdf-parse/lib/pdf-parse.js');
const mammoth = require('mammoth');

let handled = false;

function replyAndExit(payload, exitCode) {
    if (typeof process.send !== 'function') {
        process.exit(exitCode);
        return;
    }
    try {
        process.send(payload, () => process.exit(exitCode));
        setTimeout(() => process.exit(exitCode), 500).unref();
    } catch (_) {
        process.exit(exitCode);
    }
}

process.on('message', async function (job) {
    if (handled) return;
    handled = true;

    try {
        if (!job || !job.file || !job.ext) {
            throw new Error('Invalid parse job payload.');
        }

        let text = '';
        let pages = 0;
        let units = [];

        if (job.ext === '.pdf') {
            const pagesText = [];
            const buf = fs.readFileSync(job.file);
            const d = await pdfParse(buf, {
                pagerender: (page) =>
                    page.getTextContent().then((tc) => {
                        const t = tc.items.map((i) => i.str).join(' ');
                        pagesText.push(t);
                        return t;
                    }),
            });
            text = d.text || '';
            pages = d.numpages || 0;
            units = pagesText;
        } else if (job.ext === '.docx') {
            const res = await mammoth.extractRawText({ path: job.file });
            text = (res && res.value) || '';
        }

        replyAndExit({ ok: true, text: text, pages: pages, units: units }, 0);
    } catch (e) {
        replyAndExit({ ok: false, error: (e && e.message) || 'Failed to parse file.' }, 1);
    }
});
