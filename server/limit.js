// Smart QA - server/limit.js
const config = require('./config');

function createLimit(max) {
    const num = Number(max);
    const limit = Math.max(1, Number.isFinite(num) ? Math.floor(num) : 1);

    let active = 0;
    const queue = [];
    let head = 0;

    const next = () => {
        while (active < limit && head < queue.length) {
            const entry = queue[head++];
            queue[head - 1] = undefined;
            active++;

            Promise.resolve()
                .then(entry.task)
                .then(entry.resolve, entry.reject)
                .finally(() => {
                    active--;
                    if (head >= queue.length) {
                        queue.length = 0;
                        head = 0;
                    }
                    next();
                });
        }
    };

    return (task) => {
        if (typeof task !== 'function') {
            return Promise.reject(new TypeError('Expected a task function.'));
        }
        return new Promise((resolve, reject) => {
            queue.push({ task, resolve, reject });
            next();
        });
    };
}

const limitsCfg = config.limits || {};

module.exports = {
    createLimit,
    officeLimit: createLimit(limitsCfg.officeConcurrency ?? 2),
    aiLimit: createLimit(limitsCfg.aiConcurrency ?? 3),
};
