PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS students (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  age         INTEGER NOT NULL CHECK (age BETWEEN 5 AND 20),
  grade       INTEGER NOT NULL CHECK (grade BETWEEN 1 AND 12),
  term        TEXT NOT NULL CHECK (term IN ('first', 'second')),
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS chars (
  id      TEXT PRIMARY KEY,
  char    TEXT NOT NULL,
  pinyin  TEXT NOT NULL,
  grade   INTEGER NOT NULL,
  term    TEXT NOT NULL CHECK (term IN ('first', 'second')),
  unit    INTEGER NOT NULL,
  strokes INTEGER,
  radical TEXT,
  UNIQUE (char, grade, term)
);
CREATE INDEX IF NOT EXISTS idx_chars_grade_term ON chars (grade, term, unit);
CREATE INDEX IF NOT EXISTS idx_chars_pinyin ON chars (pinyin);

CREATE TABLE IF NOT EXISTS words (
  id       TEXT PRIMARY KEY,
  text     TEXT NOT NULL,
  pinyin   TEXT NOT NULL,
  grade    INTEGER NOT NULL,
  term     TEXT NOT NULL CHECK (term IN ('first', 'second')),
  unit     INTEGER NOT NULL,
  meaning  TEXT
);
CREATE INDEX IF NOT EXISTS idx_words_grade_term ON words (grade, term, unit);

CREATE TABLE IF NOT EXISTS word_chars (
  word_id TEXT NOT NULL REFERENCES words(id) ON DELETE CASCADE,
  char_id TEXT NOT NULL REFERENCES chars(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  PRIMARY KEY (word_id, position)
);
CREATE INDEX IF NOT EXISTS idx_word_chars_char ON word_chars (char_id);

CREATE TABLE IF NOT EXISTS sentences (
  id     TEXT PRIMARY KEY,
  text   TEXT NOT NULL,
  pinyin TEXT,
  grade  INTEGER NOT NULL,
  term   TEXT NOT NULL CHECK (term IN ('first', 'second')),
  unit   INTEGER NOT NULL,
  source TEXT
);

CREATE TABLE IF NOT EXISTS attempts (
  id              TEXT PRIMARY KEY,
  student_id      TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  exercise_id     TEXT NOT NULL,
  exercise_type   TEXT NOT NULL,
  char_id         TEXT NOT NULL REFERENCES chars(id) ON DELETE CASCADE,
  correct         INTEGER NOT NULL CHECK (correct IN (0, 1)),
  given_answer    TEXT NOT NULL,
  expected_answer TEXT NOT NULL,
  duration_ms     INTEGER NOT NULL,
  attempted_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_attempts_student ON attempts (student_id, attempted_at);
CREATE INDEX IF NOT EXISTS idx_attempts_char ON attempts (char_id);

CREATE TABLE IF NOT EXISTS homework_reviews (
  id            TEXT PRIMARY KEY,
  student_id    TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  subject       TEXT NOT NULL DEFAULT 'chinese',
  grade         INTEGER NOT NULL,
  term          TEXT NOT NULL CHECK (term IN ('first', 'second')),
  status        TEXT NOT NULL CHECK (status IN ('draft', 'confirmed', 'cancelled')),
  image_sha256  TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  confirmed_at  TEXT
);
CREATE INDEX IF NOT EXISTS idx_homework_reviews_student ON homework_reviews (student_id, created_at);

CREATE TABLE IF NOT EXISTS homework_review_items (
  id              TEXT PRIMARY KEY,
  review_id       TEXT NOT NULL REFERENCES homework_reviews(id) ON DELETE CASCADE,
  sort_index      INTEGER NOT NULL,
  question_type   TEXT NOT NULL,
  prompt          TEXT NOT NULL,
  student_answer  TEXT NOT NULL,
  expected_answer TEXT NOT NULL,
  is_correct      INTEGER NOT NULL CHECK (is_correct IN (0, 1)),
  char_id         TEXT REFERENCES chars(id) ON DELETE SET NULL,
  bbox            TEXT
);
CREATE INDEX IF NOT EXISTS idx_homework_items_review ON homework_review_items (review_id, sort_index);

-- Persisted images (question-bank capture). File bytes live on disk under
-- IMAGE_DIR; this table only holds metadata + the on-disk reference (id).
CREATE TABLE IF NOT EXISTS images (
  id         TEXT PRIMARY KEY,
  sha256     TEXT NOT NULL,
  mime       TEXT NOT NULL,
  byte_size  INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_images_sha256 ON images (sha256);

CREATE TABLE IF NOT EXISTS wrong_records (
  id                TEXT PRIMARY KEY,
  student_id        TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  source            TEXT NOT NULL CHECK (source IN ('practice', 'homework', 'manual')),
  subject           TEXT NOT NULL DEFAULT 'chinese',
  question_type     TEXT NOT NULL,
  title             TEXT NOT NULL,
  prompt            TEXT NOT NULL DEFAULT '',
  given_answer      TEXT NOT NULL DEFAULT '',
  expected_answer   TEXT NOT NULL DEFAULT '',
  char_id           TEXT REFERENCES chars(id) ON DELETE SET NULL,
  homework_item_id  TEXT REFERENCES homework_review_items(id) ON DELETE SET NULL,
  image_id          TEXT REFERENCES images(id) ON DELETE SET NULL,
  attempt_id        TEXT,
  miss_count        INTEGER NOT NULL DEFAULT 1,
  last_missed_at    TEXT NOT NULL DEFAULT (datetime('now')),
  last_reviewed_at  TEXT,
  resolved_at       TEXT,
  next_review_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_wrong_records_student ON wrong_records (student_id, last_missed_at);
CREATE INDEX IF NOT EXISTS idx_wrong_records_review ON wrong_records (student_id, next_review_at)
  WHERE resolved_at IS NULL;

-- Phase B: ability profile. Additive only (no change to tables above) so an
-- existing db picks these up on startup without a reset.
CREATE TABLE IF NOT EXISTS knowledge_points (
  id          TEXT PRIMARY KEY,
  subject     TEXT NOT NULL CHECK (subject IN ('chinese', 'math')),
  grade       INTEGER,
  term        TEXT CHECK (term IN ('first', 'second')),
  name        TEXT NOT NULL,
  parent_id   TEXT REFERENCES knowledge_points(id) ON DELETE SET NULL,
  description TEXT NOT NULL DEFAULT '',
  sort_index  INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_knowledge_points_subject ON knowledge_points (subject, parent_id, sort_index);

-- Append-only evidence log. Rows are never updated or deleted by app code;
-- a parent correction is a new row with diagnosed_by='parent'.
CREATE TABLE IF NOT EXISTS assessment_records (
  id                 TEXT PRIMARY KEY,
  student_id         TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  knowledge_point_id TEXT NOT NULL REFERENCES knowledge_points(id),
  subject            TEXT NOT NULL CHECK (subject IN ('chinese', 'math')),
  source             TEXT NOT NULL CHECK (source IN ('practice', 'homework', 'manual', 'variant', 'probe')),
  wrong_record_id    TEXT REFERENCES wrong_records(id) ON DELETE SET NULL,
  question_type      TEXT NOT NULL,
  prompt             TEXT NOT NULL DEFAULT '',
  given_answer       TEXT NOT NULL DEFAULT '',
  expected_answer    TEXT NOT NULL DEFAULT '',
  is_correct         INTEGER NOT NULL CHECK (is_correct IN (0, 1)),
  independent        INTEGER NOT NULL DEFAULT 1 CHECK (independent IN (0, 1)),
  hint_count         INTEGER NOT NULL DEFAULT 0 CHECK (hint_count >= 0),
  difficulty         INTEGER NOT NULL DEFAULT 2 CHECK (difficulty BETWEEN 1 AND 3),
  error_type         TEXT CHECK (error_type IN ('concept', 'method', 'reasoning', 'calculation', 'reading', 'transfer', 'unknown')),
  evidence           TEXT NOT NULL DEFAULT '',
  diagnosed_by       TEXT NOT NULL CHECK (diagnosed_by IN ('rule', 'llm', 'parent')),
  created_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_assessment_student ON assessment_records (student_id, created_at);
CREATE INDEX IF NOT EXISTS idx_assessment_kp ON assessment_records (knowledge_point_id, created_at);
CREATE INDEX IF NOT EXISTS idx_assessment_student_kp ON assessment_records (student_id, knowledge_point_id, created_at);

-- Derived from assessment_records; only learning/mastery code writes it.
CREATE TABLE IF NOT EXISTS mastery_records (
  student_id         TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  knowledge_point_id TEXT NOT NULL REFERENCES knowledge_points(id),
  mastery_score      REAL NOT NULL CHECK (mastery_score BETWEEN 0 AND 100),
  confidence         REAL NOT NULL CHECK (confidence BETWEEN 0 AND 1),
  evidence_count     INTEGER NOT NULL,
  last_assessment_id TEXT REFERENCES assessment_records(id),
  updated_at         TEXT NOT NULL,
  PRIMARY KEY (student_id, knowledge_point_id)
);

-- Phase C: diagnosis agent. Additive only. agent_steps is the sole source for
-- rebuilding a loop after a pause/restart; the other tables are the outputs
-- the UI reads.
CREATE TABLE IF NOT EXISTS diagnosis_sessions (
  id                 TEXT PRIMARY KEY,
  student_id         TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  wrong_record_id    TEXT NOT NULL REFERENCES wrong_records(id) ON DELETE CASCADE,
  status             TEXT NOT NULL CHECK (status IN ('running', 'awaiting_parent', 'completed', 'failed')),
  knowledge_point_id TEXT REFERENCES knowledge_points(id),
  error_type         TEXT CHECK (error_type IN ('concept', 'method', 'reasoning', 'calculation', 'reading', 'transfer', 'unknown')),
  confidence         REAL CHECK (confidence BETWEEN 0 AND 1),
  parent_summary     TEXT,
  error_message      TEXT,
  created_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  completed_at       TEXT
);
CREATE INDEX IF NOT EXISTS idx_diagnosis_sessions_record ON diagnosis_sessions (wrong_record_id, created_at);

CREATE TABLE IF NOT EXISTS agent_steps (
  id         TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES diagnosis_sessions(id) ON DELETE CASCADE,
  seq        INTEGER NOT NULL,
  role       TEXT NOT NULL CHECK (role IN ('assistant', 'tool', 'parent_input', 'nudge')),
  tool_name  TEXT,
  payload    TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (session_id, seq)
);

CREATE TABLE IF NOT EXISTS diagnosis_probes (
  id          TEXT PRIMARY KEY,
  session_id  TEXT NOT NULL REFERENCES diagnosis_sessions(id) ON DELETE CASCADE,
  question    TEXT NOT NULL,
  purpose     TEXT NOT NULL,
  outcome     TEXT CHECK (outcome IN ('got_it', 'partial', 'no')),
  parent_note TEXT,
  answered_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_diagnosis_probes_session ON diagnosis_probes (session_id);

CREATE TABLE IF NOT EXISTS variant_exercises (
  id              TEXT PRIMARY KEY,
  session_id      TEXT NOT NULL REFERENCES diagnosis_sessions(id) ON DELETE CASCADE,
  wrong_record_id TEXT NOT NULL REFERENCES wrong_records(id) ON DELETE CASCADE,
  question_type   TEXT NOT NULL,
  prompt          TEXT NOT NULL,
  expected_answer TEXT NOT NULL,
  difficulty      INTEGER NOT NULL DEFAULT 2 CHECK (difficulty BETWEEN 1 AND 3),
  outcome         TEXT CHECK (outcome IN ('correct', 'wrong')),
  answered_at     TEXT
);
CREATE INDEX IF NOT EXISTS idx_variant_exercises_session ON variant_exercises (session_id);

CREATE TABLE IF NOT EXISTS english_words (
  id         TEXT PRIMARY KEY,
  word       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  meaning    TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Printable thinking-question worksheets. Additive only.
CREATE TABLE IF NOT EXISTS math_worksheets (
  id         TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  grade      INTEGER NOT NULL CHECK (grade IN (2, 3)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_math_worksheets_student ON math_worksheets (student_id, created_at);

CREATE TABLE IF NOT EXISTS math_worksheet_items (
  id                 TEXT PRIMARY KEY,
  worksheet_id       TEXT NOT NULL REFERENCES math_worksheets(id) ON DELETE CASCADE,
  seq                INTEGER NOT NULL,
  knowledge_point_id TEXT NOT NULL REFERENCES knowledge_points(id),
  origin             TEXT NOT NULL CHECK (origin IN ('template', 'llm')),
  prompt             TEXT NOT NULL,
  expected_answer    TEXT NOT NULL,
  solution           TEXT NOT NULL,
  difficulty         INTEGER NOT NULL CHECK (difficulty BETWEEN 1 AND 3),
  needs_review       INTEGER NOT NULL DEFAULT 0 CHECK (needs_review IN (0, 1)),
  outcome            TEXT CHECK (outcome IN ('correct', 'hinted', 'wrong', 'cannot')),
  marked_at          TEXT,
  wrong_record_id    TEXT REFERENCES wrong_records(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_math_worksheet_items_sheet ON math_worksheet_items (worksheet_id, seq);

-- 速算训练营. Additive only. Progress and stars are computed from
-- math_drill_answers; deliberately no assessment_records.
CREATE TABLE IF NOT EXISTS math_drill_rounds (
  id                TEXT PRIMARY KEY,
  student_id        TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  level_id          TEXT NOT NULL,
  mode              TEXT NOT NULL CHECK (mode IN ('level', 'review')),
  counts_for_unlock INTEGER NOT NULL CHECK (counts_for_unlock IN (0, 1)),
  questions         TEXT NOT NULL,
  result            TEXT,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  submitted_at      TEXT
);
CREATE INDEX IF NOT EXISTS idx_math_drill_rounds_student ON math_drill_rounds (student_id, submitted_at);

CREATE TABLE IF NOT EXISTS math_drill_answers (
  id              TEXT PRIMARY KEY,
  round_id        TEXT NOT NULL REFERENCES math_drill_rounds(id) ON DELETE CASCADE,
  student_id      TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  seq             INTEGER NOT NULL,
  skill           TEXT NOT NULL,
  form            TEXT NOT NULL,
  level_id        TEXT NOT NULL,
  fact_key        TEXT NOT NULL,
  prompt          TEXT NOT NULL,
  expected        INTEGER NOT NULL,
  given           INTEGER,
  correct         INTEGER NOT NULL CHECK (correct IN (0, 1)),
  hint_used       INTEGER NOT NULL CHECK (hint_used IN (0, 1)),
  duration_ms     INTEGER NOT NULL,
  error_type      TEXT,
  wrong_record_id TEXT REFERENCES wrong_records(id) ON DELETE SET NULL,
  answered_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_math_drill_answers_student ON math_drill_answers (student_id, answered_at);
CREATE INDEX IF NOT EXISTS idx_math_drill_answers_fact ON math_drill_answers (student_id, fact_key);

CREATE TABLE IF NOT EXISTS math_drill_reviews (
  student_id     TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  fact_key       TEXT NOT NULL,
  skill          TEXT NOT NULL,
  form           TEXT NOT NULL,
  level_id       TEXT NOT NULL,
  stage          INTEGER NOT NULL DEFAULT 0 CHECK (stage >= 0),
  next_review_at TEXT NOT NULL,
  PRIMARY KEY (student_id, fact_key)
);

-- 「从第一关重新开始」: rounds listed here no longer count towards progress or answer history.
-- Naming the rounds, not a reset time, leaves no tie to break within one millisecond.
CREATE TABLE IF NOT EXISTS math_drill_retired_rounds (
  round_id TEXT PRIMARY KEY REFERENCES math_drill_rounds(id) ON DELETE CASCADE,
  reset_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
