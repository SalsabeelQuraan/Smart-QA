// Smart QA - server/services/parseWorker.js
// Runs in a separate process: a bad file can only crash this worker, never the server
const fs = require('fs');
const pdfParse = require('pdf-parse/lib/pdf-parse.js');
const mammoth = require('mammoth');

let handled = false;

function normalizeExt(ext) {
    const clean = String(ext || '')
        .trim()
        .toLowerCase();
    if (!clean) return '';
    return clean.startsWith('.') ? clean : '.' + clean;
}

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
        const ext = normalizeExt(job && job.ext);
        if (!job || !job.file || !ext) {
            throw new Error('Invalid parse job payload.');
        }
        if (!fs.existsSync(job.file)) {
            throw new Error('File not found.');
        }

        let text = '';
        let pages = 0;
        let units = [];

        if (ext === '.pdf') {
            const pagesText = [];
            const buf = fs.readFileSync(job.file);
            const d = await pdfParse(buf, {
                pagerender: (page) =>
                    page.getTextContent().then((tc) => {
                        const items = (tc && tc.items) || [];
                        const t = items
                            .map((i) => (i && typeof i.str === 'string' ? i.str : ''))
                            .filter(Boolean)
                            .join(' ');
                        pagesText.push(t);
                        return t;
                    }),
            });
            text = (d && d.text) || '';
            pages = (d && d.numpages) || pagesText.length || 0;
            units = pagesText;
        } else if (ext === '.docx') {
            const res = await mammoth.extractRawText({ path: job.file });
            text = (res && res.value) || '';
            units = text
                .split(/\r?\n+/)
                .map((s) => s.trim())
                .filter(Boolean);
        } else {
            throw new Error(`Unsupported file extension: ${ext}`);
        }

        replyAndExit({ ok: true, text, pages, units }, 0);
    } catch (e) {
        replyAndExit({ ok: false, error: (e && e.message) || 'Failed to parse file.' }, 1);
    }
});
