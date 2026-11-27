// Smart QA - server/services/parseWorker.js
// Runs in a separate process: a bad file can only crash this worker, never the server
process.on('message', async function (job) {
    try {
        let text = '';
        let pages = 0;
        let units = [];
        if (job.ext === '.pdf') {
            const pagesText = [];
            const d = await require('pdf-parse/lib/pdf-parse.js')(require('fs').readFileSync(job.file), {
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
            text = (await require('mammoth').extractRawText({ path: job.file })).value || '';
        }
        process.send({ ok: true, text: text, pages: pages, units: units }, function () {
            process.exit(0);
        });
    } catch (e) {
        process.send({ ok: false, error: e.message }, function () {
            process.exit(1);
        });
    }
});
