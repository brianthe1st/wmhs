const express = require('express');
const pool = require('../db/pool');
const { programmeName, moduleCode } = require('../db/curriculum');
const { currentYear } = require('../utils/years');
const { getTimingMode, computeAttemptExpiresAt } = require('../utils/serverTime');
const { lockExpiredAttempts } = require('../utils/submissions');
const { authenticate, requireAny } = require('../middleware/auth');

const router = express.Router();
router.use(authenticate, requireAny);

// GET /api/classroom/:moduleId — one classroom's header + people.
// Only the module's teacher, a student in that class, or an admin may open it.
router.get('/:moduleId', async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT m.id, m.name, m.class_id, m.teacher_id,
             c.name AS class_name, c.level, c.stream,
             COALESCE(u.name, 'Not assigned') AS teacher_name,
             u.email AS teacher_email
      FROM   modules m
      JOIN   classes c ON c.id = m.class_id
      LEFT JOIN users u ON u.id = m.teacher_id
      WHERE  m.id = $1
    `, [req.params.moduleId]);

    if (rows.length === 0) return res.status(404).json({ error: 'Classroom not found.' });
    const mod = rows[0];

    const isAdmin   = req.user.role === 'admin';
    const isTeacher = req.user.role === 'teacher' && mod.teacher_id === req.user.id;
    const isStudent = req.user.role === 'student' && req.user.class_id === mod.class_id;
    if (!isAdmin && !isTeacher && !isStudent) {
      return res.status(403).json({ error: 'You do not have access to this classroom.' });
    }

    const canSeeEmails = isAdmin || isTeacher;
    const [{ rows: siblings }, { rows: students }] = await Promise.all([
      pool.query('SELECT name FROM modules WHERE class_id = $1 ORDER BY name', [mod.class_id]),
      pool.query(
        `SELECT ${canSeeEmails ? 'id, name, email' : 'id, name'} FROM users
          WHERE class_id = $1 AND role = 'student' AND status = 'active'
          ORDER BY name`,
        [mod.class_id]
      ),
    ]);

    res.json({
      classroom: {
        moduleId:     mod.id,
        name:         mod.name,
        code:         moduleCode(mod, mod.name, siblings.map(s => s.name)),
        classId:      mod.class_id,
        classCode:    mod.class_name,
        className:    mod.class_name,
        level:        mod.level,
        stream:       mod.stream,
        programme:    programmeName(mod.stream),
        teacherId:    mod.teacher_id,
        teacherName:  mod.teacher_name,
        teacherEmail: canSeeEmails ? mod.teacher_email : undefined,
        studentCount: students.length,
      },
      teacher: mod.teacher_id
        ? { id: mod.teacher_id, name: mod.teacher_name, ...(canSeeEmails ? { email: mod.teacher_email } : {}) }
        : null,
      students,
    });
  } catch (err) {
    res.status(500).json({ error: 'Could not load classroom.' });
  }
});

// GET /api/classroom/:moduleId/feed — read-only stream/classwork/materials for admin inspection.
router.get('/:moduleId/feed', async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT id, class_id, teacher_id FROM modules WHERE id = $1',
      [req.params.moduleId]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Classroom not found.' });
    const mod = rows[0];

    const isAdmin   = req.user.role === 'admin';
    const isTeacher = req.user.role === 'teacher' && mod.teacher_id === req.user.id;
    const isStudent = req.user.role === 'student' && req.user.class_id === mod.class_id;
    if (!isAdmin && !isTeacher && !isStudent) {
      return res.status(403).json({ error: 'You do not have access to this classroom.' });
    }

    const year = await currentYear();
    const yearId = year ? year.id : null;
    if (isStudent) {
      await lockExpiredAttempts({ studentId: req.user.id });
    }

    const [{ rows: rawWorkItems }, { rows: materials }, { rows: announcements }] = await Promise.all([
      isStudent
        ? pool.query(
            `SELECT w.*, COUNT(DISTINCT s.id)::int AS submission_count,
                    wa.started_at AS attempt_started_at
             FROM work_items w
             LEFT JOIN submissions s ON s.work_item_id = w.id
             LEFT JOIN work_attempts wa
               ON wa.work_item_id = w.id
              AND wa.student_id = $3
              AND wa.reopen_count = COALESCE(w.reopen_count, 0)
             WHERE w.module_id = $1 AND w.year_id = $2
             GROUP BY w.id, wa.started_at
             ORDER BY w.created_at DESC`,
            [mod.id, yearId, req.user.id]
          )
        : pool.query(
            `SELECT w.*, COUNT(DISTINCT s.id)::int AS submission_count
             FROM work_items w
             LEFT JOIN submissions s ON s.work_item_id = w.id
             WHERE w.module_id = $1 AND w.year_id = $2
             GROUP BY w.id
             ORDER BY w.created_at DESC`,
            [mod.id, yearId]
          ),
      pool.query(
        `SELECT id, module_id, class_id, title, file_name, file_type, file_size, uploaded_at
         FROM materials WHERE module_id = $1 ORDER BY uploaded_at DESC`,
        [mod.id]
      ),
      pool.query(
        `SELECT a.*, COALESCE(u.name, 'Former Staff') AS poster_name, u.role AS poster_role
         FROM announcements a
         LEFT JOIN users u ON u.id = a.posted_by
         WHERE a.module_id = $1 AND a.year_id = $2
         ORDER BY a.created_at DESC`,
        [mod.id, yearId]
      ),
    ]);

    const workItems = rawWorkItems.map(w => {
      const exp = isStudent ? computeAttemptExpiresAt(w, w.attempt_started_at) : null;
      return {
        ...w,
        timing_mode: getTimingMode(w),
        attempt_expires_at: exp ? exp.toISOString() : null,
      };
    });

    const annIds = announcements.map(a => a.id);
    let replies = [];
    if (annIds.length > 0) {
      ({ rows: replies } = await pool.query(
        `SELECT r.id, r.announcement_id, r.body, r.created_at, r.author_role,
                u.name AS author_name, u.name AS student_name
         FROM replies r JOIN users u ON u.id = r.student_id
         WHERE r.announcement_id = ANY($1)
         ORDER BY r.created_at ASC`,
        [annIds]
      ));
    }

    res.json({ workItems, materials, announcements, replies });
  } catch (err) {
    res.status(500).json({ error: 'Could not load classroom feed.' });
  }
});

module.exports = router;
