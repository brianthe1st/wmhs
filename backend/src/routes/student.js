const express  = require('express');
const { body } = require('express-validator');
const pool     = require('../db/pool');
const { authenticate, requireStudent } = require('../middleware/auth');
const { validate, uuidParams, isUuid } = require('../middleware/validate');
const { now, isLate, isWithinWindow, computeAttemptExpiresAt } = require('../utils/serverTime');
const { currentYear } = require('../utils/years');
const { programmeName, moduleCode } = require('../db/curriculum');
const { visibleAnnouncement, addReply } = require('../utils/access');
const { submissionUpload, runUpload, withFileType, removeStoredFile } = require('../middleware/upload');

const router = express.Router();
router.use(authenticate, requireStudent);
uuidParams(router, 'workItemId', 'id');

const MAX_TEXT = 20000;        // characters of typed answer
const MAX_WORDS = 3000;        // words compared for duplicate detection
const COMPARE_LAST = 300;      // compare against at most this many earlier submissions

// ── Duplicate detection (bounded, so one huge paste cannot freeze the server) ─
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

// ── GET /api/student/modules (all modules inside the student's class) ─────────
router.get('/modules', async (req, res) => {
  try {
    if (!req.user.class_id) return res.json({ modules: [], classInfo: null });
    const [{ rows: clsRows }, { rows }] = await Promise.all([
      pool.query(
        `SELECT c.id, c.name, c.level, c.stream,
                COUNT(u.id) FILTER (WHERE u.role='student' AND u.status='active')::int AS student_count
         FROM classes c
         LEFT JOIN users u ON u.class_id = c.id
         WHERE c.id = $1
         GROUP BY c.id`,
        [req.user.class_id]
      ),
      pool.query(
        `SELECT m.id, m.name, m.class_id, m.teacher_id,
                c.name AS class_name, c.level, c.stream,
                COALESCE(u.name, 'Not assigned') AS teacher_name
         FROM   modules m
         JOIN   classes c ON c.id = m.class_id
         LEFT JOIN users u ON u.id = m.teacher_id
         WHERE  m.class_id = $1
         ORDER  BY m.name`,
        [req.user.class_id]
      ),
    ]);
    const cls = clsRows[0] || null;
    const siblingNames = rows.map(r => r.name);
    const modules = rows.map(m => ({
      ...m,
      code: moduleCode(m, m.name, siblingNames),
      programme: programmeName(m.stream),
      student_count: cls ? cls.student_count : 0,
    }));
    res.json({
      modules,
      classInfo: cls ? { ...cls, programme: programmeName(cls.stream) } : null,
    });
  } catch (err) {
    res.status(500).json({ error: 'Could not fetch modules.' });
  }
});

// ── GET /api/student/work-items  (work for my class, current year) ────────────
router.get('/work-items', async (req, res) => {
  try {
    if (!req.user.class_id) return res.json({ workItems: [] });
    const year = await currentYear();
    const { rows } = await pool.query(`
      SELECT w.*, m.name AS module_name, m.teacher_id,
             COALESCE(u.name, 'Former Teacher') AS teacher_name, c.name AS class_name,
             wa.started_at AS attempt_started_at
      FROM   work_items w
      JOIN   modules m ON m.id=w.module_id
      LEFT JOIN users u ON u.id=m.teacher_id
      JOIN   classes c ON c.id=w.class_id
      LEFT JOIN work_attempts wa
        ON wa.work_item_id = w.id
       AND wa.student_id = $3
       AND wa.reopen_count = COALESCE(w.reopen_count, 0)
      WHERE  w.class_id=$1 AND w.year_id=$2
      ORDER  BY w.created_at DESC, w.id DESC
      LIMIT  500
    `, [req.user.class_id, year ? year.id : null, req.user.id]);
    const workItems = rows.map(w => {
      const exp = computeAttemptExpiresAt(w, w.attempt_started_at);
      return { ...w, attempt_expires_at: exp ? exp.toISOString() : null };
    });
    res.json({ workItems });
  } catch (err) {
    res.status(500).json({ error: 'Could not fetch work items.' });
  }
});

