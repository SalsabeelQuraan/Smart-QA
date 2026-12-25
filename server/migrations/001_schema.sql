-- Smart QA - server/migrations/001_schema.sql : full current schema (safe to run more than once)

BEGIN;

CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('student', 'professor')),
    department TEXT,
    university_id TEXT,
    preferences JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_login TIMESTAMPTZ,
    password_changed_at TIMESTAMPTZ,
    email_verified_at TIMESTAMPTZ,
    last_digest_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS courses (
    id SERIAL PRIMARY KEY,
    professor_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    term TEXT,
    term_start DATE NOT NULL DEFAULT CURRENT_DATE,
    credits INT NOT NULL DEFAULT 3 CHECK (credits > 0),
    room TEXT,
    schedule JSONB NOT NULL DEFAULT '[]'::jsonb,
    students INT NOT NULL DEFAULT 0 CHECK (students >= 0),
    quality INT NOT NULL DEFAULT 0,
    workload JSONB NOT NULL DEFAULT '[]'::jsonb,
    clos JSONB NOT NULL DEFAULT '[]'::jsonb,
    topics JSONB NOT NULL DEFAULT '[]'::jsonb,
    topics_source TEXT,
    level SMALLINT CHECK (level BETWEEN 1 AND 4),
    sessions_per_week SMALLINT NOT NULL DEFAULT 2 CHECK (sessions_per_week BETWEEN 1 AND 7),
    join_code TEXT UNIQUE
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_course_prof_code_term
    ON courses (professor_id, code, (COALESCE(term, '')));

CREATE TABLE IF NOT EXISTS documents (
    id SERIAL PRIMARY KEY,
    professor_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    course_id INT REFERENCES courses(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('syllabus', 'lecture', 'exam', 'assignment')),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'analyzed', 'flagged')),
    size BIGINT NOT NULL DEFAULT 0 CHECK (size >= 0),
    file_path TEXT,
    week INT,
    summary JSONB,
    issues JSONB NOT NULL DEFAULT '[]'::jsonb,
    units JSONB,
    design JSONB,
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS exams (
    id SERIAL PRIMARY KEY,
    professor_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    course_id INT REFERENCES courses(id) ON DELETE CASCADE,
    data JSONB NOT NULL,
    source_csv TEXT,
    analyzed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS lectures (
    id SERIAL PRIMARY KEY,
    professor_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    course_id INT REFERENCES courses(id) ON DELETE CASCADE,
    data JSONB NOT NULL,
    analyzed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS recommendations (
    id SERIAL PRIMARY KEY,
    professor_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT,
    category TEXT NOT NULL CHECK (category IN ('workload', 'assessment', 'content', 'clo', 'support')),
    priority TEXT NOT NULL CHECK (priority IN ('high', 'medium', 'low')),
    impact INT NOT NULL DEFAULT 0,
    effort TEXT NOT NULL DEFAULT 'medium' CHECK (effort IN ('low', 'medium', 'high')),
    course TEXT,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'applied', 'dismissed')),
    applied_at TIMESTAMPTZ,
    effect JSONB NOT NULL DEFAULT '{}'::jsonb,
    action_type TEXT,
    target_id INT,
    target_value TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_rec_key
    ON recommendations (professor_id, target_value)
    WHERE target_value IS NOT NULL;

CREATE TABLE IF NOT EXISTS risk_students (
    id SERIAL PRIMARY KEY,
    professor_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    course_id INT REFERENCES courses(id) ON DELETE SET NULL,
    user_id INT REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    student_id TEXT,
    risk INT NOT NULL DEFAULT 0 CHECK (risk BETWEEN 0 AND 100),
    grade NUMERIC DEFAULT 0,
    attendance NUMERIC,
    workload NUMERIC DEFAULT 0,
    trend INT DEFAULT 0,
    last_notified_at TIMESTAMPTZ,
    last_auto_alert_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_risk_course_user
    ON risk_students (course_id, user_id);

CREATE TABLE IF NOT EXISTS interventions (
    id SERIAL PRIMARY KEY,
    professor_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    student_id INT NOT NULL REFERENCES risk_students(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN ('email', 'meeting', 'tutoring')),
    status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'done')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS reports (
    id SERIAL PRIMARY KEY,
    professor_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('course', 'clo', 'exam', 'risk', 'abet')),
    course TEXT,
    course_id INT REFERENCES courses(id) ON DELETE SET NULL,
    term TEXT,
    format TEXT NOT NULL CHECK (format IN ('pdf', 'xlsx', 'csv')),
    status TEXT NOT NULL DEFAULT 'ready' CHECK (status IN ('ready', 'generating', 'failed')),
    sections JSONB NOT NULL DEFAULT '[]'::jsonb,
    snapshot JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS report_schedules (
    id SERIAL PRIMARY KEY,
    professor_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('course', 'clo', 'exam', 'risk', 'abet')),
    course TEXT,
    course_id INT REFERENCES courses(id) ON DELETE SET NULL,
    format TEXT NOT NULL CHECK (format IN ('pdf', 'xlsx', 'csv')),
    frequency TEXT NOT NULL CHECK (frequency IN ('weekly', 'monthly', 'term')),
    next_run TIMESTAMPTZ NOT NULL,
    sections JSONB NOT NULL DEFAULT '[]'::jsonb,
    term TEXT
);

CREATE TABLE IF NOT EXISTS course_assessments (
    id SERIAL PRIMARY KEY,
    course_id INT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    professor_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('assignment', 'quiz', 'exam')),
    due_at TIMESTAMPTZ NOT NULL,
    original_due_at TIMESTAMPTZ,
    room TEXT,
    weight NUMERIC NOT NULL DEFAULT 0,
    duration INT NOT NULL DEFAULT 0 CHECK (duration >= 0),
    clos JSONB NOT NULL DEFAULT '[]'::jsonb,
    est_hours NUMERIC CHECK (est_hours IS NULL OR est_hours >= 0),
    difficulty SMALLINT CHECK (difficulty BETWEEN 1 AND 5)
);

