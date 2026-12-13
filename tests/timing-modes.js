#!/usr/bin/env node
/**
 * Focused integration tests for the four assessment timing modes.
 *
 *   BASE_URL=http://localhost:4000 node tests/timing-modes.js
 *
 * Requires a running backend. Creates a temporary teacher, two students and a
 * module, exercises the real HTTP API and the database, then removes everything
 * it created. Run against a test database, not the live school database.
 *
 * Covered:
 *   Mode 1 Open + Close      shared close deadline, start blocked before open
 *   Mode 2 Open + Limit      personal deadline = start + limit
 *   Mode 3 Close + Limit     personal deadline = min(start + limit, close)
 *   Mode 4 Limit only        personal deadline = start + limit
 *   Expiry locks the attempt (no auto-submission), drafts survive refresh,
 *   answers are rejected after the deadline, manual submit works before it,
 *   refreshes/multiple tabs keep the same deadline, concurrent submits are safe,
 *   and teacher Reopen / Allow-Late still works.
 */

const path = require('node:path');
const bcrypt = require(path.join(__dirname, '..', 'backend', 'node_modules', 'bcryptjs'));
const pool = require(path.join(__dirname, '..', 'backend', 'src', 'db', 'pool'));

const BASE = (process.env.BASE_URL || 'http://localhost:4000').replace(/\/$/, '');
const RUN = Date.now().toString(36);
const PASSWORD = `Timing-${RUN}-Aa1!`;

const results = [];
const S = {};

async function call(method, p, { token, json } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let body;
  if (json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(json);
  }
  const res = await fetch(BASE + p, { method, headers, body });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* non-json */ }
  return { status: res.status, data, text };
}

async function check(area, name, fn) {
  try {
    const detail = await fn();
    results.push({ area, name, status: 'PASS', detail: typeof detail === 'string' ? detail : '' });
  } catch (e) {
    results.push({ area, name, status: 'FAIL', detail: String(e.message || e).slice(0, 260) });
  }
}

const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
const expectStatus = (r, want, label = '') => {
  const ok = Array.isArray(want) ? want.includes(r.status) : r.status === want;
  expect(ok, `${label}expected HTTP ${want}, got ${r.status}${r.data?.error ? ' — ' + r.data.error : ''}`);
};
const iso = (ms) => new Date(Date.now() + ms).toISOString();
const near = (a, b, tolMs = 5000) => Math.abs(new Date(a).getTime() - new Date(b).getTime()) <= tolMs;

async function mkItem(extra = {}) {
  const r = await call('POST', '/api/teacher/work-items', {
    token: S.teacherToken,
    json: {
      moduleId: S.moduleId,
      type: 'assignment',
      title: `Timing ${RUN} ${Math.random().toString(36).slice(2, 7)}`,
      instructions: 'timing test',
      maxScore: 20,
      deadline: iso(3600e3),
      ...extra,
    },
  });
  return { res: r, id: r.data?.workItem?.id };
}

async function questions(wiId, token = S.student1Token) {
  return call('GET', `/api/student/questions/${wiId}`, { token });
}

async function attemptRow(wiId, studentId = S.student1Id) {
  const { rows } = await pool.query(
    `SELECT * FROM work_attempts
      WHERE work_item_id=$1 AND student_id=$2
      ORDER BY reopen_count DESC LIMIT 1`,
    [wiId, studentId]
  );
  return rows[0] || null;
}

async function subCount(wiId, studentId = S.student1Id) {
  const { rows } = await pool.query(
    'SELECT COUNT(*)::int AS c FROM submissions WHERE work_item_id=$1 AND student_id=$2',
    [wiId, studentId]
  );
  return rows[0].c;
}

async function setup() {
  const { rows: cls } = await pool.query('SELECT id FROM classes ORDER BY created_at LIMIT 1');
  if (cls.length === 0) throw new Error('No class in the database — seed it first.');
  S.classId = cls[0].id;
  const { rows: yr } = await pool.query('SELECT id FROM academic_years WHERE is_current LIMIT 1');
  S.yearId = yr[0]?.id || null;

  const hash = await bcrypt.hash(PASSWORD, 10);
  const mkUser = async (tag, role, classId) => {
    const { rows } = await pool.query(
      `INSERT INTO users (name, email, password, role, class_id, must_change_password)
       VALUES ($1,$2,$3,$4,$5,FALSE) RETURNING id`,
      [`Timing ${tag} ${RUN}`, `timing.${tag}.${RUN}@example.test`, hash, role, classId]
    );
    return rows[0].id;
  };
  S.teacherId = await mkUser('teacher', 'teacher', null);
  S.student1Id = await mkUser('student1', 'student', S.classId);
  S.student2Id = await mkUser('student2', 'student', S.classId);

  const { rows: mod } = await pool.query(
    `INSERT INTO modules (name, class_id, teacher_id, approved)
     VALUES ($1,$2,$3,TRUE) RETURNING id`,
    [`Timing Module ${RUN}`, S.classId, S.teacherId]
  );
  S.moduleId = mod[0].id;

  const login = async (email) => {
    const r = await call('POST', '/api/auth/login', { json: { email, password: PASSWORD } });
    expectStatus(r, 200, `login ${email}: `);
    return r.data.token;
  };
  S.teacherToken = await login(`timing.teacher.${RUN}@example.test`);
  S.student1Token = await login(`timing.student1.${RUN}@example.test`);
  S.student2Token = await login(`timing.student2.${RUN}@example.test`);
}