// ── GET /api/student/questions/:workItemId ────────────────────────────────────
router.get('/questions/:workItemId', async (req, res) => {
  try {
    const year = await currentYear();
    const { rows: wiRows } = await pool.query(
      `SELECT id, open_at, close_at, deadline, duration_minutes, reopen_count, reopen_marks_late, year_id
       FROM work_items WHERE id=$1 AND class_id=$2`,
      [req.params.workItemId, req.user.class_id]
    );
    if (wiRows.length === 0) return res.status(403).json({ error: 'Not in your class.' });
    const wi = wiRows[0];
    if (year && wi.year_id !== year.id) return res.status(403).json({ error: 'This work belongs to a past academic year.' });

    const serverNow = now();
    if (wi.open_at && serverNow < new Date(wi.open_at)) {
      return res.status(403).json({ error: 'Assignment not open yet' });
    }

    const { rows: sub } = await pool.query(
      'SELECT id FROM submissions WHERE work_item_id=$1 AND student_id=$2',
      [req.params.workItemId, req.user.id]
    );
    if (sub.length > 0) return res.status(400).json({ error: 'Already submitted.' });

    const reopenCount = Number(wi.reopen_count) || 0;
    const { rows: existingAttempts } = await pool.query(
      `SELECT started_at FROM work_attempts
       WHERE work_item_id=$1 AND student_id=$2 AND reopen_count=$3`,
      [wi.id, req.user.id, reopenCount]
    );

    if (existingAttempts.length === 0 && wi.close_at && serverNow > new Date(wi.close_at)) {
      return res.status(403).json({ error: 'Assignment is closed' });
    }

    let startedAt = existingAttempts[0]?.started_at || null;
    if (!startedAt) {
      await pool.query(
        `INSERT INTO work_attempts (work_item_id, student_id, reopen_count, started_at)
         VALUES ($1,$2,$3,$4)
         ON CONFLICT (work_item_id, student_id, reopen_count) DO NOTHING`,
        [wi.id, req.user.id, reopenCount, serverNow]
      );
      const { rows: refreshed } = await pool.query(
        `SELECT started_at FROM work_attempts
         WHERE work_item_id=$1 AND student_id=$2 AND reopen_count=$3`,
        [wi.id, req.user.id, reopenCount]
      );
      startedAt = refreshed[0]?.started_at || serverNow;
    }

    const expiresAt = computeAttemptExpiresAt(wi, startedAt);
    const expired = Boolean(expiresAt && serverNow > expiresAt);
    const allowLate = Boolean(wi.reopen_marks_late && reopenCount > 0) || isLate(wi.deadline);

    // Never send correct_option to students.
    const { rows } = await pool.query(
      `SELECT id, question_text, options, question_type, points, order_index
       FROM questions WHERE work_item_id=$1 ORDER BY order_index`,
      [req.params.workItemId]
    );
    res.json({
      questions: rows,
      serverTime: serverNow.toISOString(),
      timing: {
        openAt: wi.open_at,
        closeAt: wi.close_at,
        deadline: wi.deadline,
        durationMinutes: wi.duration_minutes,
        reopenCount,
        startedAt: startedAt ? new Date(startedAt).toISOString() : null,
        expiresAt: expiresAt ? expiresAt.toISOString() : null,
        expired,
        allowLate,
      },
    });
  } catch (err) {
    res.status(500).json({ error: 'Could not fetch questions.' });
  }
});

