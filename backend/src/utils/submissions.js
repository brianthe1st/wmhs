const pool = require('../db/pool');
const { now, computeAttemptExpiresAt } = require('./serverTime');

const MAX_TEXT = 20000;
const MAX_WORDS = 3000;
const COMPARE_LAST = 300;

function wordSet(text) {
  const words = String(text || '').toLowerCase().split(/\s+/).filter(w => w.length > 2);
  return new Set(words.length > MAX_WORDS ? words.slice(0, MAX_WORDS) : words);
}

function jaccard(sa, sb) {
  if (sa.size === 0 || sb.size === 0) return 0;
  const [small, big] = sa.size <= sb.size ? [sa, sb] : [sb, sa];
  let inter = 0;
  for (const w of small) if (big.has(w)) inter++;
  return inter / (sa.size + sb.size - inter);
}

// Only MCQ-only submissions with reveal_answers enabled get an answer key back for the result screen.
async function correctAnswersFor(db, workItemId, revealAnswers = true) {
  if (!revealAnswers) return null;
  const { rows: qs } = await db.query(
    `SELECT id, question_type, correct_option FROM questions
     WHERE work_item_id=$1 ORDER BY order_index`, [workItemId]
  );
  if (qs.length === 0 || qs.some(q => q.question_type === 'open')) return null;
  const key = {};
  for (const q of qs) key[q.id] = q.correct_option;
  return key;
}

class SubmissionValidationError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/**
 * Evaluates a submission payload against a work item's questions and computes
 * auto-graded scores, per-question answer rows, and duplicate-detection flags.
 */
async function evaluateSubmission(db, wi, rawContent, { hasFile = false, allowEmpty = false, evaluatedAt = now() } = {}) {
  let content = typeof rawContent === 'string' ? rawContent : '';
  const { rows: qs } = await db.query(
    `SELECT id, question_type, correct_option, points FROM questions
     WHERE work_item_id=$1 ORDER BY order_index`, [wi.id]
  );

  let score = null;
  let maxScore = wi.max_score;
  let gradedBy = null;
  let gradedAt = null;
  let correctAnswers = null;
  let duplicateFlag = false;
  let dupText = '';
  const answerRows = [];

  if (qs.length > 0) {
    let answers = null;
    if (content.trim()) {
      try { answers = JSON.parse(content); } catch { answers = null; }
    }
    if (!answers || typeof answers !== 'object' || Array.isArray(answers)) {
      if (!allowEmpty) {
        throw new SubmissionValidationError(400, 'Answers must be sent as a JSON object.');
      }
      answers = {};
      content = '{}';
    }
    const asIndex = (v) => (Number.isInteger(v) ? v
      : (typeof v === 'string' && /^\d{1,3}$/.test(v) ? Number(v) : -1));
    let answered = 0;
    let autoScore = 0;
    let hasOpen = false;
    const openTexts = [];
    const key = {};
    for (const q of qs) {
      const raw = answers[q.id];
      if (q.question_type === 'open') {
        const text = typeof raw === 'string' ? raw.slice(0, MAX_TEXT) : '';
        if (text.trim()) { answered++; openTexts.push(text); }
        hasOpen = true;
        answerRows.push({ questionId: q.id, selectedOption: null, answerText: text, points: 0 });
      } else {
        const picked = asIndex(raw);
        if (picked >= 0) answered++;
        const right = picked === q.correct_option;
        if (right) autoScore += q.points;
        key[q.id] = q.correct_option;
        answerRows.push({
          questionId: q.id,
          selectedOption: picked >= 0 ? picked : null,
          answerText: null,
          points: right ? q.points : 0,
        });
      }
    }
    if (!allowEmpty && answered === 0 && !hasFile) {
      throw new SubmissionValidationError(422, 'Answer at least one question or attach a file.');
    }
    dupText = openTexts.join(' ');
    score = autoScore;
    maxScore = qs.reduce((a, q) => a + q.points, 0);
    gradedBy = hasOpen ? 'partial' : 'system';
    gradedAt = hasOpen ? null : new Date(evaluatedAt).toISOString();
    if (!hasOpen) correctAnswers = key;
  } else {
    if (!allowEmpty && !content.trim() && !hasFile) {
      throw new SubmissionValidationError(422, 'Write an answer, attach a file, or both.');
    }
    dupText = content;
  }

  if (dupText.trim()) {
    const mine = wordSet(dupText);
    if (mine.size >= 8) {
      const { rows: others } = await db.query(
        `SELECT left(content, ${MAX_TEXT}) AS content FROM submissions
          WHERE work_item_id=$1 AND content <> ''
          ORDER BY submitted_at DESC LIMIT ${COMPARE_LAST}`,
        [wi.id]
      );
      for (const o of others) {
        if (jaccard(mine, wordSet(o.content)) > 0.70) { duplicateFlag = true; break; }
      }
    }
  }

  return {
    content,
    score,
    maxScore,
    gradedBy,
    gradedAt,
    correctAnswers,
    duplicateFlag,
    answerRows,
  };
}

/**
 * Inserts a submission and its question-level answers idempotently.
 * Returns { inserted, submission }.
 */