async function cleanup() {
  try {
    if (S.moduleId) await pool.query('DELETE FROM modules WHERE id=$1', [S.moduleId]);
    const ids = [S.teacherId, S.student1Id, S.student2Id].filter(Boolean);
    if (ids.length) await pool.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [ids]);
  } catch (e) {
    console.error('Cleanup warning:', e.message);
  }
}

async function main() {
  try {
    await call('GET', '/api/health');
  } catch (e) {
    console.error(`Cannot reach ${BASE} (${e.cause?.code || e.message}). Start the backend first.`);
    process.exit(2);
  }

  await setup();

  // ── Configuration validation ────────────────────────────────────────────────
  await check('Config', 'Mode 1 accepts Opens At + Closes At', async () => {
    const { res, id } = await mkItem({ openAt: iso(-3600e3), closeAt: iso(3600e3) });
    expectStatus(res, 201);
    S.mode1 = id;
  });

  await check('Config', 'Mode 2 accepts Opens At + Time Limit (no close)', async () => {
    const { res, id } = await mkItem({ openAt: iso(-3600e3), durationMinutes: 30 });
    expectStatus(res, 201);
    S.mode2 = id;
  });

  await check('Config', 'Mode 3 accepts Closes At + Time Limit (no open)', async () => {
    const { res, id } = await mkItem({ closeAt: iso(3600e3), durationMinutes: 30 });
    expectStatus(res, 201);
    S.mode3 = id;
  });

  await check('Config', 'Mode 4 accepts Time Limit only', async () => {
    const { res, id } = await mkItem({ durationMinutes: 30 });
    expectStatus(res, 201);
    S.mode4 = id;
  });

  await check('Config', 'All three timing fields are rejected', async () => {
    const { res } = await mkItem({ openAt: iso(-3600e3), closeAt: iso(3600e3), durationMinutes: 30 });
    expectStatus(res, 422);
  });

  await check('Config', 'Closes At without a Time Limit or Opens At is rejected', async () => {
    const { res } = await mkItem({ closeAt: iso(3600e3) });
    expectStatus(res, 422);
  });

  await check('Config', 'Opens At without Closes At or a Time Limit is rejected', async () => {
    const { res } = await mkItem({ openAt: iso(-3600e3) });
    expectStatus(res, 422);
  });

  await check('Config', 'Closing time before opening time is rejected', async () => {
    const { res } = await mkItem({ openAt: iso(3600e3), closeAt: iso(1800e3) });
    expectStatus(res, 422);
  });

  await check('Config', 'Time limit of 0 is rejected', async () => {
    const { res } = await mkItem({ durationMinutes: 0 });
    expectStatus(res, [400, 422]);
  });

  await check('Config', 'Time limit above 600 minutes is rejected', async () => {
    const { res } = await mkItem({ durationMinutes: 601 });
    expectStatus(res, [400, 422]);
  });

  // ── Mode 1: Open + Close ────────────────────────────────────────────────────
  await check('Mode 1', 'Shared deadline equals close_at', async () => {
    const r = await questions(S.mode1);
    expectStatus(r, 200);
    expect(r.data.timing.mode === 'fixed', `mode ${r.data.timing.mode}`);
    expect(near(r.data.timing.expiresAt, r.data.timing.closeAt), 'expiresAt != closeAt');
  });

  await check('Mode 1', 'Draft saves before close', async () => {
    expectStatus(await call('PUT', `/api/student/attempts/${S.mode1}/draft`, {
      token: S.student1Token, json: { content: 'mode1 saved answer' },
    }), 200);
  });

  await check('Mode 1', 'Lock on close keeps draft, creates no submission', async () => {
    await pool.query('UPDATE work_items SET close_at = NOW() - INTERVAL \'1 minute\' WHERE id=$1', [S.mode1]);
    expectStatus(await call('GET', '/api/student/work-items', { token: S.student1Token }), 200);
    const q = await questions(S.mode1);
    expectStatus(q, 200);
    expect(q.data.timing.expired === true, 'attempt not reported expired');
    expect(q.data.draftContent === 'mode1 saved answer', 'draft was lost');
    const a = await attemptRow(S.mode1);
    expect(a && a.expired_at, 'attempt was not marked expired');
    expect(await subCount(S.mode1) === 0, 'a submission was created automatically');
  });

  await check('Mode 1', 'Draft save and submit are rejected after close', async () => {
    expectStatus(await call('PUT', `/api/student/attempts/${S.mode1}/draft`, {
      token: S.student1Token, json: { content: 'late' },
    }), 403);
    const r = await call('POST', '/api/student/submissions', {
      token: S.student1Token, json: { workItemId: S.mode1, content: 'late' },
    });
    expectStatus(r, 403);
    expect(await subCount(S.mode1) === 0, 'submission created after close');
  });

  await check('Mode 1', 'Teacher extending Closes At revives the locked attempt', async () => {
    expectStatus(await call('PATCH', `/api/teacher/work-items/${S.mode1}`, {
      token: S.teacherToken, json: { closeAt: iso(3600e3) },
    }), 200);
    const q = await questions(S.mode1);
    expectStatus(q, 200);
    expect(q.data.timing.expired === false, 'attempt stayed locked after close was extended');
    const a = await attemptRow(S.mode1);
    expect(a && !a.expired_at, 'expired flag was not cleared');
  });

  // ── Mode 2: Open + Limit ────────────────────────────────────────────────────
  await check('Mode 2', 'Personal deadline equals start + limit', async () => {
    const r = await questions(S.mode2);
    expectStatus(r, 200);
    expect(r.data.timing.mode === 'open_limit', `mode ${r.data.timing.mode}`);
    const started = new Date(r.data.timing.startedAt).getTime();
    expect(near(r.data.timing.expiresAt, new Date(started + 30 * 60000)), 'expiresAt != start + 30m');
  });

  await check('Mode 2', 'Expiry locks the attempt and rejects answers', async () => {
    await pool.query(
      `UPDATE work_attempts SET started_at = NOW() - INTERVAL '31 minutes'
        WHERE work_item_id=$1 AND student_id=$2`,
      [S.mode2, S.student1Id]
    );
    const q = await questions(S.mode2);
    expectStatus(q, 200);
    expect(q.data.timing.expired === true, 'not expired');
    expectStatus(await call('PUT', `/api/student/attempts/${S.mode2}/draft`, {
      token: S.student1Token, json: { content: 'late' },
    }), 403);
    const r = await call('POST', '/api/student/submissions', {
      token: S.student1Token, json: { workItemId: S.mode2, content: 'late' },
    });
    expectStatus(r, 403);
    expect(await subCount(S.mode2) === 0, 'submission created after limit');
  });

  // Start blocked before open
  await check('Mode 2', 'Starting before open is blocked', async () => {
    const { res, id } = await mkItem({ openAt: iso(3600e3), durationMinutes: 30 });
    expectStatus(res, 201);
    expectStatus(await questions(id), 403);
  });

  // ── Mode 3: Close + Limit ───────────────────────────────────────────────────
  await check('Mode 3', 'Personal deadline is start + limit while inside the close window', async () => {
    const r = await questions(S.mode3);
    expectStatus(r, 200);
    expect(r.data.timing.mode === 'close_limit', `mode ${r.data.timing.mode}`);
    const started = new Date(r.data.timing.startedAt).getTime();
    expect(near(r.data.timing.expiresAt, new Date(started + 30 * 60000)), 'expiresAt != start + 30m');
  });

  await check('Mode 3', 'Close caps the personal deadline', async () => {
    const close = iso(10 * 60000);
    const { res, id } = await mkItem({ closeAt: close, durationMinutes: 60 });
    expectStatus(res, 201);
    const r = await questions(id);
    expectStatus(r, 200);
    expect(near(r.data.timing.expiresAt, close), 'expiresAt was not capped by close_at');
  });

  await check('Mode 3', 'Reaching close expires the attempt', async () => {
    await pool.query('UPDATE work_items SET close_at = NOW() - INTERVAL \'1 minute\' WHERE id=$1', [S.mode3]);
    const q = await questions(S.mode3);
    expectStatus(q, 200);
    expect(q.data.timing.expired === true, 'not expired at close');
  });

  await check('Mode 1', 'Starting after close with no attempt is blocked', async () => {
    const { res, id } = await mkItem({ openAt: iso(-7200e3), closeAt: iso(-3600e3) });
    expectStatus(res, 201);
    expectStatus(await questions(id), 403);
  });

  // ── Mode 4: Limit only ──────────────────────────────────────────────────────
  await check('Mode 4', 'Personal deadline equals start + limit', async () => {
    const r = await questions(S.mode4);
    expectStatus(r, 200);
    expect(r.data.timing.mode === 'individual', `mode ${r.data.timing.mode}`);
    const started = new Date(r.data.timing.startedAt).getTime();
    expect(near(r.data.timing.expiresAt, new Date(started + 30 * 60000)), 'expiresAt != start + 30m');
  });

  await check('Mode 4', 'Refresh and a second tab keep the same deadline', async () => {
    const first = await questions(S.mode4);
    const second = await questions(S.mode4);
    expectStatus(first, 200); expectStatus(second, 200);
    expect(first.data.timing.startedAt === second.data.timing.startedAt, 'start time was reset on refresh');
    expect(first.data.timing.expiresAt === second.data.timing.expiresAt, 'deadline changed between tabs');
  });

  await check('Mode 4', 'Saved draft survives expiry', async () => {
    expectStatus(await call('PUT', `/api/student/attempts/${S.mode4}/draft`, {
      token: S.student1Token, json: { content: 'mode4 saved answer' },
    }), 200);
    await pool.query(
      `UPDATE work_attempts SET started_at = NOW() - INTERVAL '31 minutes'
        WHERE work_item_id=$1 AND student_id=$2`,
      [S.mode4, S.student1Id]
    );
    const q = await questions(S.mode4);
    expectStatus(q, 200);
    expect(q.data.timing.expired === true, 'not expired');
    expect(q.data.draftContent === 'mode4 saved answer', 'draft was lost on expiry');
    expect(await subCount(S.mode4) === 0, 'submission was created automatically');
  });

  await check('Mode 4', 'Answers after expiry are rejected', async () => {
    expectStatus(await call('PUT', `/api/student/attempts/${S.mode4}/draft`, {
      token: S.student1Token, json: { content: 'late' },
    }), 403);
    expectStatus(await call('POST', '/api/student/submissions', {
      token: S.student1Token, json: { workItemId: S.mode4, content: 'late' },
    }), 403);
    expect(await subCount(S.mode4) === 0, 'late submission accepted');
  });

  await check('Mode 4', 'Client clock cannot change the server deadline', async () => {
    const r = await questions(S.mode4);
    expectStatus(r, 200);
    expect(r.data.timing.expired === true, 'server ignored its own clock');
    expect(r.data.serverTime, 'no serverTime returned');
  });

  // ── Manual submission before the deadline ───────────────────────────────────
  await check('Submit', 'Manual submission before the deadline succeeds', async () => {
    const { res, id } = await mkItem({ durationMinutes: 30 });
    expectStatus(res, 201);
    expectStatus(await questions(id), 200);
    const r = await call('POST', '/api/student/submissions', {
      token: S.student1Token, json: { workItemId: id, content: 'on-time answer' },
    });
    expectStatus(r, 201);
    expect(r.data.submission.is_late === false, 'on-time submission marked late');
    expect(await subCount(id) === 1, 'submission not stored');
  });

  await check('Submit', 'Duplicate submission is rejected', async () => {
    const { rows } = await pool.query(
      `SELECT work_item_id FROM submissions WHERE student_id=$1 ORDER BY submitted_at DESC LIMIT 1`,
      [S.student1Id]
    );
    expect(rows.length === 1, 'no submission found');
    expectStatus(await call('POST', '/api/student/submissions', {
      token: S.student1Token, json: { workItemId: rows[0].work_item_id, content: 'again' },
    }), 409);
  });

  await check('Submit', 'Concurrent retries with one submissionKey create one submission', async () => {
    const { res, id } = await mkItem({ durationMinutes: 30 });
    expectStatus(res, 201);
    expectStatus(await questions(id), 200);
    const key = '11111111-1111-4111-8111-111111111111';
    const opts = { token: S.student1Token, json: { workItemId: id, content: 'race answer', submissionKey: key } };
    const [a, b] = await Promise.all([
      call('POST', '/api/student/submissions', opts),
      call('POST', '/api/student/submissions', opts),
    ]);
    const statuses = [a.status, b.status].sort();
    expect(statuses.includes(201), `no submission succeeded: ${statuses}`);
    expect(statuses.every(s => [200, 201, 409].includes(s)), `unexpected statuses ${statuses}`);
    expect(await subCount(id) === 1, `expected 1 submission, got ${await subCount(id)}`);
  });

  // ── Teacher reopen / allow late ─────────────────────────────────────────────
  await check('Reopen', 'Student cannot reopen their own work', async () => {
    expectStatus(await call('POST', `/api/teacher/work-items/${S.mode4}/reopen`, {
      token: S.student1Token, json: { durationMinutes: 30, allowLate: true },
    }), 403);
  });

  await check('Reopen', 'Teacher reopen restores a fresh timer and keeps the draft', async () => {
    const r = await call('POST', `/api/teacher/work-items/${S.mode4}/reopen`, {
      token: S.teacherToken, json: { durationMinutes: 30, allowLate: true },
    });
    expectStatus(r, 200);
    const q = await questions(S.mode4);
    expectStatus(q, 200);
    expect(q.data.timing.expired === false, 'still expired after reopen');
    expect(q.data.draftContent === 'mode4 saved answer', 'draft not carried over');
    const a = await attemptRow(S.mode4);
    expect(a && a.started_at && new Date(a.started_at) > new Date(Date.now() - 120e3), 'fresh start time not set');
  });

  await check('Reopen', 'Reopened submission is accepted and marked late', async () => {
    const r = await call('POST', '/api/student/submissions', {
      token: S.student1Token, json: { workItemId: S.mode4, content: 'reopened answer' },
    });
    expectStatus(r, 201);
    expect(r.data.submission.is_late === true, 'reopened submission not marked late');
  });

  await check('Reopen', 'Reopen accepts a new close time together with a limit', async () => {
    const { res, id } = await mkItem({ durationMinutes: 30 });
    expectStatus(res, 201);
    expectStatus(await questions(id), 200);
    const r = await call('POST', `/api/teacher/work-items/${id}/reopen`, {
      token: S.teacherToken,
      json: { durationMinutes: 30, closeAt: iso(3600e3), allowLate: true },
    });
    expectStatus(r, 200);
    const q = await questions(id, S.student2Token);
    expectStatus(q, 200);
    expect(q.data.timing.mode === 'close_limit', `mode ${q.data.timing.mode}`);
  });

  await check('Teacher edit', 'Changing the time limit moves an active deadline', async () => {
    const { res, id } = await mkItem({ durationMinutes: 30 });
    expectStatus(res, 201);
    expectStatus(await questions(id), 200);
    expectStatus(await call('PATCH', `/api/teacher/work-items/${id}`, {
      token: S.teacherToken, json: { durationMinutes: 5 },
    }), 200);
    const q = await questions(id);
    expectStatus(q, 200);
    const started = new Date(q.data.timing.startedAt).getTime();
    expect(near(q.data.timing.expiresAt, new Date(started + 5 * 60000)), 'deadline did not follow the new limit');
  });

  // ── Legacy rows written before the four modes existed ───────────────────────
  await check('Legacy', 'Row with all three fields still runs as a fixed session and its title can be edited', async () => {
    const { rows } = await pool.query(
      `INSERT INTO work_items
         (module_id, class_id, type, title, instructions, max_score, deadline,
          open_at, close_at, duration_minutes, created_by, created_at, year_id)
       VALUES ($1,$2,'assignment',$3,'legacy',20,$4,$5,$6,45,$7,NOW(),$8)
       RETURNING id`,
      [S.moduleId, S.classId, `Legacy ${RUN}`, iso(86400e3), iso(-3600e3), iso(3600e3), S.teacherId, S.yearId]
    );
    const id = rows[0].id;
    // Editing only the title must not be blocked by the legacy timing combination.
    expectStatus(await call('PATCH', `/api/teacher/work-items/${id}`, {
      token: S.teacherToken, json: { title: `Legacy renamed ${RUN}` },
    }), 200);
    const q = await questions(id);
    expectStatus(q, 200);
    expect(q.data.timing.mode === 'fixed', `mode ${q.data.timing.mode}`);
    expect(near(q.data.timing.expiresAt, q.data.timing.closeAt), 'legacy row did not use the shared close deadline');
  });

  // ── Report ──────────────────────────────────────────────────────────────────
  let pass = 0;
  for (const r of results) {
    if (r.status === 'PASS') pass += 1;
    console.log(`${r.status === 'PASS' ? 'PASS' : 'FAIL'}  [${r.area}] ${r.name}${r.detail ? ' — ' + r.detail : ''}`);
  }
  console.log(`\n${pass}/${results.length} checks passed.`);
  await cleanup();
  process.exit(pass === results.length ? 0 : 1);
}

main().catch(async (e) => {
  console.error('Fatal:', e.stack || e.message);
  await cleanup();
  process.exit(2);
});