// ── POST /api/student/submissions ─────────────────────────────────────────────
// Accepts JSON (typed answer / quiz answers) or multipart (typed answer and/or one file).
router.post('/submissions',
  runUpload(submissionUpload, { optional: true }),
  withFileType,
  async (req, res) => {
    const file = req.file || null;
    const discardFile = async () => { if (file) await removeStoredFile(file.fileUrl); };

    const workItemId = req.body.workItemId;
    let content = typeof req.body.content === 'string' ? req.body.content : '';
    if (!isUuid(workItemId)) { await discardFile(); return res.status(422).json({ error: 'Valid workItemId required.' }); }

    // Optional for older clients. The current work screen always sends a UUID.
    const submissionKey = req.body.submissionKey
      ? (isUuid(req.body.submissionKey) ? req.body.submissionKey : null)
      : null;
    if (req.body.submissionKey && !submissionKey) {
      await discardFile();
      return res.status(422).json({ error: 'Valid submissionKey required.' });
    }

    const hardLimit = content.trim().startsWith('{') ? MAX_TEXT * 6 : MAX_TEXT;
    if (content.length > hardLimit) {
      await discardFile();
      return res.status(422).json({ error: `Your answer is too long. Attach a file instead.` });
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const year = await currentYear(client);

      const { rows: wiRows } = await client.query(
        'SELECT * FROM work_items WHERE id=$1 AND class_id=$2',
        [workItemId, req.user.class_id]
      );
      if (wiRows.length === 0) {
        await client.query('ROLLBACK'); await discardFile();
        return res.status(403).json({ error: 'Work item not found in your class.' });
      }
      const wi = wiRows[0];

      // A retry after a lost response returns the original submission, even if
      // the window has since closed. No second submission is created.
      if (submissionKey) {
        const { rows: prior } = await client.query(
          `SELECT * FROM submissions
           WHERE student_id=$1 AND work_item_id=$2 AND submission_key=$3`,
          [req.user.id, workItemId, submissionKey]
        );
        if (prior.length > 0) {
          const revealAnswers = wi.reveal_answers !== false;
          const showScoreImmediately = wi.show_score_immediately !== false || revealAnswers;
          const correctAnswers = await correctAnswersFor(client, workItemId, revealAnswers);
          await client.query('ROLLBACK'); await discardFile();
          const subOut = showScoreImmediately ? prior[0] : { ...prior[0], score: null };
          return res.json({
            submission: subOut,
            correctAnswers,
            visibility: { revealAnswers, showScoreImmediately },
            idempotent: true,
          });
        }
      }

      if (year && wi.year_id !== year.id) {
        await client.query('ROLLBACK'); await discardFile();
        return res.status(403).json({ error: 'This work belongs to a past academic year and is closed.' });
      }

      // Time window uses NTP-corrected server time + per-student timed attempt limit
      const serverNow = now();
      const window = isWithinWindow(wi.open_at, wi.close_at);
      if (!window.open) {
        await client.query('ROLLBACK'); await discardFile();
        return res.status(403).json({ error: wi.close_at && serverNow > new Date(wi.close_at) ? 'Time expired. Wait for your teacher to reopen this assignment.' : window.reason });
      }
      const reopenCount = Number(wi.reopen_count) || 0;
      const { rows: attemptRows } = await client.query(
        `SELECT started_at FROM work_attempts
         WHERE work_item_id=$1 AND student_id=$2 AND reopen_count=$3`,
        [workItemId, req.user.id, reopenCount]
      );
      const attemptExpires = computeAttemptExpiresAt(wi, attemptRows[0]?.started_at || null);
      if (attemptExpires && serverNow > attemptExpires) {
        await client.query('ROLLBACK'); await discardFile();
        return res.status(403).json({ error: 'Time expired. Wait for your teacher to reopen this assignment.' });
      }

      const { rows: exist } = await client.query(
        'SELECT id FROM submissions WHERE work_item_id=$1 AND student_id=$2',
        [workItemId, req.user.id]
      );
      if (exist.length > 0) {
        await client.query('ROLLBACK'); await discardFile();
        return res.status(409).json({ error: 'Already submitted. Submissions are locked.' });
      }

      // ── QUESTIONS (multiple choice + open ended, in any mix) ───────────────
      const { rows: qs } = await client.query(
        `SELECT id, question_type, correct_option, points FROM questions
         WHERE work_item_id=$1 ORDER BY order_index`, [workItemId]
      );
      let score = null, maxScore = wi.max_score, gradedBy = null, gradedAt = null;
      let correctAnswers = null, duplicateFlag = false, dupText = '';
      const answerRows = [];

      if (qs.length > 0) {
        let answers;
        try { answers = JSON.parse(content); } catch { answers = null; }
        if (!answers || typeof answers !== 'object' || Array.isArray(answers)) {
          await client.query('ROLLBACK'); await discardFile();
          return res.status(400).json({ error: 'Answers must be sent as a JSON object.' });
        }
        const asIndex = (v) => (Number.isInteger(v) ? v
          : (typeof v === 'string' && /^\d{1,3}$/.test(v) ? Number(v) : -1));
        let answered = 0, autoScore = 0, hasOpen = false;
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
            answerRows.push({ questionId: q.id, selectedOption: picked >= 0 ? picked : null, answerText: null, points: right ? q.points : 0 });
          }
        }
        if (answered === 0 && !file) {
          await client.query('ROLLBACK'); await discardFile();
          return res.status(422).json({ error: 'Answer at least one question or attach a file.' });
        }
        dupText = openTexts.join(' ');
        score = autoScore;
        maxScore = qs.reduce((a, q) => a + q.points, 0);
        gradedBy = hasOpen ? 'partial' : 'system';
        gradedAt = hasOpen ? null : now().toISOString();
        if (!hasOpen) correctAnswers = key;
      } else if (!content.trim() && !file) {
        await client.query('ROLLBACK'); await discardFile();
        return res.status(422).json({ error: 'Write an answer, attach a file, or both.' });
      } else {
        dupText = content;
      }

      // ── DUPLICATE DETECTION (written answers only) ─────────────────────────
      if (dupText.trim()) {
        const mine = wordSet(dupText);
        if (mine.size >= 8) {   // very short answers ("yes", "42") are not meaningful to compare
          const { rows: others } = await client.query(
            `SELECT left(content, ${MAX_TEXT}) AS content FROM submissions
              WHERE work_item_id=$1 AND content <> ''
              ORDER BY submitted_at DESC LIMIT ${COMPARE_LAST}`,
            [workItemId]
          );
          for (const o of others) {
            if (jaccard(mine, wordSet(o.content)) > 0.70) { duplicateFlag = true; break; }
          }
        }
      }

      const { rows } = await client.query(
        `INSERT INTO submissions
           (work_item_id, student_id, content, locked, score, max_score, graded_by, graded_at,
            duplicate_flag, is_late, submitted_at, file_url, file_name, file_type, file_size,
            submission_key)
         VALUES ($1,$2,$3,TRUE,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
         RETURNING id, work_item_id, student_id, content, submitted_at, score, max_score, tag, feedback,
                   graded_by, graded_at, is_late, file_name, file_type, file_size, locked`,
        [workItemId, req.user.id, content, score, maxScore, gradedBy, gradedAt, duplicateFlag,
         isLate(wi.deadline) || Boolean(wi.reopen_marks_late && reopenCount > 0), serverNow,
         file ? file.fileUrl : null, file ? file.originalname.slice(0, 255) : null,
         file ? file.fileType : null, file ? file.size : null, submissionKey]
      );
      const submissionId = rows[0].id;
      for (const a of answerRows) {
        await client.query(
          `INSERT INTO submission_answers (submission_id, question_id, selected_option, answer_text, points_earned)
           VALUES ($1,$2,$3,$4,$5)`,
          [submissionId, a.questionId, a.selectedOption, a.answerText, a.points]
        );
      }
      await client.query('COMMIT');

      const revealAnswers = wi.reveal_answers !== false;
      const showScoreImmediately = wi.show_score_immediately !== false || revealAnswers;
      const finalCorrect = revealAnswers ? correctAnswers : null;
      const { duplicate_flag: _dup, ...safeSub } = rows[0];
      const subOut = showScoreImmediately ? safeSub : { ...safeSub, score: null };
      res.status(201).json({
        submission: subOut,
        correctAnswers: finalCorrect,
        visibility: { revealAnswers, showScoreImmediately },
      });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      await discardFile();
      if (err.code === '23505') {
        if (submissionKey) {
          try {
            const { rows: prior } = await pool.query(
              `SELECT s.*, w.reveal_answers, w.show_score_immediately
               FROM submissions s JOIN work_items w ON w.id = s.work_item_id
               WHERE s.student_id=$1 AND s.work_item_id=$2 AND s.submission_key=$3`,
              [req.user.id, workItemId, submissionKey]
            );
            if (prior.length > 0) {
              const pRow = prior[0];
              const revealAnswers = pRow.reveal_answers !== false;
              const showScoreImmediately = pRow.show_score_immediately !== false || revealAnswers;
              const correctAnswers = await correctAnswersFor(pool, workItemId, revealAnswers);
              const { duplicate_flag: _dup, reveal_answers: _ra, show_score_immediately: _ssi, ...safeSub } = pRow;
              const subOut = showScoreImmediately ? safeSub : { ...safeSub, score: null };
              return res.json({
                submission: subOut,
                correctAnswers,
                visibility: { revealAnswers, showScoreImmediately },
                idempotent: true,
              });
            }
          } catch (lookupErr) {
            console.error('Idempotency lookup error:', lookupErr.message);
          }
        }
        return res.status(409).json({ error: 'Already submitted. Submissions are locked.' });
      }
      console.error('Submit error:', err.message);
      res.status(500).json({ error: 'Could not submit. Please try again.' });
    } finally {
      client.release();
    }
  }
);

