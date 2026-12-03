import React, { useState, useEffect, useMemo } from 'react';
import { api } from '../../utils/api';
import { useAuth } from '../../context/AuthContext';
import { useNotifications } from '../../context/NotificationContext';
import { useTime } from '../../context/TimeContext';
import {
  Page, Card, Btn, Badge, Input, Select, StatCard, SectionHeader,
  Empty, ErrorMsg, Spinner, ScoreChip, TagChip, Linkify, Notice, SearchBox
} from '../shared/UI';
import { useData, YearSelect, ReplyThread } from '../shared/Common';
import { getModuleInteractions } from '../shared/ClassroomPage';
import { GradeSubmissionModal } from '../shared/WorkModals';

// ── DASHBOARD ──────────────────────────────────────────────────────────────────
export function TeacherDashboard({ setActivePage, onOpenClassroom }) {
  const { currentUser } = useAuth();
  const { moduleUnreadMap } = useNotifications();
  const { toKigali } = useTime();
  const { data: modData, loading: modLoading } = useData(api.teacher.getModules);
  const { data: wiData  } = useData(api.teacher.getWorkItems);
  const { data: subData } = useData(() => api.teacher.getSubmissions());
  const { data: annData, reload: reloadAnns } = useData(api.teacher.getAnnouncements);

  const modules   = useMemo(() => modData?.modules     || [], [modData]);
  const workItems = useMemo(() => wiData?.workItems    || [], [wiData]);
  const subs      = useMemo(() => subData?.submissions || [], [subData]);
  const pending   = useMemo(() => subs.filter(s => s.score === null && s.graded_by !== 'system'), [subs]);
  const schoolAnns = useMemo(
    () => (annData?.announcements || []).filter(a => a.scope === 'school'),
    [annData]
  );
  const replies = useMemo(() => annData?.replies || [], [annData]);

  const topFourModules = useMemo(() => {
    const recentOpens = getModuleInteractions(currentUser?.id);
    const toMs = (iso) => (iso ? new Date(iso).getTime() || 0 : 0);
    const activity = new Map();
    const bump = (modId, ts) => {
      if (!modId || !ts) return;
      if (ts > (activity.get(modId) || 0)) activity.set(modId, ts);
    };
    workItems.forEach(w => bump(w.module_id, toMs(w.created_at)));
    subs.forEach(s => bump(s.module_id, toMs(s.submitted_at)));
    (annData?.announcements || []).forEach(a => bump(a.module_id, toMs(a.created_at)));
    Object.entries(recentOpens).forEach(([modId, ts]) => bump(modId, Number(ts) || 0));
    return [...modules]
      .sort((a, b) => {
        const uA = moduleUnreadMap[a.id]?.total || 0;
        const uB = moduleUnreadMap[b.id]?.total || 0;
        if ((uB > 0) !== (uA > 0)) return uB > 0 ? 1 : -1;
        return (activity.get(b.id) || 0) - (activity.get(a.id) || 0);
      })
      .slice(0, 4);
  }, [modules, workItems, subs, annData, currentUser?.id, moduleUnreadMap]);

  return (
    <Page>
      <SectionHeader
        title={`Welcome, ${currentUser.name.split(' ')[0]}`}
        subtitle="Your teaching overview"
      />
      {modLoading ? <Spinner /> : (
        <>
          <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(200px, 1fr))', gap:14, marginBottom:24 }}>
            <StatCard label="My Classrooms"   value={modules.length}   bg="var(--tint-green)" color="var(--success)" />
            <StatCard label="Work Items"      value={workItems.length} bg="var(--tint-blue)" color="var(--blue-dark)" />
            <StatCard label="Total Submitted" value={subs.length}      bg="var(--tint-purple)" color="var(--purple)" />
            <StatCard label="Needs Grading"   value={pending.length}   bg="var(--tint-amber)" color="var(--warning)" />
          </div>

          <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(300px, 1fr))', gap:20, marginBottom:20 }}>
            <Card>
              <h3 style={{ fontSize:15, fontWeight:600, color:'var(--navy)', marginBottom:14 }}>School Announcements</h3>
              {schoolAnns.length === 0 ? (
                <div style={{ textAlign:'center', padding:20, color:'var(--muted)', fontSize:13 }}>No school-wide announcements right now.</div>
              ) : (
                <div style={{ display:'flex', flexDirection:'column', gap:12 }}>
                  {schoolAnns.slice(0, 3).map(ann => (
                    <div key={ann.id} style={{ padding:'8px 0', borderBottom:'0.5px solid var(--line)' }}>
                      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:6, gap:8, flexWrap:'wrap' }}>
                        <div style={{ display:'flex', gap:6, alignItems:'center' }}>
                          <Badge color="red">🏫 Admin</Badge>
                          <span style={{ fontSize:12, color:'var(--faint)' }}>{ann.poster_name}</span>
                        </div>
                        <span style={{ fontSize:11, color:'var(--faint)' }}>{toKigali(ann.created_at)}</span>
                      </div>
                      <p style={{ fontSize:13.5, color:'var(--text)', lineHeight:1.6, margin:0, whiteSpace:'pre-wrap', wordBreak:'break-word' }}>
                        <Linkify text={ann.body} />
                      </p>
                      <ReplyThread
                        replies={replies.filter(r => r.announcement_id === ann.id)}
                        onSend={async (t) => { await api.teacher.postReply(ann.id, t); await reloadAnns(true); }}
                      />
                    </div>
                  ))}
                </div>
              )}
            </Card>
            <Card>
              <h3 style={{ fontSize:15, fontWeight:600, color:'var(--navy)', marginBottom:14 }}>Needs Grading</h3>
              {pending.length === 0
                ? <div style={{ textAlign:'center', padding:20, color:'var(--muted)', fontSize:13 }}>All caught up</div>
                : pending.slice(0, 5).map(s => (
                    <div key={s.id} style={{ padding:'8px 0', borderBottom:'0.5px solid var(--line)', fontSize:13 }}>
                      <div style={{ fontWeight:500, color:'var(--navy)', display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                        <span>{s.work_title}</span>
                        {s.is_late && <span style={{ fontSize:10, color:'var(--danger)', fontWeight:800, border:'1px solid var(--danger)', padding:'1px 4px', borderRadius:4 }}>LATE</span>}
                      </div>
                      <div style={{ fontSize:12, color:'var(--faint)' }}>{s.student_name} · {toKigali(s.submitted_at)}</div>
                    </div>
                  ))
              }
              {pending.length > 0 && (
                <Btn size="sm" variant="secondary" style={{ width:'100%', marginTop:12 }} onClick={() => setActivePage('grading')}>
                  Go to Grading →
                </Btn>
              )}
            </Card>
          </div>

          {topFourModules.length > 0 && (
            <Card>
              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:12 }}>
                <h3 style={{ fontSize:15, fontWeight:600, color:'var(--navy)', margin:0 }}>My Classroom</h3>
                <button type="button" onClick={() => setActivePage('classroom')}
                  style={{ border:'none', background:'none', color:'var(--blue)', fontSize:12, fontWeight:600, cursor:'pointer', padding:0 }}>
                  View all ({modules.length}) →
                </button>
              </div>
              <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(200px, 1fr))', gap:10 }}>
                {topFourModules.map(m => {
                  const unread = moduleUnreadMap[m.id];
                  return (
                    <button
                      key={m.id}
                      type="button"
                      className="board-card"
                      onClick={() => onOpenClassroom && onOpenClassroom(m.id, unread ? 'grades' : 'stream')}
                    >
                      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', gap:6, marginBottom:4 }}>
                        <span style={{ fontSize:10, fontWeight:700, color:'var(--faint)', letterSpacing:'.05em' }}>{m.class_name}</span>
                        {unread ? (
                          <span className="gc-activity-tag">
                            <span className="gc-activity-dot" aria-hidden="true" />
                            {unread.total} new
                          </span>
                        ) : <Badge color="teal">{m.student_count} students</Badge>}
                      </div>
                      <div style={{ fontSize:13.5, fontWeight:600, color:'var(--navy)' }}>{m.name}</div>
                    </button>
                  );
                })}
              </div>
            </Card>
          )}
        </>
      )}
    </Page>
  );
}

