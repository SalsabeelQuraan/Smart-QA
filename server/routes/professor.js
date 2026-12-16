/* Smart QA - server/routes/professor.js
   Professor API entry point, mounted at /api/professor (professor role only).
   It only combines the split routers:

     coursesprof.js    dashboard, recommendations, courses, assessments, grades,
                       attendance, announcements, resources, community
     documentsprof.js  documents, exams, lecture sets
     reportsprof.js    reports, schedules, exports
     riskprof.js       student risk, notifications, interventions
     professorShared.js  shared helpers (not a router)

   Mounted in app.js:
     const auth = require('./routes/auth');
     app.use('/api/professor', auth.requireAuth, auth.requireRole('professor'), require('./routes/professor'));
   Every query is filtered by professor_id = req.user.id, so a professor only sees their own data.
*/
const express = require('express');
const courses = require('./coursesprof');
const documents = require('./documentsprof');
const reports = require('./reportsprof');
const risk = require('./riskprof');

const router = express.Router();

router.use(courses);
router.use(documents);
router.use(reports);
router.use(risk);

module.exports = router;
module.exports.closeBrowser = reports.closeBrowser;
module.exports.buildAndSaveReport = reports.buildAndSaveReport;
module.exports.removeStudentFromCourse = courses.removeStudentFromCourse;
