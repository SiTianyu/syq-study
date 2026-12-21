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
