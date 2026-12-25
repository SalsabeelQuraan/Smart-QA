// Smart QA - server/limit.js
const config = require('./config');

function createLimit(max) {
    const limit = Math.max(1, Number(max) || 1);
    let active = 0;
    const queue = [];

    const next = () => {
        if (active >= limit || queue.length === 0) return;
        active++;
        const { task, resolve, reject } = queue.shift();
        Promise.resolve()
            .then(task)
            .then(resolve, reject)
            .finally(() => {
                active--;
                next();
            });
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