// ── GET /api/student/submissions  (own submissions, all years) ────────────────
router.get('/submissions', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT s.id, s.work_item_id, s.submitted_at,
              CASE WHEN s.graded_by = 'system' AND NOT w.show_score_immediately AND NOT w.reveal_answers
                   THEN NULL ELSE s.score END AS score,
              s.max_score, s.tag, s.feedback,
              s.is_late, s.file_name, s.file_type, s.file_size, s.graded_by,
              (s.content <> '') AS has_text,
              w.title, w.type, w.module_id
       FROM   submissions s
       JOIN   work_items w ON w.id=s.work_item_id
       WHERE  s.student_id=$1
       ORDER  BY s.submitted_at DESC, s.id DESC
       LIMIT  2000`,
      [req.user.id]
    );
    res.json({ submissions: rows });
  } catch (err) {
    res.status(500).json({ error: 'Could not fetch submissions.' });
  }
});

// ── GET /api/student/materials (class materials carry over from year to year) ─
router.get('/materials', async (req, res) => {
  try {
    if (!req.user.class_id) return res.json({ materials: [] });
    const { rows } = await pool.query(
      `SELECT mat.id, mat.module_id, mat.class_id, mat.title, mat.file_name, mat.file_type,
              mat.file_size, mat.uploaded_at, m.name AS module_name
       FROM   materials mat
       JOIN   modules m ON m.id=mat.module_id
       WHERE  mat.class_id=$1
       ORDER  BY mat.uploaded_at DESC, mat.id DESC
       LIMIT  1000`,
      [req.user.class_id]
    );
    res.json({ materials: rows });
  } catch (err) {
    res.status(500).json({ error: 'Could not fetch materials.' });
  }
});

// ── GET /api/student/announcements (current year) ─────────────────────────────
router.get('/announcements', async (req, res) => {
  try {
    const year = await currentYear();
    const { rows } = await pool.query(
      `SELECT a.*, COALESCE(u.name, 'Former Staff') AS poster_name, u.role AS poster_role, m.name AS module_name
       FROM   announcements a
       LEFT JOIN users u ON u.id=a.posted_by
       LEFT JOIN modules m ON m.id=a.module_id
       WHERE  a.year_id = $2
         AND  (a.scope='school' OR (a.scope='module' AND a.class_id=$1))
       ORDER  BY a.created_at DESC, a.id DESC
       LIMIT  100`,
      [req.user.class_id, year ? year.id : null]
    );
    const annIds = rows.map(a => a.id);
    let replies = [];
    if (annIds.length > 0) {
      const { rows: rep } = await pool.query(
        `SELECT r.id, r.announcement_id, r.body, r.created_at, r.author_role,
                u.name AS author_name, u.name AS student_name
         FROM replies r JOIN users u ON u.id=r.student_id
         WHERE r.announcement_id = ANY($1)
         ORDER BY r.created_at ASC`,
        [annIds]
      );
      replies = rep;
    }
    res.json({ announcements: rows, replies });
  } catch (err) {
    res.status(500).json({ error: 'Could not fetch announcements.' });
  }
});

// ── POST /api/student/announcements/:id/replies ───────────────────────────────
router.post('/announcements/:id/replies',
  [body('body').trim().isLength({ min: 1, max: 1000 }).withMessage('Reply must be 1–1000 characters.')],
  validate,
  async (req, res) => {
    try {
      if (!await visibleAnnouncement(req.user, req.params.id)) {
        return res.status(404).json({ error: 'Announcement not found.' });
      }
      res.status(201).json({ reply: await addReply(req.user, req.params.id, req.body.body) });
    } catch (err) {
      res.status(500).json({ error: 'Could not post reply.' });
    }
  }
);

// ── GET /api/student/results  (full transcript: every year, grouped by the app) ─
router.get('/results', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT s.id,
              CASE WHEN s.graded_by = 'system' AND NOT w.show_score_immediately AND NOT w.reveal_answers
                   THEN NULL ELSE s.score END AS score,
              s.max_score, s.tag, s.feedback, s.graded_at, s.is_late,
              s.file_name, s.file_type,
              w.id AS work_item_id, w.title, w.type, w.deadline, w.module_id, w.year_id,
              m.name AS module_name, c.name AS class_name,
              y.name AS year_name, y.created_at AS year_created_at,
              COALESCE(u.name, 'Former Teacher') AS teacher_name
       FROM   submissions s
       JOIN   work_items w ON w.id=s.work_item_id
       JOIN   modules m    ON m.id=w.module_id
       JOIN   classes c    ON c.id=w.class_id
       LEFT JOIN academic_years y ON y.id=w.year_id
       LEFT JOIN users u   ON u.id=m.teacher_id
       WHERE  s.student_id=$1
       ORDER  BY y.created_at DESC NULLS LAST, m.name, w.created_at
       LIMIT  2000`,
      [req.user.id]
    );
    res.json({ results: rows });
  } catch (err) {
    res.status(500).json({ error: 'Could not fetch results.' });
  }
});

module.exports = router;