CREATE TABLE IF NOT EXISTS enrollments (
    id SERIAL PRIMARY KEY,
    student_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    course_id INT REFERENCES courses(id) ON DELETE SET NULL,
    term TEXT NOT NULL,
    term_start DATE,
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    professor TEXT,
    credits INT NOT NULL DEFAULT 3 CHECK (credits > 0),
    room TEXT,
    description TEXT,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed')),
    progress INT CHECK (progress BETWEEN 0 AND 100),
    hours_per_week NUMERIC NOT NULL DEFAULT 0 CHECK (hours_per_week >= 0),
    workload JSONB NOT NULL DEFAULT '[]'::jsonb,
    schedule JSONB NOT NULL DEFAULT '[]'::jsonb,
    components JSONB NOT NULL DEFAULT '[]'::jsonb,
    clos JSONB NOT NULL DEFAULT '[]'::jsonb,
    class_avg NUMERIC,
    trend INT NOT NULL DEFAULT 0,
    UNIQUE (student_id, term, code)
);

CREATE TABLE IF NOT EXISTS assessments (
    id SERIAL PRIMARY KEY,
    student_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    enrollment_id INT NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
    course_assessment_id INT REFERENCES course_assessments(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('assignment', 'quiz', 'exam')),
    due_at TIMESTAMPTZ NOT NULL,
    original_due_at TIMESTAMPTZ,
    status TEXT NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming', 'done')),
    weight NUMERIC DEFAULT 0,
    duration INT DEFAULT 0 CHECK (duration >= 0),
    room TEXT,
    est_hours NUMERIC CHECK (est_hours IS NULL OR est_hours >= 0),
    readiness INT CHECK (readiness IS NULL OR readiness BETWEEN 0 AND 100),
    topics JSONB NOT NULL DEFAULT '[]'::jsonb,
    score NUMERIC,
    class_avg NUMERIC
);