// ── GRADING (global "To Review" board across all classes) ──────────────────────
export function TeacherGrading() {
  const { markAsSeen, refreshFeed } = useNotifications();
  const { toKigali } = useTime();
  const [year, setYear] = useState('');
  const [pendingOnly, setPendingOnly] = useState(false);
  const [view, setView] = useState('board'); // board | class | work
  const [selectedClassId, setSelectedClassId] = useState(null);
  const [selectedWorkId, setSelectedWorkId] = useState(null);
  const [limit, setLimit] = useState(300);

  const { data: summary, loading: summaryLoading, reload: reloadSummary } = useData(
    () => api.teacher.getGradingSummary(year), [year]
  );
  const { data: subData, loading, reload } = useData(
    () => selectedWorkId
      ? api.teacher.getSubmissions({ workItemId: selectedWorkId, year: year || undefined, limit })
      : Promise.resolve({ submissions: [] }),
    [selectedWorkId, year, limit]
  );

  const [gradeModal, setGradeModal] = useState(null);
  const [search, setSearch] = useState('');

  useEffect(() => { setView('board'); setSelectedClassId(null); setSelectedWorkId(null); }, [year]);
  useEffect(() => { setLimit(300); }, [selectedWorkId]);

  const classes   = useMemo(() => summary?.classes   || [], [summary]);
  const workItems = useMemo(() => summary?.workItems || [], [summary]);

  const workByClass = useMemo(() => {
    const map = new Map();
    workItems.forEach(w => {
      if (!map.has(w.class_id)) map.set(w.class_id, []);
      map.get(w.class_id).push(w);
    });
    return map;
  }, [workItems]);

  const toGradeByClass = useMemo(() => {
    const map = new Map();
    workItems.forEach(w => map.set(w.class_id, (map.get(w.class_id) || 0) + Number(w.to_grade || 0)));
    return map;
  }, [workItems]);

  const levelRows = useMemo(() => {
    const map = new Map();
    const q = search.trim().toLowerCase();
    classes.forEach(c => {
      if (pendingOnly && !(toGradeByClass.get(c.id) > 0)) return;
      if (q && !`${c.name} ${c.stream} ${c.level}`.toLowerCase().includes(q)) return;
      if (!map.has(c.level)) map.set(c.level, []);
      map.get(c.level).push(c);
    });
    return [...map.entries()].sort((a, b) => b[0] - a[0]);
  }, [classes, toGradeByClass, pendingOnly, search]);

  const selectedClass = classes.find(c => c.id === selectedClassId);
  const selectedWork  = workItems.find(w => w.id === selectedWorkId);
  const itemsFor = (classId) => workByClass.get(classId) || [];
  const classItems = itemsFor(selectedClassId);
  const subs = subData?.submissions || [];

  const moduleGroups = useMemo(() => {
    const map = new Map();
    classItems.forEach(w => {
      const key = w.module_name || 'Other';
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(w);
    });
    return [...map.entries()];
  }, [classItems]);

  const activeView = ((view === 'class' && selectedClass) || (view === 'work' && selectedWork)) ? view : 'board';

  const openClass = (id) => { setSelectedClassId(id); setSelectedWorkId(null); setView('class'); };
  const openWork  = (id) => { setSelectedWorkId(id); setView('work'); };
  const goBack = () => {
    if (activeView === 'work') { setSelectedWorkId(null); setView('class'); }
    else { setSelectedClassId(null); setView('board'); }
  };

  const renderRow = (s) => (
    <tr key={s.id} style={{ borderBottom:'0.5px solid var(--line)' }}>
      <td style={{ padding:'10px 12px' }}>
        <div style={{ fontWeight:500, color:'var(--navy)' }}>{s.student_name}</div>
        {s.duplicate_flag && <Badge color="red">Duplicate</Badge>}
        {s.file_name && <div style={{ fontSize:11, color:'var(--muted)' }}>File attached</div>}
      </td>
      <td style={{ padding:'10px 12px', color:'var(--muted)', whiteSpace:'nowrap' }}>
        <div>{toKigali(s.submitted_at)}</div>
        {s.is_late && <span style={{ fontSize:9, color:'var(--danger)', fontWeight:800, textTransform:'uppercase' }}>Late submission</span>}
      </td>
      <td style={{ padding:'10px 12px' }}>
        {s.graded_by === 'system' ? <Badge color="teal">Auto</Badge>
          : s.score !== null ? <Badge color="green">Graded</Badge>
          : <Badge color="amber">Pending</Badge>}
      </td>
      <td style={{ padding:'10px 12px' }}><ScoreChip score={s.score} maxScore={s.max_score} /></td>
      <td style={{ padding:'10px 12px' }}><TagChip tag={s.tag} /></td>
      <td style={{ padding:'10px 12px' }}>
        {s.graded_by !== 'system' && (
          <Btn size="sm" variant={s.score !== null ? 'ghost' : 'primary'} onClick={() => setGradeModal(s)}>
            {s.score !== null ? 'Edit' : 'Grade'}
          </Btn>
        )}
      </td>
    </tr>
  );

  const renderBoard = () => levelRows.length === 0 ? (
    <Empty message="No classes with modules assigned to you." />
  ) : (
    levelRows.map(([level, classesInLevel]) => (
      <section key={level} className="board-section">
        <h3 className="board-level">
          Level {level}
          <span className="board-level-badge">{classesInLevel.length} {classesInLevel.length === 1 ? 'class' : 'classes'}</span>
        </h3>
        <div className="board-grid">
          {classesInLevel.map(c => {
            const pending = toGradeByClass.get(c.id) || 0;
            const items   = itemsFor(c.id);
            const submitted = items.reduce((n, w) => n + Number(w.submitted || 0), 0);
            return (
              <button type="button" key={c.id} className="board-card" onClick={() => openClass(c.id)}>
                <div className="board-card-top">
                  <strong className="board-card-title">{c.stream}</strong>
                  <Badge color={pending ? 'amber' : 'green'}>{pending ? `${pending} to grade` : submitted ? 'All graded' : 'No submissions'}</Badge>
                </div>
                <div className="board-card-meta">{c.name} · {Number(c.student_count || 0)} students</div>
                <div className="board-card-stats">{items.length} assignments · {submitted} submitted</div>
              </button>
            );
          })}
        </div>
      </section>
    ))
  );

  const renderClass = () => (
    <>
      <div style={{ marginBottom:18 }}>
        <h3 style={{ fontSize:18, fontWeight:700, color:'var(--navy)', margin:0 }}>
          Level {selectedClass.level} · {selectedClass.stream}
        </h3>
        <p style={{ fontSize:13, color:'var(--muted)', marginTop:5 }}>
          {classItems.length} assignments you gave · {Number(selectedClass.student_count || 0)} students
        </p>
      </div>
      {moduleGroups.length === 0 ? <Empty message="No assignments in this class yet." /> : (
        moduleGroups.map(([moduleName, items]) => {
          const visible = items.filter(w => !pendingOnly || Number(w.to_grade) > 0);
          if (visible.length === 0) return null;
          return (
            <section key={moduleName} className="board-section">
              <h4 className="board-level">{moduleName}</h4>
              <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
                {visible.map(w => (
                  <button type="button" key={w.id} className="board-row" onClick={() => openWork(w.id)}>
                    <div style={{ minWidth:0 }}>
                      <div className="board-row-title">{w.title}</div>
                      <div className="board-row-meta">
                        {w.type} · {Number(w.submitted || 0)} submitted · {Number(w.auto_graded || 0)} auto-graded
                      </div>
                    </div>
                    <Badge color={Number(w.to_grade) > 0 ? 'amber' : 'green'}>
                      {Number(w.to_grade) > 0 ? `${Number(w.to_grade)} to grade` : 'Done'}
                    </Badge>
                  </button>
                ))}
              </div>
            </section>
          );
        })
      )}
    </>
  );

  const renderWork = () => (
    <>
      <Card padding="14px 16px" style={{ marginBottom:14 }}>
        <div style={{ fontSize:16, fontWeight:700, color:'var(--navy)' }}>{selectedWork.title}</div>
        <div style={{ fontSize:12, color:'var(--muted)', marginTop:5 }}>
          {selectedWork.module_name} · {selectedWork.type} · {Number(selectedWork.submitted || 0)} submitted
          · {Number(selectedWork.to_grade || 0)} to grade
        </div>
      </Card>
      {loading ? <Spinner /> : subs.length === 0 ? <Empty message="No submissions for this assignment." /> : (
        <div className="table-scroll">
          <table style={{ width:'100%', borderCollapse:'collapse', fontSize:13 }}>
            <thead>
              <tr style={{ background:'var(--surface-2)' }}>
                {['Student', 'Submitted', 'Status', 'Score', 'Tag', 'Action'].map(h => (
                  <th key={h} style={{ padding:'10px 12px', textAlign:'left', fontWeight:600, color:'var(--muted)', borderBottom:'1px solid var(--line)', fontSize:12, whiteSpace:'nowrap' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>{subs.map(renderRow)}</tbody>
          </table>
        </div>
      )}
      {subData?.hasMore && !loading && (
        <Btn variant="ghost" style={{ width:'100%', marginTop:12 }} onClick={() => setLimit(l => Math.min(l + 300, 1000))}>Show more</Btn>
      )}
    </>
  );

  return (
    <Page>
      <SectionHeader title="Grading" subtitle="Choose a class, then an assignment to grade"
        action={<div style={{ width:220 }}><YearSelect value={year} onChange={setYear} /></div>} />
      <div className="board-toolbar">
        {activeView === 'board' && <SearchBox value={search} onChange={setSearch} placeholder="Search classes…" />}
        <label className="board-checkbox">
          <input type="checkbox" checked={pendingOnly} onChange={e => setPendingOnly(e.target.checked)} />
          Pending only
        </label>
        {activeView !== 'board' && <Btn size="sm" variant="ghost" onClick={goBack}>← Back</Btn>}
      </div>

      {summaryLoading ? <Spinner />
        : activeView === 'class' ? renderClass()
        : activeView === 'work' ? renderWork()
        : renderBoard()}

      {gradeModal && (
        <GradeSubmissionModal
          submission={gradeModal}
          onClose={() => setGradeModal(null)}
          onGraded={() => {
            markAsSeen(`sub-${gradeModal.id}`);
            setGradeModal(null);
            reload(); reloadSummary(); refreshFeed();
          }}
        />
      )}
    </Page>
  );
}

// ── REPORTS ────────────────────────────────────────────────────────────────────
export function TeacherReports() {
  const { data: modData } = useData(api.teacher.getModules);
  const modules = modData?.modules || [];
  const [selectedModule, setSelectedModule] = useState('');
  useEffect(() => { if (modules.length > 0 && !selectedModule) setSelectedModule(modules[0].id); }, [modules]); // eslint-disable-line

  const [year, setYear] = useState('');
  const [exporting, setExporting] = useState(false);
  const { data, loading } = useData(
    () => selectedModule ? api.teacher.getReport(selectedModule, year) : Promise.resolve(null),
    [selectedModule, year]
  );
  const doExport = async () => { setExporting(true); try { await api.teacher.exportReport(selectedModule, year); } catch (e) { alert(e.message); } finally { setExporting(false); } };

  const students   = data?.students   || [];
  const workItems  = data?.workItems  || [];
  const subs       = data?.submissions || [];

  const getSub = (studentId, wiId) => subs.find(s => s.student_id === studentId && s.work_item_id === wiId);

  return (
    <Page>
      <SectionHeader title="Reports & Performance" subtitle="Track student scores per assessment"
        action={selectedModule ? <Btn variant="secondary" onClick={doExport} loading={exporting}>⬇ Export CSV (Excel)</Btn> : null} />
      <div style={{ marginBottom:20 }}>
        <Select label="Select Module" value={selectedModule} onChange={e => setSelectedModule(e.target.value)}
          options={modules.map(m => ({ value:m.id, label:`${m.class_name} · ${m.name}` }))}
        />
      </div>
      <YearSelect value={year} onChange={setYear} />

      {loading ? <Spinner /> : !selectedModule ? null : (
        <>
          <Card style={{ marginBottom:20 }}>
            <h3 style={{ fontSize:15, fontWeight:600, color:'var(--navy)', marginBottom:14 }}>Performance Table</h3>
            {workItems.length === 0 ? <Empty message="No work items in this module." /> : (
              <div className="table-scroll">
                <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12 }}>
                  <thead>
                    <tr style={{ background:'var(--blue-soft)' }}>
                      <th style={{ padding:'10px 12px', textAlign:'left', fontWeight:600, color:'var(--muted)', borderBottom:'1px solid var(--line)', whiteSpace:'nowrap' }}>Student</th>
                      {workItems.map(wi => (
                        <th key={wi.id} style={{ padding:'10px 12px', textAlign:'center', fontWeight:600, color:'var(--muted)', borderBottom:'1px solid var(--line)', whiteSpace:'nowrap' }}>
                          <div style={{ fontSize:11 }}>{wi.title}</div>
                          <div style={{ fontSize:10, color:'var(--faint)', fontWeight:400 }}>{wi.type} / {wi.max_score}</div>
                        </th>
                      ))}
                      <th style={{ padding:'10px 12px', textAlign:'center', fontWeight:600, color:'var(--muted)', borderBottom:'1px solid var(--line)' }}>Avg%</th>
                    </tr>
                  </thead>
                  <tbody>
                    {students.map(st => {
                      const scores = workItems.map(wi => { const s = getSub(st.id, wi.id); return s?.score != null ? s.score / s.max_score : null; });
                      const graded = scores.filter(s => s !== null);
                      const avg    = graded.length > 0 ? (graded.reduce((a, b) => a + b, 0) / graded.length * 100).toFixed(0) : null;
                      return (
                        <tr key={st.id} style={{ borderBottom:'0.5px solid var(--line)' }}>
                          <td style={{ padding:'10px 12px', fontWeight:500, color:'var(--navy)', whiteSpace:'nowrap' }}>{st.name}</td>
                          {workItems.map(wi => {
                            const s = getSub(st.id, wi.id);
                            return (
                              <td key={wi.id} style={{ padding:'10px 12px', textAlign:'center' }}>
                                {s ? <ScoreChip score={s.score} maxScore={s.max_score} /> : <Badge color="gray">—</Badge>}
                              </td>
                            );
                          })}
                          <td style={{ padding:'10px 12px', textAlign:'center', fontWeight:700, color:'var(--blue)', fontSize:13 }}>{avg ?? '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <h3 style={{ fontSize:15, fontWeight:600, color:'var(--navy)', marginBottom:12 }}>Submission Tracking</h3>
          {workItems.map(wi => {
            const submitted = students.filter(st => getSub(st.id, wi.id));
            const missing   = students.filter(st => !getSub(st.id, wi.id));
            return (
              <Card key={wi.id} style={{ marginBottom:12 }} padding="14px 16px">
                <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:8 }}>
                  <span style={{ fontSize:14, fontWeight:600, color:'var(--navy)' }}>{wi.title}</span>
                  <div style={{ display:'flex', gap:8 }}>
                    <Badge color="green">✓ {submitted.length} submitted</Badge>
                    <Badge color="red">✗ {missing.length} missing</Badge>
                  </div>
                </div>
                {missing.length > 0 && (
                  <div style={{ display:'flex', flexWrap:'wrap', gap:6 }}>
                    {missing.map(s => (
                      <span key={s.id} style={{ fontSize:12, padding:'3px 9px', background:'var(--tint-red)', borderRadius:12, color:'var(--danger)', border:'0.5px solid var(--danger-line)' }}>
                        {s.name}
                      </span>
                    ))}
                  </div>
                )}
              </Card>
            );
          })}
        </>
      )}
    </Page>
  );
}

// ── CHANGE PASSWORD ────────────────────────────────────────────────────────────
export function ChangePassword({ forced = false }) {
  const { changePassword, logout } = useAuth();
  const [form, setForm] = useState({ currentPassword:'', newPassword:'', confirm:'' });
  const [err,  setErr]  = useState('');
  const [ok,   setOk]   = useState('');
  const [loading, setLoading] = useState(false);

  const handle = async (e) => {
    e.preventDefault(); setErr(''); setOk('');
    if (form.newPassword !== form.confirm) return setErr('New passwords do not match.');
    if (form.newPassword.length < 8) return setErr('New password must be at least 8 characters.');
    if (!/[A-Za-z]/.test(form.newPassword) || !/\d/.test(form.newPassword)) return setErr('New password needs at least one letter and one number.');
    setLoading(true);
    try { await changePassword(form.currentPassword, form.newPassword); setOk('Password updated successfully.'); setForm({ currentPassword:'', newPassword:'', confirm:'' }); }
    catch (e) { setErr(e.message); }
    finally { setLoading(false); }
  };

  return (
    <Page style={{ maxWidth:440 }}>
      <SectionHeader title={forced ? 'Choose your own password' : 'Change Password'}
        subtitle={forced ? 'You are using a temporary password. Please choose a new one to continue.' : 'At least 8 characters, with a letter and a number.'} />
      <Card>
        <Notice tone="ok">{ok}</Notice>
        <ErrorMsg message={err} />
        <form onSubmit={handle}>
          <Input label={forced ? 'Temporary password (the one you just used)' : 'Current Password'} type="password" autoComplete="current-password" value={form.currentPassword} onChange={e => setForm(f => ({ ...f, currentPassword:e.target.value }))} required />
          <Input label="New Password" type="password" autoComplete="new-password" value={form.newPassword} onChange={e => setForm(f => ({ ...f, newPassword:e.target.value }))} required />
          <Input label="Confirm New Password" type="password" autoComplete="new-password" value={form.confirm} onChange={e => setForm(f => ({ ...f, confirm:e.target.value }))} required />
          <Btn type="submit" loading={loading} style={{ width:'100%' }}>Update Password</Btn>
        </form>
        {forced && <div style={{ textAlign:'center', marginTop:14 }}>
          <button onClick={logout} style={{ background:'none', border:'none', color:'var(--muted)', cursor:'pointer', fontSize:13, padding:8 }}>Sign out</button>
        </div>}
      </Card>
    </Page>
  );
}