async function insertSubmission(client, {
  wi,
  studentId,
  evaluation,
  isLateSubmit,
  submittedAt,
  file = null,
  submissionKey = null,
}) {
  const { rows } = await client.query(
    `INSERT INTO submissions
       (work_item_id, student_id, content, locked, score, max_score, graded_by, graded_at,
        duplicate_flag, is_late, submitted_at, file_url, file_name, file_type, file_size,
        submission_key)
     VALUES ($1,$2,$3,TRUE,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
     ON CONFLICT (work_item_id, student_id) DO NOTHING
     RETURNING id, work_item_id, student_id, content, submitted_at, score, max_score, tag, feedback,
               graded_by, graded_at, is_late, file_name, file_type, file_size, locked`,
    [
      wi.id,
      studentId,
      evaluation.content,
      evaluation.score,
      evaluation.maxScore,
      evaluation.gradedBy,
      evaluation.gradedAt,
      evaluation.duplicateFlag,
      Boolean(isLateSubmit),
      submittedAt,
      file ? file.fileUrl : null,
      file ? file.originalname.slice(0, 255) : null,
      file ? file.fileType : null,
      file ? file.size : null,
      submissionKey,
    ]
  );
  if (rows.length === 0) return { inserted: false, submission: null };

  const submissionId = rows[0].id;
  for (const a of evaluation.answerRows) {
    await client.query(
      `INSERT INTO submission_answers (submission_id, question_id, selected_option, answer_text, points_earned)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (submission_id, question_id) DO NOTHING`,
      [submissionId, a.questionId, a.selectedOption, a.answerText, a.points]
    );
  }
  return { inserted: true, submission: rows[0] };
}

/**
 * Finds unfinished attempts whose server-authoritative deadline has passed and
 * marks them expired/locked. It never creates a submission and never deletes a
 * draft: the answers stay saved so the student can submit after an authorised
 * reopen.
 */
async function lockExpiredAttempts({ workItemId = null, studentId = null } = {}) {
  const params = [];
  let filters = '';
  if (workItemId) {
    params.push(workItemId);
    filters += ` AND wa.work_item_id = $${params.length}`;
  }
  if (studentId) {
    params.push(studentId);
    filters += ` AND wa.student_id = $${params.length}`;
  }

  const { rows: candidates } = await pool.query(
    `SELECT wa.id AS attempt_id, wa.started_at, wa.expires_at,
            wi.id, wi.open_at, wi.close_at, wi.duration_minutes
       FROM work_attempts wa
       JOIN work_items wi ON wi.id = wa.work_item_id
       LEFT JOIN submissions s
         ON s.work_item_id = wa.work_item_id AND s.student_id = wa.student_id
      WHERE s.id IS NULL
        AND wa.expired_at IS NULL
        AND wa.reopen_count = COALESCE(wi.reopen_count, 0)
        AND (wi.close_at IS NOT NULL OR (wi.duration_minutes IS NOT NULL AND wi.duration_minutes > 0))
        ${filters}`,
    params
  );

  if (candidates.length === 0) return 0;

  const serverNow = now();
  let locked = 0;

  for (const row of candidates) {
    const expiresAt = computeAttemptExpiresAt(row, row.started_at);
    if (!expiresAt || serverNow < expiresAt) continue;

    // Conditional update makes simultaneous sweeps safe: only one marks the row.
    const { rowCount } = await pool.query(
      `UPDATE work_attempts
          SET expires_at = COALESCE(expires_at, $1),
              expired_at = $2
        WHERE id = $3 AND expired_at IS NULL`,
      [expiresAt, serverNow, row.attempt_id]
    );
    if (rowCount > 0) locked += 1;
  }

  return locked;
}

/**
 * Keeps the persisted deadline snapshot in sync with a work item's timing
 * settings. Expired or already-submitted attempts are left untouched.
 */
async function syncActiveAttemptDeadlines(workItemId) {
  const { rows: wiRows } = await pool.query('SELECT * FROM work_items WHERE id=$1', [workItemId]);
  const wi = wiRows[0];
  if (!wi) return 0;
  const { rows } = await pool.query(
    `SELECT wa.id, wa.started_at
       FROM work_attempts wa
       LEFT JOIN submissions s
         ON s.work_item_id = wa.work_item_id AND s.student_id = wa.student_id
      WHERE wa.work_item_id = $1
        AND wa.reopen_count = COALESCE($2, 0)
        AND s.id IS NULL`,
    [workItemId, Number(wi.reopen_count) || 0]
  );
  const serverNow = now();
  for (const a of rows) {
    const expiresAt = computeAttemptExpiresAt(wi, a.started_at);
    const expired = Boolean(expiresAt && serverNow >= expiresAt);
    // Extending a deadline revives an unfinished attempt; shortening it locks it.
    await pool.query(
      'UPDATE work_attempts SET expires_at=$1, expired_at=$2 WHERE id=$3',
      [expiresAt, expired ? serverNow : null, a.id]
    );
  }
  return rows.length;
}

module.exports = {
  MAX_TEXT,
  SubmissionValidationError,
  correctAnswersFor,
  evaluateSubmission,
  insertSubmission,
  lockExpiredAttempts,
  syncActiveAttemptDeadlines,
};