CREATE TABLE IF NOT EXISTS student_announcements (
    id SERIAL PRIMARY KEY,
    student_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    course_id INT REFERENCES courses(id) ON DELETE CASCADE,
    course TEXT,
    title TEXT NOT NULL,
    text TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS student_badges (
    id SERIAL PRIMARY KEY,
    student_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT,
    category TEXT NOT NULL DEFAULT 'academic' CHECK (category IN ('academic', 'planning', 'consistency', 'community')),
    icon TEXT NOT NULL DEFAULT 'military_tech',
    points INT NOT NULL DEFAULT 0,
    current INT NOT NULL DEFAULT 0 CHECK (current >= 0),
    target INT NOT NULL DEFAULT 1 CHECK (target > 0),
    earned_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_badge_student_name
    ON student_badges (student_id, name);

CREATE TABLE IF NOT EXISTS study_days (
    student_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day DATE NOT NULL,
    level SMALLINT NOT NULL DEFAULT 0 CHECK (level BETWEEN 0 AND 2),
    PRIMARY KEY (student_id, day)
);

CREATE TABLE IF NOT EXISTS resources (
    id SERIAL PRIMARY KEY,
    course TEXT NOT NULL,
    course_id INT REFERENCES courses(id) ON DELETE CASCADE,
    professor_id INT REFERENCES users(id) ON DELETE SET NULL,
    type TEXT NOT NULL CHECK (type IN ('slides', 'video', 'document', 'link', 'exam')),
    title TEXT NOT NULL,
    description TEXT,
    url TEXT,
    file_path TEXT,
    week INT,
    size TEXT,
    duration INT DEFAULT 0 CHECK (duration >= 0),
    views INT NOT NULL DEFAULT 0 CHECK (views >= 0),
    added_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS student_resource_state (
    student_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    resource_id INT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
    saved BOOLEAN NOT NULL DEFAULT FALSE,
    completed BOOLEAN NOT NULL DEFAULT FALSE,
    viewed_at TIMESTAMPTZ,
    PRIMARY KEY (student_id, resource_id)
);

CREATE TABLE IF NOT EXISTS planner_tasks (
    id SERIAL PRIMARY KEY,
    student_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    course TEXT,
    date DATE NOT NULL,
    hours NUMERIC NOT NULL DEFAULT 1 CHECK (hours > 0 AND hours <= 24),
    type TEXT NOT NULL DEFAULT 'study' CHECK (type IN ('study', 'deadline', 'exam')),
    done BOOLEAN NOT NULL DEFAULT FALSE,
    done_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS focus_sessions (
    id SERIAL PRIMARY KEY,
    student_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    task_id INT REFERENCES planner_tasks(id) ON DELETE SET NULL,
    minutes INT NOT NULL CHECK (minutes > 0),
    finished_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS attendance_sessions (
    id SERIAL PRIMARY KEY,
    course_id INT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    held_on DATE NOT NULL,
    UNIQUE (course_id, held_on)
);

CREATE TABLE IF NOT EXISTS attendance_records (
    session_id INT NOT NULL REFERENCES attendance_sessions(id) ON DELETE CASCADE,
    student_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    present BOOLEAN NOT NULL DEFAULT TRUE,
    PRIMARY KEY (session_id, student_id)
);

CREATE TABLE IF NOT EXISTS community_posts (
    id SERIAL PRIMARY KEY,
    course_code TEXT NOT NULL,
    course_id INT REFERENCES courses(id) ON DELETE CASCADE,
    author_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('question', 'answer', 'share')),
    parent_id INT REFERENCES community_posts(id) ON DELETE CASCADE,
    title TEXT,
    body TEXT,
    url TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS translations (
    hash TEXT NOT NULL,
    lang TEXT NOT NULL,
    source TEXT NOT NULL,
    target TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'ai' CHECK (status IN ('ai', 'reviewed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (hash, lang)
);

CREATE TABLE IF NOT EXISTS ai_daily_quota (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    quota_date DATE NOT NULL DEFAULT CURRENT_DATE,
    used_count INTEGER NOT NULL DEFAULT 0 CHECK (used_count >= 0),
    PRIMARY KEY (user_id, quota_date)
);

CREATE TABLE IF NOT EXISTS password_resets (
    token_hash TEXT PRIMARY KEY,
    user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS email_verifications (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS professor_invites (
    email TEXT PRIMARY KEY,
    code_hash TEXT NOT NULL,
    attempts INT NOT NULL DEFAULT 0,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS revoked_tokens (
    jti TEXT PRIMARY KEY,
    expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
    id BIGSERIAL PRIMARY KEY,
    user_id INT REFERENCES users(id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    target TEXT,
    ip TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS reminders_sent (
    assessment_id INT PRIMARY KEY REFERENCES assessments(id) ON DELETE CASCADE,
    sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE risk_students ALTER COLUMN attendance DROP DEFAULT;
ALTER TABLE risk_students DROP COLUMN IF EXISTS notified;
ALTER TABLE assessments ADD COLUMN IF NOT EXISTS original_due_at TIMESTAMPTZ;
ALTER TABLE risk_students ADD COLUMN IF NOT EXISTS last_notified_at TIMESTAMPTZ;
ALTER TABLE risk_students ADD COLUMN IF NOT EXISTS last_auto_alert_at TIMESTAMPTZ;
ALTER TABLE planner_tasks ADD COLUMN IF NOT EXISTS done_at TIMESTAMPTZ;
ALTER TABLE course_assessments ADD COLUMN IF NOT EXISTS original_due_at TIMESTAMPTZ;
ALTER TABLE course_assessments ADD COLUMN IF NOT EXISTS room TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_digest_at TIMESTAMPTZ;
ALTER TABLE student_announcements ADD COLUMN IF NOT EXISTS course_id INT REFERENCES courses(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_documents_prof ON documents (professor_id, uploaded_at DESC);
CREATE INDEX IF NOT EXISTS idx_documents_course ON documents (course_id);
CREATE INDEX IF NOT EXISTS idx_exams_prof ON exams (professor_id);
CREATE INDEX IF NOT EXISTS idx_exams_course ON exams (course_id);
CREATE INDEX IF NOT EXISTS idx_lectures_prof ON lectures (professor_id);
CREATE INDEX IF NOT EXISTS idx_lectures_course ON lectures (course_id);
CREATE INDEX IF NOT EXISTS idx_recs_prof ON recommendations (professor_id, status);
CREATE INDEX IF NOT EXISTS idx_risk_prof ON risk_students (professor_id, risk DESC);
CREATE INDEX IF NOT EXISTS idx_risk_course ON risk_students (course_id);
CREATE INDEX IF NOT EXISTS idx_risk_course_high ON risk_students (course_id, risk DESC);
CREATE INDEX IF NOT EXISTS idx_interventions_prof ON interventions (professor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reports_prof ON reports (professor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_schedules_next ON report_schedules (next_run);
CREATE INDEX IF NOT EXISTS idx_course_assess_course ON course_assessments (course_id);
CREATE INDEX IF NOT EXISTS idx_enrollments_student ON enrollments (student_id, term);
CREATE INDEX IF NOT EXISTS idx_enrollments_course ON enrollments (course_id);
CREATE UNIQUE INDEX IF NOT EXISTS ux_enrollments_course_student
    ON enrollments (course_id, student_id)
    WHERE course_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_assessments_student ON assessments (student_id, due_at);
CREATE INDEX IF NOT EXISTS idx_assessments_upcoming_due ON assessments (due_at) WHERE status = 'upcoming';
CREATE INDEX IF NOT EXISTS idx_assessments_enroll ON assessments (enrollment_id);
CREATE INDEX IF NOT EXISTS idx_assessments_ca ON assessments (course_assessment_id);
CREATE INDEX IF NOT EXISTS idx_badges_student ON student_badges (student_id);
CREATE INDEX IF NOT EXISTS idx_resources_course ON resources (course);
CREATE INDEX IF NOT EXISTS idx_resources_course_id ON resources (course_id);
CREATE INDEX IF NOT EXISTS idx_tasks_student ON planner_tasks (student_id, date);
CREATE INDEX IF NOT EXISTS idx_focus_student ON focus_sessions (student_id, finished_at);
CREATE INDEX IF NOT EXISTS idx_announce_student ON student_announcements (student_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_att_records_student ON attendance_records (student_id);
CREATE INDEX IF NOT EXISTS idx_community_course ON community_posts (course_code, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_community_course_id ON community_posts (course_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_community_parent ON community_posts (parent_id);
CREATE INDEX IF NOT EXISTS idx_community_author ON community_posts (author_id, created_at);
CREATE INDEX IF NOT EXISTS idx_translations_status ON translations (lang, status);
CREATE INDEX IF NOT EXISTS idx_resets_user ON password_resets (user_id);
CREATE INDEX IF NOT EXISTS idx_resets_expires ON password_resets (expires_at);
CREATE INDEX IF NOT EXISTS idx_verifications_expires ON email_verifications (expires_at);
CREATE INDEX IF NOT EXISTS idx_professor_invites_expires ON professor_invites (expires_at);
CREATE INDEX IF NOT EXISTS idx_revoked_expires ON revoked_tokens (expires_at);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log (created_at);
CREATE INDEX IF NOT EXISTS idx_announce_course ON student_announcements (course_id);
CREATE INDEX IF NOT EXISTS idx_ai_daily_quota_quota_date ON ai_daily_quota (quota_date);
CREATE INDEX IF NOT EXISTS idx_ai_daily_quota_user_id ON ai_daily_quota (user_id);
CREATE INDEX IF NOT EXISTS idx_users_weekly_digest
    ON users (last_digest_at)
    WHERE role = 'student' AND email IS NOT NULL AND email_verified_at IS NOT NULL;

WITH ranked_uids AS (
    SELECT id,
           ROW_NUMBER() OVER (PARTITION BY university_id ORDER BY id) AS rn
    FROM users
    WHERE role = 'student' AND university_id IS NOT NULL
)
UPDATE users u
SET university_id = NULL
FROM ranked_uids r
WHERE u.id = r.id AND r.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS ux_users_student_uid
    ON users (university_id)
    WHERE role = 'student' AND university_id IS NOT NULL;

COMMIT;