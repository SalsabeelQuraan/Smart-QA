-- Smart QA - server/db/seed.sql : demo data. Run AFTER `npm run migrate`. Safe to run again (it replaces the demo data).
--   Professor:  prof@smartqa.test     / Password123
--   Student:    student@smartqa.test  / Password123
-- Dates are relative to today, so the student pages always show a "current" week and upcoming deadlines.
-- DEVELOPMENT ONLY: never run this file on a production database (known passwords).

DO $seed$
DECLARE
    pw        TEXT := '$2a$10$00Q0wHQ9Zxew5XJOS/3PrO0dK7YtNyuNHqw0e6Kh1aEgxpuNppzu.';
    prof      INT;
    stu       INT;
    c1        INT;
    c2        INT;
    c3        INT;
    c4        INT;
    ts        DATE := CURRENT_DATE - 63;
    e301      INT;
    e350      INT;
    e320      INT;
    e240      INT;
    ePrev     INT;
    other     INT;
    r         RECORD;
BEGIN
    -- ---------- clean previous demo data ----------
    DELETE FROM resources WHERE course IN ('CS301', 'CS350', 'CS320', 'MATH240') AND professor_id IS NULL;
    DELETE FROM users WHERE email IN (
        'prof@smartqa.test', 'student@smartqa.test',
        'lina@smartqa.test', 'noor@smartqa.test', 'sara@smartqa.test', 'amr@smartqa.test',
        'omar@smartqa.test', 'rana@smartqa.test', 'khaled@smartqa.test'
    );

    -- ---------- users ----------
    INSERT INTO users (name, email, password_hash, role, department, last_login)
    VALUES ('Dr. Hala Mansour', 'prof@smartqa.test', pw, 'professor', 'Computer Science', NOW() - INTERVAL '1 day')
    RETURNING id INTO prof;

    INSERT INTO users (name, email, password_hash, role, department, university_id, last_login)
    VALUES ('Ahmad Khalil', 'student@smartqa.test', pw, 'student', 'Computer Science', '20231001', NOW() - INTERVAL '2 hours')
    RETURNING id INTO stu;

    -- ======================================================================
    -- PROFESSOR
    -- ======================================================================

    INSERT INTO courses (professor_id, code, name, term, credits, room, schedule, students, quality, workload, clos) VALUES
    (prof, 'CS301', 'Database Systems', 'Fall 2026', 3, 'IT-204',
    '[{"day":0,"start":"09:00","end":"10:30"},{"day":2,"start":"09:00","end":"10:30"}]'::jsonb,
    48, 82,
    '[22,30,38,42,48,55,62,88,52,40,46,70,78,84,58,36]',
    '[{"code":"CLO1","text":"Explain core database concepts","pct":92},
    {"code":"CLO2","text":"Apply normalization techniques","pct":78},
    {"code":"CLO3","text":"Write complex SQL queries","pct":64},
    {"code":"CLO4","text":"Compare relational and NoSQL models","pct":41},
    {"code":"CLO5","text":"Analyze transaction behaviour","pct":70},
    {"code":"CLO6","text":"Design a database for a real scenario","pct":35}]')
    RETURNING id INTO c1;

    INSERT INTO courses (professor_id, code, name, term, credits, room, schedule, students, quality, workload, clos) VALUES
    (prof, 'CS350', 'Software Engineering', 'Fall 2026', 3, 'IT-110',
    '[{"day":1,"start":"11:00","end":"12:30"},{"day":3,"start":"11:00","end":"12:30"}]'::jsonb,
    52, 74,
    '[28,36,44,48,54,61,68,94,58,46,52,76,84,90,64,42]',
    '[{"code":"CLO1","text":"Gather and document requirements","pct":88},
    {"code":"CLO2","text":"Apply design patterns","pct":70},
    {"code":"CLO3","text":"Design and run test plans","pct":55},
    {"code":"CLO4","text":"Work in an agile team","pct":60}]')
    RETURNING id INTO c2;

    INSERT INTO courses (professor_id, code, name, term, credits, room, schedule, students, quality, workload, clos) VALUES
    (prof, 'CS320', 'Computer Networks', 'Fall 2026', 3, 'IT-305',
    '[{"day":0,"start":"13:00","end":"14:30"},{"day":2,"start":"13:00","end":"14:30"}]'::jsonb,
    45, 78,
    '[20,26,31,34,39,44,50,82,42,35,39,60,68,96,48,30]',
    '[{"code":"CLO1","text":"Describe the OSI and TCP/IP models","pct":80},
    {"code":"CLO2","text":"Configure basic routing","pct":52}]')
    RETURNING id INTO c3;

    INSERT INTO courses (professor_id, code, name, term, credits, room, schedule, students, quality, workload, clos) VALUES
    (prof, 'MATH240', 'Discrete Mathematics', 'Fall 2026', 3, 'SC-102',
    '[{"day":1,"start":"09:00","end":"10:00"},{"day":3,"start":"09:00","end":"10:00"},{"day":4,"start":"10:00","end":"11:00"}]'::jsonb,
    50, 80,
    '[15,20,24,28,30,36,40,65,32,29,31,48,52,70,36,24]',
    '[{"code":"CLO1","text":"Use propositional and predicate logic","pct":94},
    {"code":"CLO2","text":"Solve counting problems","pct":85}]')
    RETURNING id INTO c4;

    UPDATE courses
       SET term_start = ts,
           join_code  = upper(substr(md5(random()::text), 1, 6))
     WHERE professor_id = prof;

    INSERT INTO documents (professor_id, course_id, name, type, status, size, summary, issues, uploaded_at) VALUES
    (prof, c1, 'CS301_Syllabus.pdf', 'syllabus', 'analyzed', 480000, '{"score":88,"pages":12,"clos":6}', '[]', NOW() - INTERVAL '40 days'),
    (prof, c1, 'Week5_Normalization.pptx', 'lecture', 'flagged', 3200000, '{"score":61,"pages":54,"clos":2}',
    '[{"severity":"high","text":"Slide density is too high (avg. 120 words per slide)."},{"severity":"medium","text":"No CLO mapping found for slides 30-54."}]', NOW() - INTERVAL '20 days'),
    (prof, c1, 'Quiz2_2026.docx', 'exam', 'analyzed', 210000, '{"score":79,"pages":6,"clos":4}',
    '[{"severity":"medium","text":"CLO4 is assessed by only one question."}]', NOW() - INTERVAL '9 days'),
    (prof, c2, 'Assignment3.pdf', 'assignment', 'pending', 150000, NULL, '[]', NOW() - INTERVAL '3 days'),
    (prof, c2, 'CS350_Syllabus.pdf', 'syllabus', 'analyzed', 520000, '{"score":84,"pages":10,"clos":5}', '[]', NOW() - INTERVAL '35 days');

    INSERT INTO exams (professor_id, course_id, data)
    SELECT prof, c1, jsonb_build_object(
        'title', 'CS301 Quiz 2', 'kind', 'Quiz', 'course', 'CS301',
        'date', to_char(CURRENT_DATE - 25, 'YYYY-MM-DD'), 'students', 48, 'reliability', 0.78,
        'scores', (SELECT jsonb_agg(LEAST(98, 40 + (g * 53) % 55) ORDER BY g) FROM generate_series(1, 48) g),
        'questions', '[
        {"id":"Q1","text":"Define a primary key and list its properties","clo":"CLO1","bloom":"Remember","difficulty":0.88,"discrimination":0.21,"avgTime":38,
        "distractors":[{"label":"A","pct":88,"correct":true},{"label":"B","pct":7,"correct":false},{"label":"C","pct":3,"correct":false},{"label":"D","pct":2,"correct":false}]},
        {"id":"Q2","text":"Identify the highest normal form of the relation","clo":"CLO2","bloom":"Understand","difficulty":0.74,"discrimination":0.42,"avgTime":70,
        "distractors":[{"label":"A","pct":14,"correct":false},{"label":"B","pct":74,"correct":true},{"label":"C","pct":8,"correct":false},{"label":"D","pct":4,"correct":false}]},
        {"id":"Q3","text":"Write a SELECT with GROUP BY and HAVING","clo":"CLO3","bloom":"Apply","difficulty":0.63,"discrimination":0.47,"avgTime":95,
        "distractors":[{"label":"A","pct":20,"correct":false},{"label":"B","pct":10,"correct":false},{"label":"C","pct":63,"correct":true},{"label":"D","pct":7,"correct":false}]},
        {"id":"Q4","text":"Which join returns unmatched rows from the left table?","clo":"CLO3","bloom":"Understand","difficulty":0.91,"discrimination":0.12,"avgTime":40,
        "distractors":[{"label":"A","pct":2,"correct":false},{"label":"B","pct":3,"correct":false},{"label":"C","pct":4,"correct":false},{"label":"D","pct":91,"correct":true}]},
        {"id":"Q5","text":"Decompose the schema into BCNF","clo":"CLO2","bloom":"Apply","difficulty":0.41,"discrimination":0.52,"avgTime":150,
        "distractors":[{"label":"A","pct":41,"correct":true},{"label":"B","pct":30,"correct":false},{"label":"C","pct":19,"correct":false},{"label":"D","pct":10,"correct":false}]},
        {"id":"Q6","text":"Compare B-tree and hash indexes for range queries","clo":"CLO4","bloom":"Analyze","difficulty":0.33,"discrimination":0.36,"avgTime":130,
        "distractors":[{"label":"A","pct":25,"correct":false},{"label":"B","pct":33,"correct":true},{"label":"C","pct":28,"correct":false},{"label":"D","pct":14,"correct":false}]},
        {"id":"Q7","text":"Which of the following is NOT a valid foreign key action?","clo":"CLO1","bloom":"Understand","difficulty":0.47,"discrimination":-0.04,"avgTime":65,
        "distractors":[{"label":"A","pct":47,"correct":true},{"label":"B","pct":44,"correct":false},{"label":"C","pct":6,"correct":false},{"label":"D","pct":3,"correct":false}]},
        {"id":"Q8","text":"Design an ER model for a library system","clo":"CLO6","bloom":"Create","difficulty":0.37,"discrimination":0.39,"avgTime":210}
        ]'::jsonb);

    INSERT INTO lectures (professor_id, course_id, data) VALUES (prof, c1, '{
    "title":"CS301 - Full Lecture Set","course":"CS301","date":"2026-10-20","slides":186,
    "topics":[
        {"name":"Relational model & keys","week":2,"coverage":96,"slides":18},
        {"name":"SQL queries & joins","week":4,"coverage":90,"slides":32},
        {"name":"Normalization","week":6,"coverage":82,"slides":28},
        {"name":"Indexing & query optimization","week":9,"coverage":58,"slides":14},
        {"name":"Transactions & concurrency","week":11,"coverage":64,"slides":22},
        {"name":"NoSQL databases","week":13,"coverage":20,"slides":4},
        {"name":"Database security","week":15,"coverage":0,"slides":0}],
    "sections":[
        {"id":"s1","title":"Introduction to Databases","week":1,"clos":["CLO1"],"slides":16,"density":52,"readability":72},
        {"id":"s2","title":"Relational Model","week":2,"clos":["CLO1","CLO2"],"slides":18,"density":64,"readability":66},
        {"id":"s3","title":"SQL Fundamentals","week":4,"clos":["CLO3"],"slides":32,"density":78,"readability":61},
        {"id":"s4","title":"Normalization","week":6,"clos":["CLO2"],"slides":28,"density":118,"readability":52},
        {"id":"s5","title":"Indexing","week":9,"clos":[],"slides":14,"density":96,"readability":48},
        {"id":"s6","title":"Transactions","week":11,"clos":["CLO5"],"slides":22,"density":132,"readability":41},
        {"id":"s7","title":"NoSQL Overview","week":13,"clos":["CLO4"],"slides":4,"density":70,"readability":68}],
    "weeklyLoad":[28,34,40,46,52,58,66,82,60,48,54,72,80,86,62,40],
    "weeklyTime":[50,50,50,50,50,50,50,50,50,50,50,50,50,50,50,50],
    "mix":[{"type":"Text","count":92},{"type":"Diagrams","count":34},{"type":"Code","count":28},{"type":"Examples","count":20},{"type":"Quizzes","count":8},{"type":"Images","count":4}],
    "bloom":{"Remember":46,"Understand":62,"Apply":44,"Analyze":22,"Evaluate":8,"Create":4},
    "clos":[
        {"code":"CLO1","text":"Explain core database concepts","slides":34,"assessed":true},
        {"code":"CLO2","text":"Apply normalization techniques","slides":46,"assessed":true},
        {"code":"CLO3","text":"Write complex SQL queries","slides":32,"assessed":true},
        {"code":"CLO4","text":"Compare relational and NoSQL models","slides":4,"assessed":false},
        {"code":"CLO5","text":"Analyze transaction behaviour","slides":22,"assessed":true},
        {"code":"CLO6","text":"Design a database for a real scenario","slides":0,"assessed":false}]
    }'::jsonb);

    -- Make the lecture date relative to today (only for the CS301 lecture set, not every lecture of the professor)
    UPDATE lectures
       SET data = jsonb_set(data, '{date}', to_jsonb(to_char(CURRENT_DATE - 14, 'YYYY-MM-DD')))
     WHERE professor_id = prof AND course_id = c1;

    INSERT INTO recommendations (professor_id, title, description, category, priority, impact, effort, course, status, applied_at, effect, target_value) VALUES
    (prof, 'Move Assignment 3 to Week 9', 'Assignment 3 and the midterm fall within 48 hours in Week 8. Shifting it one week removes the congestion.', 'workload', 'high', 92, 'low', 'CS301', 'open', NULL, '{"peakWorkload":-24,"overloadWeeks":-1}', 'seed:move-assignment-3-w9'),
    (prof, 'Add a second question for CLO4', 'CLO4 is assessed by only one Quiz 2 item, which is too few to measure the outcome reliably.', 'clo', 'high', 78, 'medium', 'CS301', 'open', NULL, '{"cloCoverage":8}', 'seed:add-question-clo4'),
    (prof, 'Replace 2 non-functional distractors', 'Options chosen by fewer than 5% of students on Q1 and Q4 give no information. Rewrite them with common misconceptions.', 'assessment', 'medium', 55, 'low', 'CS301', 'open', NULL, '{}', 'seed:replace-distractors-q1-q4'),
    (prof, 'Split the Transactions lecture', 'Transactions slides average 132 words each. Split into two sessions with worked examples.', 'content', 'medium', 61, 'high', 'CS350', 'open', NULL, '{"peakWorkload":-6}', 'seed:split-transactions-lecture'),
    (prof, 'Reach out to at-risk students', 'High workload and falling grades detected. A short check-in email can prevent withdrawals.', 'support', 'high', 84, 'low', 'CS301', 'open', NULL, '{"atRisk":-2}', 'seed:reach-out-at-risk'),
    (prof, 'Add a diagnostic quiz in Week 3', 'A low-stakes quiz surfaces weak students early and spreads assessment load more evenly.', 'assessment', 'low', 38, 'medium', 'CS350', 'open', NULL, '{"atRisk":-1}', 'seed:diagnostic-quiz-w3'),
    (prof, 'Cover NoSQL databases', 'The syllabus lists NoSQL for Week 13 but only 4 slides cover it.', 'content', 'medium', 66, 'high', 'CS301', 'open', NULL, '{"cloCoverage":6}', 'seed:cover-nosql'),
    (prof, 'Rebalance Week 12 quiz', 'The Week 12 quiz overlaps with a project milestone in another course.', 'workload', 'low', 34, 'low', 'CS350', 'applied', NOW() - INTERVAL '3 days', '{"peakWorkload":-4}', 'seed:rebalance-w12-quiz');

    INSERT INTO risk_students (professor_id, course_id, name, student_id, risk, grade, attendance, workload, trend, notified) VALUES
    (prof, c1, 'Omar Nasser',    '20231037', 91, 48, 52, 31.5, -9, FALSE),
    (prof, c1, 'Rana Qasem',     '20231074', 84, 55, 61, 28.0, -6, TRUE),
    (prof, c2, 'Khaled Saleh',   '20231111', 78, 58, 64, 27.5, -5, FALSE),
    (prof, c1, 'Yousef Barakat', '20231148', 72, 61, 66, 26.0, -4, FALSE),
    (prof, c2, 'Tariq Zidan',    '20231185', 66, 64, 70, 24.5, -3, FALSE),
    (prof, c1, 'Dana Odeh',      '20231222', 58, 67, 74, 22.0, -2, FALSE),
    (prof, c2, 'Layth Hamdan',   '20231259', 49, 70, 78, 20.5,  0, FALSE),
    (prof, c1, 'Maya Jaber',     '20231296', 44, 73, 80, 19.0,  1, FALSE),
    (prof, c2, 'Zaid Rimawi',    '20231333', 36, 77, 84, 17.5,  2, FALSE),
    (prof, c1, 'Hiba Ayyad',     '20231370', 28, 81, 88, 15.0,  3, FALSE),
    (prof, c2, 'Fadi Masri',     '20231407', 21, 85, 92, 13.0,  4, FALSE),
    (prof, c1, 'Salma Tawil',    '20231444', 14, 90, 96, 11.0,  5, FALSE);

    -- Give three demo risk students a real account, so "Notify" can email them.
    FOR r IN SELECT * FROM (VALUES
        ('Omar Nasser',  'omar@smartqa.test'),
        ('Rana Qasem',   'rana@smartqa.test'),
        ('Khaled Saleh', 'khaled@smartqa.test')
    ) AS t(name, email) LOOP
        INSERT INTO users (name, email, password_hash, role, department, university_id)
        SELECT r.name, r.email, pw, 'student', 'Computer Science', s.student_id
        FROM risk_students s WHERE s.professor_id = prof AND s.name = r.name
        RETURNING id INTO other;

        UPDATE risk_students SET user_id = other WHERE professor_id = prof AND name = r.name;
    END LOOP;

    INSERT INTO interventions (professor_id, student_id, type, status, created_at)
    SELECT prof, id, 'meeting', 'planned', NOW() + INTERVAL '2 days' FROM risk_students WHERE professor_id = prof AND name = 'Omar Nasser';
    INSERT INTO interventions (professor_id, student_id, type, status, created_at)
    SELECT prof, id, 'email', 'done', NOW() - INTERVAL '4 days' FROM risk_students WHERE professor_id = prof AND name = 'Rana Qasem';

    INSERT INTO reports (professor_id, title, type, course, course_id, term, format, status, sections, created_at) VALUES
    (prof, 'Course Quality — CS301', 'course', 'CS301', c1, 'Fall 2026', 'pdf',  'ready',  '["Executive summary","Workload analysis","Assessment quality"]', NOW() - INTERVAL '2 days'),
    (prof, 'CLO Alignment — CS301',  'clo',    'CS301', c1, 'Fall 2026', 'xlsx', 'ready',  '["CLO mapping matrix","Coverage gaps"]', NOW() - INTERVAL '6 days'),
    (prof, 'Exam Analysis — CS301',  'exam',   'CS301', c1, 'Fall 2026', 'csv',  'ready',  '["Item analysis","Quality flags"]', NOW() - INTERVAL '12 days'),
    (prof, 'Student Risk — CS350',   'risk',   'CS350', c2, 'Fall 2026', 'csv',  'failed', '["At-risk students"]', NOW() - INTERVAL '1 day'),
    (prof, 'ABET Summary — All courses', 'abet', 'All courses', NULL, 'Fall 2026', 'pdf', 'ready', '["Student outcomes mapping","Course summary"]', NOW() - INTERVAL '30 days');

    INSERT INTO report_schedules (professor_id, title, type, course, course_id, format, frequency, next_run, sections, term) VALUES
    (prof, 'Weekly Student Risk — CS301', 'risk', 'CS301', c1, 'csv', 'weekly', NOW() + INTERVAL '3 days', '["At-risk students"]', 'Fall 2026'),
    (prof, 'End-of-term ABET Summary', 'abet', 'All courses', NULL, 'pdf', 'term', NOW() + INTERVAL '60 days', '["Course summary"]', 'Fall 2026');

    -- ======================================================================
    -- STUDENT (student@smartqa.test)
    -- ======================================================================

    INSERT INTO enrollments (student_id, term, term_start, code, name, professor, credits, room, description, status, progress, hours_per_week, workload, schedule, components, clos, class_avg, trend, course_id)
    VALUES (stu, 'Fall 2026', ts, 'CS301', 'Database Systems', 'Dr. Hala Mansour', 3, 'IT-204',
    'Relational model, SQL, normalization, indexing and transactions.', 'active', 68, 7,
    '[3.2,4.1,3.8,4.5,5.0,6.2,6.8,11.5,5.4,4.2,4.9,8.1,9.0,10.2,6.0,3.9]',
    '[{"day":0,"start":"09:00","end":"10:30"},{"day":2,"start":"09:00","end":"10:30"}]'::jsonb,
    '[{"name":"Quizzes","weight":10,"score":86},{"name":"Assignments","weight":20,"score":88},{"name":"Midterm Exam","weight":25,"score":79},{"name":"Project","weight":15,"score":null},{"name":"Final Exam","weight":30,"score":null}]',
    '[{"code":"CLO1","text":"Explain core database concepts","pct":92},{"code":"CLO2","text":"Apply normalization techniques","pct":81},{"code":"CLO3","text":"Write complex SQL queries","pct":76},{"code":"CLO4","text":"Compare relational and NoSQL models","pct":48},{"code":"CLO5","text":"Analyze transaction behaviour","pct":66},{"code":"CLO6","text":"Design a database for a real scenario","pct":40}]',
    76, 4, c1) RETURNING id INTO e301;

    INSERT INTO enrollments (student_id, term, term_start, code, name, professor, credits, room, description, status, progress, hours_per_week, workload, schedule, components, clos, class_avg, trend, course_id)
    VALUES (stu, 'Fall 2026', ts, 'CS350', 'Software Engineering', 'Dr. Samer Odeh', 3, 'IT-110',
    'Requirements, design patterns, testing and agile teamwork.', 'active', 61, 6,
    '[2.8,3.5,3.9,4.2,4.8,5.5,6.1,9.8,5.0,4.0,4.6,7.4,8.2,9.1,5.5,3.4]',
    '[{"day":1,"start":"11:00","end":"12:30"},{"day":3,"start":"11:00","end":"12:30"}]'::jsonb,
    '[{"name":"Quizzes","weight":10,"score":72},{"name":"Assignments","weight":20,"score":80},{"name":"Midterm Exam","weight":25,"score":77},{"name":"Project","weight":15,"score":null},{"name":"Final Exam","weight":30,"score":null}]',
    '[{"code":"CLO1","text":"Gather and document requirements","pct":88},{"code":"CLO2","text":"Apply design patterns","pct":72},{"code":"CLO3","text":"Design and run test plans","pct":58}]',
    74, -2, c2) RETURNING id INTO e350;

    INSERT INTO enrollments (student_id, term, term_start, code, name, professor, credits, room, description, status, progress, hours_per_week, workload, schedule, components, clos, class_avg, trend, course_id)
    VALUES (stu, 'Fall 2026', ts, 'CS320', 'Computer Networks', 'Dr. Rami Khoury', 3, 'IT-305',
    'Layered architectures, TCP/IP, routing and network security basics.', 'active', 55, 5,
    '[2.0,2.6,3.1,3.4,3.9,4.4,5.0,8.2,4.2,3.5,3.9,6.0,6.8,9.6,4.8,3.0]',
    '[{"day":0,"start":"13:00","end":"14:30"},{"day":2,"start":"13:00","end":"14:30"}]'::jsonb,
    '[{"name":"Quizzes","weight":10,"score":67},{"name":"Assignments","weight":20,"score":74},{"name":"Midterm Exam","weight":30,"score":null},{"name":"Final Exam","weight":40,"score":null}]',
    '[{"code":"CLO1","text":"Describe the OSI and TCP/IP models","pct":80},{"code":"CLO2","text":"Configure basic routing","pct":52}]',
    70, -5, c3) RETURNING id INTO e320;

    INSERT INTO enrollments (student_id, term, term_start, code, name, professor, credits, room, description, status, progress, hours_per_week, workload, schedule, components, clos, class_avg, trend, course_id)
    VALUES (stu, 'Fall 2026', ts, 'MATH240', 'Discrete Mathematics', 'Dr. Lina Saleh', 3, 'SC-102',
    'Logic, sets, relations, graphs and counting techniques.', 'active', 72, 4,
    '[1.5,2.0,2.4,2.8,3.0,3.6,4.0,6.5,3.2,2.9,3.1,4.8,5.2,7.0,3.6,2.4]',
    '[{"day":1,"start":"09:00","end":"10:00"},{"day":3,"start":"09:00","end":"10:00"},{"day":4,"start":"10:00","end":"11:00"}]'::jsonb,
    '[{"name":"Quizzes","weight":10,"score":93},{"name":"Problem sets","weight":20,"score":91},{"name":"Midterm Exam","weight":30,"score":88},{"name":"Final Exam","weight":40,"score":null}]',
    '[{"code":"CLO1","text":"Use propositional and predicate logic","pct":94},{"code":"CLO2","text":"Solve counting problems","pct":85}]',
    79, 3, c4) RETURNING id INTO e240;

    INSERT INTO enrollments (student_id, term, term_start, code, name, professor, credits, room, schedule, status, progress, components, clos, class_avg, trend)
    VALUES (stu, 'Spring 2026', DATE '2026-02-08', 'ENG210', 'Technical Writing', 'Dr. Dana Haddad', 2, 'AR-021',
    '[{"day":0,"start":"10:00","end":"11:30"},{"day":2,"start":"10:00","end":"11:30"}]'::jsonb,
    'completed', 100,
    '[{"name":"Reports","weight":50,"score":88},{"name":"Final Exam","weight":50,"score":88}]',
    '[{"code":"CLO1","text":"Write clear technical reports","pct":90}]', 82, 0) RETURNING id INTO ePrev;

    INSERT INTO assessments (student_id, enrollment_id, title, type, due_at, status, weight, duration, room, readiness, topics, score, class_avg) VALUES
    (stu, e301, 'Quiz 1', 'quiz', ts + 20, 'done', 5, 30, 'IT-204', NULL, '[]', 90, 76),
    (stu, e350, 'Quiz 1', 'quiz', ts + 25, 'done', 5, 30, 'IT-110', NULL, '[]', 72, 74),
    (stu, e320, 'Quiz 1', 'quiz', ts + 31, 'done', 5, 30, 'IT-305', NULL, '[]', 64, 70),
    (stu, e301, 'Quiz 2', 'quiz', ts + 38, 'done', 5, 30, 'IT-204', NULL, '[]', 82, 73),
    (stu, e240, 'Quiz 1', 'quiz', ts + 43, 'done', 5, 30, 'SC-102', NULL, '[]', 93, 80),
    (stu, e320, 'Quiz 2', 'quiz', ts + 49, 'done', 5, 30, 'IT-305', NULL, '[]', 70, 68);

    INSERT INTO assessments (student_id, enrollment_id, title, type, due_at, status, weight, duration, room, readiness, topics) VALUES
    (stu, e301, 'Assignment 3: Normalization', 'assignment', NOW() + INTERVAL '2 days', 'upcoming', 5, 0, NULL, NULL, '[]'),
    (stu, e350, 'Quiz 2', 'quiz', NOW() + INTERVAL '3 days', 'upcoming', 5, 30, 'IT-110', NULL,
    '[{"name":"Design patterns","mastery":72},{"name":"Unit testing","mastery":55}]'),
    (stu, e320, 'Midterm Exam', 'exam', NOW() + INTERVAL '8 days', 'upcoming', 25, 90, 'IT-305', NULL,
    '[{"name":"OSI & TCP/IP","mastery":82},{"name":"Routing","mastery":48},{"name":"Subnetting","mastery":60},{"name":"Network security","mastery":40}]'),
    (stu, e301, 'Midterm Exam', 'exam', NOW() + INTERVAL '9 days', 'upcoming', 25, 90, 'IT-204', NULL,
    '[{"name":"Relational model","mastery":94},{"name":"SQL queries","mastery":78},{"name":"Normalization","mastery":81},{"name":"Indexing","mastery":52}]'),
    (stu, e240, 'Problem Set 5', 'assignment', NOW() + INTERVAL '11 days', 'upcoming', 5, 0, NULL, NULL, '[]'),
    (stu, e240, 'Quiz 3', 'quiz', NOW() + INTERVAL '14 days', 'upcoming', 5, 30, 'SC-102', NULL,
    '[{"name":"Counting techniques","mastery":85},{"name":"Graph basics","mastery":70}]');

    INSERT INTO student_announcements (student_id, course, title, text, created_at) VALUES
    (stu, 'CS301', 'Lab moved to Room IT-210', 'Next week''s lab will be held in IT-210.', NOW() - INTERVAL '1 day'),
    (stu, 'CS320', 'Midterm topics posted', 'Chapters 1-5 are included. See the resources page.', NOW() - INTERVAL '3 days');

    INSERT INTO student_badges (student_id, name, description, category, icon, points, current, target, earned_at) VALUES
    (stu, 'First Steps',     'Complete your first study session.',                     'consistency', 'directions_walk',       50,  1,  1,  NOW() - INTERVAL '70 days'),
    (stu, 'Planner Pro',     'Plan 10 study sessions in the planner.',                 'planning',    'event_note',           100, 10, 10,  NOW() - INTERVAL '41 days'),
    (stu, 'Week Warrior',    'Study 7 days in a row.',                                 'consistency', 'local_fire_department', 150,  7,  7,  NOW() - INTERVAL '25 days'),
    (stu, 'Top Scorer',      'Score 90% or higher on an exam.',                        'academic',    'emoji_events',         200,  1,  1,  NOW() - INTERVAL '12 days'),
    (stu, 'Early Bird',      'Complete 5 planner tasks on or before their due date.', 'planning',    'alarm_on',             120,  5,  5,  NOW() - INTERVAL '5 days'),
    (stu, 'Month Master',    'Keep a 30-day study streak.',                            'consistency', 'calendar_month',       300, 18, 30,  NULL),
    (stu, 'Straight A',      'Reach 90% in three courses at once.',                    'academic',    'grade',                250,  2,  3,  NULL),
    (stu, 'Focus Master',    'Complete 50 focus-timer sessions.',                      'planning',    'timer',                180, 34, 50,  NULL),
    (stu, 'Comeback Kid',    'Raise a course grade by 10 points.',                     'academic',    'trending_up',          160,  6, 10,  NULL),
    (stu, 'Study Buddy',     'Share a resource with a classmate.',                     'community',   'group',                 80,  0,  1,  NULL),
    (stu, 'Outcome Hunter',  'Reach 80% on every learning outcome in a course.',       'academic',    'checklist_rtl',        220,  0,  6,  NULL),
    (stu, 'Helping Hand',    'Answer 5 questions from classmates.',                    'community',   'volunteer_activism',   120,  0,  5,  NULL);

    INSERT INTO study_days (student_id, day, level)
    SELECT stu, CURRENT_DATE - g, CASE WHEN (g * 7) % 11 < 2 THEN 0 WHEN (g * 5) % 7 < 3 THEN 1 ELSE 2 END
    FROM generate_series(0, 76) g;

    INSERT INTO focus_sessions (student_id, minutes, finished_at)
    VALUES
    (stu, 25, NOW() - INTERVAL '3 hours'),
    (stu, 25, NOW() - INTERVAL '1 day');

    INSERT INTO community_posts (course_code, course_id, author_id, kind, title, body)
    VALUES
    ('CS301', c1, stu, 'question', 'Difference between 3NF and BCNF?', 'When a relation has a non-key determinant that is not a candidate key, is BCNF always violated?'),
    ('CS301', c1, prof, 'share', 'Normalization practice sheet', 'Uploaded extra functional dependency examples for Week 5.');

    FOR r IN SELECT * FROM (VALUES
        ('Lina Haddad', 'lina@smartqa.test', 'Top Scorer', 1100, '20232001'),
        ('Noor Abdallah', 'noor@smartqa.test', 'Week Warrior', 1000, '20232002'),
        ('Sara Mansour', 'sara@smartqa.test', 'Planner Pro', 760, '20232003'),
        ('Amr Shaheen', 'amr@smartqa.test', 'Early Bird', 620, '20232004')
    ) AS t(name, email, badge, pts, uid_num) LOOP
        INSERT INTO users (name, email, password_hash, role, department, university_id)
        VALUES (r.name, r.email, pw, 'student', 'Computer Science', r.uid_num)
        RETURNING id INTO other;
        INSERT INTO student_badges (student_id, name, description, category, icon, points, current, target, earned_at)
        VALUES (other, r.badge, 'Earned badge.', 'academic', 'military_tech', r.pts, 1, 1, NOW() - INTERVAL '10 days');

        INSERT INTO enrollments (student_id, term, term_start, code, name, professor, credits, room, schedule, status, course_id)
        VALUES (other, 'Fall 2026', ts, 'CS301', 'Database Systems', 'Dr. Hala Mansour', 3, 'IT-204',
        '[{"day":0,"start":"09:00","end":"10:30"},{"day":2,"start":"09:00","end":"10:30"}]'::jsonb,
        'active', c1);
    END LOOP;

    INSERT INTO resources (course, type, title, description, url, week, size, duration, views, added_at) VALUES
    ('CS301',   'slides',   'Week 5: Normalization',        'Functional dependencies, 1NF to BCNF with worked examples.', NULL, 5, '3.2 MB', 0, 120, NOW() - INTERVAL '20 days'),
    ('CS301',   'video',    'SQL Joins Explained',          'Inner, outer and self joins with live queries.',             'https://www.youtube.com/', NULL, NULL, 24, 210, NOW() - INTERVAL '30 days'),
    ('CS301',   'exam',     'Midterm 2025 (with answers)',  'Last year''s midterm and marking scheme.',                   NULL, NULL, '210 KB', 0, 340, NOW() - INTERVAL '9 days'),
    ('CS301',   'document', 'Indexing Cheat Sheet',         'B-tree vs hash indexes at a glance.',                        NULL, NULL, '480 KB', 0, 95, NOW() - INTERVAL '6 days'),
    ('CS350',   'document', 'Design Patterns Catalogue',    'Creational, structural and behavioural patterns.',           NULL, NULL, '1.1 MB', 0, 88, NOW() - INTERVAL '14 days'),
    ('CS350',   'video',    'Unit Testing with JUnit',      'Writing and organizing unit tests.',                         'https://www.youtube.com/', NULL, NULL, 38, 64, NOW() - INTERVAL '11 days'),
    ('CS350',   'link',     'UML Reference',                'Diagram types and notation.',                                'https://www.uml-diagrams.org/', NULL, NULL, 0, 41, NOW() - INTERVAL '22 days'),
    ('CS320',   'slides',   'Chapter 4: Routing',           'Distance-vector and link-state routing.',                    NULL, 8, '4.5 MB', 0, 77, NOW() - INTERVAL '4 days'),
    ('CS320',   'document', 'Subnetting Practice',          '40 subnetting problems with answers.',                       NULL, NULL, '320 KB', 0, 150, NOW() - INTERVAL '8 days'),
    ('CS320',   'link',     'Network Simulator Guide',      'Getting started with Packet Tracer.',                        'https://www.netacad.com/', NULL, NULL, 0, 30, NOW() - INTERVAL '18 days'),
    ('MATH240', 'video',    'Graph Theory Lecture',         'Paths, cycles and connectivity.',                            'https://www.youtube.com/', NULL, NULL, 52, 99, NOW() - INTERVAL '5 days'),
    ('MATH240', 'document', 'Counting Techniques Notes',    'Permutations, combinations and the pigeonhole principle.',   NULL, NULL, '600 KB', 0, 72, NOW() - INTERVAL '16 days');

    UPDATE resources SET course_id = c1 WHERE course = 'CS301' AND course_id IS NULL;
    UPDATE resources SET course_id = c2 WHERE course = 'CS350' AND course_id IS NULL;
    UPDATE resources SET course_id = c3 WHERE course = 'CS320' AND course_id IS NULL;
    UPDATE resources SET course_id = c4 WHERE course = 'MATH240' AND course_id IS NULL;

    INSERT INTO student_resource_state (student_id, resource_id, saved, completed, viewed_at)
    SELECT stu, id, title IN ('Midterm 2025 (with answers)', 'Subnetting Practice'), title IN ('Week 5: Normalization', 'SQL Joins Explained'), NOW() - INTERVAL '1 day'
    FROM resources WHERE title IN ('Week 5: Normalization', 'SQL Joins Explained', 'Midterm 2025 (with answers)', 'Subnetting Practice');

    INSERT INTO planner_tasks (student_id, title, course, date, hours, type, done) VALUES
    (stu, 'Review normalization notes', 'CS301',   CURRENT_DATE,     2,   'study',    FALSE),
    (stu, 'Practice subnetting',        'CS320',   CURRENT_DATE + 1, 1.5, 'study',    FALSE),
    (stu, 'Assignment 3 deadline',      'CS301',   CURRENT_DATE + 2, 3,   'deadline', FALSE),
    (stu, 'Quiz 2 revision',            'CS350',   CURRENT_DATE + 2, 1,   'study',    FALSE),
    (stu, 'CS320 Midterm',              'CS320',   CURRENT_DATE + 8, 1.5, 'exam',     FALSE),
    (stu, 'Read UML chapter',           'CS350',   CURRENT_DATE - 1, 1,   'study',    TRUE);

    UPDATE users SET email_verified_at = NOW() WHERE email LIKE '%@smartqa.test';
    UPDATE risk_students SET last_notified_at = NOW() - INTERVAL '4 days' WHERE professor_id = prof AND name = 'Rana Qasem';

END
$seed$;