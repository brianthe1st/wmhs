import React, { useState, useEffect, useMemo } from 'react';
import { api } from '../../utils/api';
import { useAuth } from '../../context/AuthContext';
import { useNotifications } from '../../context/NotificationContext';
import { useTime } from '../../context/TimeContext';
import {
  Page, Card, Btn, Badge, SectionHeader, Empty,
  ErrorMsg, Spinner, ScoreChip, TagChip, FileIcon, Linkify
} from '../shared/UI';
import { useData } from '../shared/Common';
import { getModuleInteractions } from '../shared/ClassroomPage';
import { Countdown, WorkModal } from '../shared/WorkModals';

// ── DASHBOARD ──────────────────────────────────────────────────────────────────
export function StudentDashboard({ setActivePage, onOpenClassroom }) {
  const { currentUser } = useAuth();
  const { now, toKigali } = useTime();
  const { moduleUnreadMap } = useNotifications();
  const { data: modData }                       = useData(api.student.getModules);
  const { data: wiData,  loading, reload: reloadWI } = useData(api.student.getWorkItems);
  const { data: subData, reload: reloadSubs }   = useData(api.student.getSubmissions);
  const { data: annData, reload: reloadAnns }   = useData(api.student.getAnnouncements);
  const { data: matData, reload: reloadMats }   = useData(api.student.getMaterials);

  const modules   = useMemo(() => modData?.modules       || [], [modData]);
  const classInfo = modData?.classInfo || null;
  const workItems = useMemo(() => wiData?.workItems      || [], [wiData]);
  const subs      = useMemo(() => subData?.submissions   || [], [subData]);
  const anns      = useMemo(() => annData?.announcements || [], [annData]);
  const mats      = useMemo(() => matData?.materials     || [], [matData]);

  // Light polling: once a minute, and only while this tab is visible.
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.hidden) return;
      reloadWI(true);
      reloadAnns(true);
      reloadMats(true);
      reloadSubs(true);
    }, 60000);
    return () => clearInterval(timer);
  }, [reloadWI, reloadAnns, reloadMats, reloadSubs]);

  const allPending = workItems.filter(wi => !subs.some(s => s.work_item_id === wi.id));
  const pending    = allPending.filter(wi => !wi.deadline || new Date(wi.deadline) >= now());
  const missed     = allPending.filter(wi => wi.deadline && new Date(wi.deadline) < now());
  const submitted  = workItems.filter(wi =>  subs.some(s => s.work_item_id === wi.id));

  // Show only the 4 most relevant modules: prioritize unread teacher updates,
  // then recent teacher changes/posts, then modules the student recently interacted with.
  const topFourModules = useMemo(() => {
    const recentOpens = getModuleInteractions(currentUser?.id);
    const toMs = (iso) => (iso ? new Date(iso).getTime() || 0 : 0);

    const teacherActivity = new Map();
    const bump = (map, modId, ts) => {
      if (!modId || !ts) return;
      if (ts > (map.get(modId) || 0)) map.set(modId, ts);
    };
    workItems.forEach(w => bump(teacherActivity, w.module_id, toMs(w.created_at)));
    mats.forEach(m => bump(teacherActivity, m.module_id, toMs(m.uploaded_at)));
    anns.forEach(a => bump(teacherActivity, a.module_id, toMs(a.created_at)));

    const userInteraction = new Map();
    subs.forEach(s => bump(userInteraction, s.module_id, toMs(s.submitted_at)));
    Object.entries(recentOpens).forEach(([modId, ts]) => bump(userInteraction, modId, Number(ts) || 0));

    return [...modules]
      .sort((a, b) => {
        const unreadA = moduleUnreadMap[a.id]?.total || 0;
        const unreadB = moduleUnreadMap[b.id]?.total || 0;
        if ((unreadB > 0) !== (unreadA > 0)) return unreadB > 0 ? 1 : -1;
        const scoreA = Math.max(teacherActivity.get(a.id) || 0, userInteraction.get(a.id) || 0);
        const scoreB = Math.max(teacherActivity.get(b.id) || 0, userInteraction.get(b.id) || 0);
        if (scoreB !== scoreA) return scoreB - scoreA;
        return 0;
      })
      .slice(0, 4);
  }, [modules, workItems, mats, anns, subs, currentUser?.id, moduleUnreadMap]);

  return (
    <Page>
      <SectionHeader
        title={`Hello, ${currentUser.name.split(' ')[0]}`}
        subtitle={classInfo ? `${classInfo.name} · ${classInfo.programme}` : 'Your school portal'}
      />
      {loading ? <Spinner /> : (
        <>
          <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(180px, 1fr))', gap:14, marginBottom:24 }}>
            <div style={{ background:'var(--tint-amber)', borderRadius:10, padding:'14px 18px' }}>
              <div style={{ fontSize:12, color:'var(--muted)', marginBottom:4, fontWeight:500 }}>Pending Work</div>
              <div style={{ fontSize:26, fontWeight:700, color:'var(--warning)' }}>{pending.length}</div>
            </div>
            <div style={{ background:'var(--tint-red)', borderRadius:10, padding:'14px 18px' }}>
              <div style={{ fontSize:12, color:'var(--muted)', marginBottom:4, fontWeight:500 }}>Missed</div>
              <div style={{ fontSize:26, fontWeight:700, color:'var(--danger)' }}>{missed.length}</div>
            </div>
            <div style={{ background:'var(--tint-green)', borderRadius:10, padding:'14px 18px' }}>
              <div style={{ fontSize:12, color:'var(--muted)', marginBottom:4, fontWeight:500 }}>Submitted</div>
              <div style={{ fontSize:26, fontWeight:700, color:'var(--success)' }}>{submitted.length}</div>
            </div>
            <div style={{ background:'var(--tint-blue)', borderRadius:10, padding:'14px 18px' }}>
              <div style={{ fontSize:12, color:'var(--muted)', marginBottom:4, fontWeight:500 }}>Modules</div>
              <div style={{ fontSize:26, fontWeight:700, color:'var(--blue-dark)' }}>{modules.length}</div>
            </div>
          </div>

          <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(320px, 1fr))', gap:20, marginBottom:20 }}>
            <Card>
              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:14 }}>
                <h3 style={{ fontSize:15, fontWeight:600, color:'var(--navy)', margin:0 }}>Latest Announcements</h3>
                {anns.length > 0 && (
                  <button type="button" onClick={() => setActivePage('announcements')}
                    style={{ border:'none', background:'none', color:'var(--blue)', fontSize:12, fontWeight:600, cursor:'pointer', padding:0 }}>
                    View all →
                  </button>
                )}
              </div>
              {anns.length === 0 ? <Empty message="No announcements." /> : (
                anns.slice(0, 3).map(ann => (
                  <div key={ann.id} style={{ padding:'9px 0', borderBottom:'0.5px solid var(--line)' }}>
                    <div style={{ display:'flex', alignItems:'center', gap:6, marginBottom:4, flexWrap:'wrap' }}>
                      <Badge color={ann.poster_role === 'admin' ? 'red' : 'green'}>
                        {ann.poster_role === 'admin' ? '🏫 Admin' : `📚 ${ann.module_name || 'Teacher'}`}
                      </Badge>
                      <div style={{ fontSize:11, color:'var(--faint)' }}>{toKigali(ann.created_at)}</div>
                    </div>
                    <p style={{ fontSize:13, color:'var(--text)', margin:0, lineHeight:1.5,
                      display:'-webkit-box', WebkitLineClamp:2, WebkitBoxOrient:'vertical', overflow:'hidden' }}>
                      <Linkify text={ann.body} />
                    </p>
                  </div>
                ))
              )}
            </Card>
            <Card>
              <h3 style={{ fontSize:15, fontWeight:600, color:'var(--navy)', marginBottom:14 }}>Pending Work</h3>
              {pending.length === 0
                ? <div style={{ textAlign:'center', padding:20, color:'var(--muted)', fontSize:13 }}>All work done</div>
                : <>
                    {pending.slice(0, 5).map(wi => (
                      <div key={wi.id} style={{ padding:'9px 0', borderBottom:'0.5px solid var(--line)', position:'relative' }}>
                        <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', gap:8 }}>
                          <div style={{ minWidth:0 }}>
                            <div style={{ fontSize:13, fontWeight:500, color:'var(--navy)' }}>{wi.title}</div>
                            <div style={{ fontSize:12, color:'var(--faint)' }}>{wi.module_name} · {wi.deadline ? `Due ${toKigali(wi.deadline)}` : 'No deadline'}</div>
                          </div>
                          <Badge color="blue">Assignment</Badge>
                        </div>
                      </div>
                    ))}
                    <Btn size="sm" variant="secondary" style={{ width:'100%', marginTop:10 }} onClick={() => setActivePage('mywork')}>View All →</Btn>
                  </>
              }
            </Card>
          </div>

          {topFourModules.length > 0 && (
            <Card>
              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', gap:10, marginBottom:12 }}>
                <h3 style={{ fontSize:15, fontWeight:600, color:'var(--navy)', margin:0 }}>
                  My Classroom {classInfo ? `· ${classInfo.name}` : ''}
                </h3>
                <button type="button" onClick={() => setActivePage('classroom')}
                  style={{ border:'none', background:'none', color:'var(--blue)', fontSize:12, fontWeight:600, cursor:'pointer', padding:0 }}>
                  View all ({modules.length}) →
                </button>
              </div>
              <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(200px, 1fr))', gap:10 }}>
                {topFourModules.map(m => {
                  const modPending = allPending.filter(w => w.module_id === m.id).length;
                  const unread = moduleUnreadMap[m.id];
                  return (
                    <button key={m.id} type="button" className="board-card" onClick={() => onOpenClassroom && onOpenClassroom(m.id, unread?.latestKind === 'material' ? 'materials' : unread?.latestKind === 'assignment' ? 'classwork' : 'stream')}>
                      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', gap:6, marginBottom:4 }}>
                        <span style={{ fontSize:10, fontWeight:700, color:'var(--faint)', letterSpacing:'.05em' }}>{m.code || m.class_name}</span>
                        {unread ? (
                          <span className="gc-activity-tag">
                            <span className="gc-activity-dot" aria-hidden="true" />
                            {unread.total} new
                          </span>
                        ) : modPending > 0 ? <Badge color="amber">{modPending} due</Badge> : null}
                      </div>
                      <div style={{ fontSize:13.5, fontWeight:600, color:'var(--navy)', marginBottom:3 }}>{m.name}</div>
                      <div style={{ fontSize:11.5, color:'var(--muted)' }}>{m.teacher_name}</div>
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

// ── MY WORK ────────────────────────────────────────────────────────────────────
export function StudentMyWork() {
  const { markMultipleAsSeen } = useNotifications();
  const { now, toKigali } = useTime();
  const { data: wiData, loading, reload: reloadWork } = useData(api.student.getWorkItems);
  const { data: subData, reload: reloadSubs } = useData(api.student.getSubmissions);
  const [doWork,   setDoWork]       = useState(null);
  const [filter,   setFilter]       = useState('all');

  const workItems = useMemo(() => wiData?.workItems    || [], [wiData]);
  const subs      = useMemo(() => subData?.submissions || [], [subData]);

  useEffect(() => {
    if (wiData) {
      markMultipleAsSeen(workItems.map(wi => `work-${wi.id}`));
    }
  }, [wiData, workItems, markMultipleAsSeen]);

  const getSub = (wiId) => subs.find(s => s.work_item_id === wiId);

  const isBeforeOpen = (wi) => Boolean(wi.open_at && new Date(wi.open_at) > now());
  const isExpired = (wi) => {
    const t = now();
    if (wi.close_at && new Date(wi.close_at) <= t) return true;
    if (wi.attempt_expires_at && new Date(wi.attempt_expires_at) <= t) return true;
    return false;
  };
  const isAvailable = (wi) => !isBeforeOpen(wi) && !isExpired(wi);
  const isPast = (wi) => Boolean(
    (wi.deadline && new Date(wi.deadline) < now()) ||
    (wi.reopen_marks_late && Number(wi.reopen_count || 0) > 0)
  );

  const filtered = workItems.filter(wi => {
    const sub  = getSub(wi.id);
    const past = isPast(wi);
    if (filter === 'pending')   return !sub && !past;
    if (filter === 'missed')    return !sub && past;
    if (filter === 'submitted') return !!sub;
    return true;
  }).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

  return (
    <Page>
      <ErrorMsg message={wiData?.error || subData?.error} />
      <SectionHeader title="My Work" subtitle="Assignments across all your modules" />
      <div style={{ display:'flex', gap:8, marginBottom:20, flexWrap:'wrap' }}>
        {['all', 'pending', 'missed', 'submitted'].map(f => (
          <button key={f} onClick={() => setFilter(f)}
            style={{ padding:'6px 14px', border:'none', borderRadius:20, cursor:'pointer', fontSize:13,
              background:filter === f ? 'var(--blue)' : 'var(--line)', color:filter === f ? 'var(--on-primary)' : 'var(--muted)', fontWeight:filter === f ? 600 : 400 }}>
            {f.charAt(0).toUpperCase() + f.slice(1)}
          </button>
        ))}
      </div>
      {loading ? <Spinner /> : filtered.length === 0 ? <Empty message="No work items." /> : (
        <div style={{ display:'flex', flexDirection:'column', gap:12 }}>
          {filtered.map(wi => {
            const sub        = getSub(wi.id);
            const beforeOpen = isBeforeOpen(wi);
            const expired    = isExpired(wi);
            const available  = isAvailable(wi);
            const past       = isPast(wi);
            const canResumeExpired = !sub && !beforeOpen && expired && Boolean(wi.attempt_started_at);
            return (
              <Card key={wi.id} padding="14px 18px">
                <div style={{ display:'flex', alignItems:'flex-start', justifyContent:'space-between', gap:10, flexWrap:'wrap' }}>
                  <div style={{ flex:'1 1 220px', minWidth:0 }}>
                    <div style={{ display:'flex', gap:6, marginBottom:6, flexWrap:'wrap' }}>
                      <Badge color="blue">Assignment</Badge>
                      <Badge color="teal">{wi.module_name}</Badge>
                      {wi.duration_minutes && <Badge color="gray">⏱ {wi.duration_minutes} min</Badge>}
                      {wi.reopen_count > 0 && <Badge color="teal">Reopened ×{wi.reopen_count}</Badge>}
                      {sub ? <Badge color="green">✓ Submitted</Badge>
                        : beforeOpen ? <Badge color="amber">Not open yet</Badge>
                        : expired ? <Badge color="red">{wi.attempt_started_at ? 'Time expired · draft saved' : 'Closed'}</Badge>
                        : past ? <Badge color="red">Late window open</Badge>
                        : wi.attempt_started_at ? <Badge color="blue">In progress</Badge>
                        : <Badge color="amber">Pending</Badge>}
                    </div>
                    <h3 style={{ fontSize:15, fontWeight:600, color:'var(--navy)', margin:'0 0 4px' }}>{wi.title}</h3>
                    <p style={{ fontSize:12, color:'var(--muted)', margin:0 }}>
                      {wi.deadline ? `Due: ${toKigali(wi.deadline)}` : 'No deadline'}
                      {wi.open_at && ` · Opens: ${toKigali(wi.open_at)}`}
                      {wi.close_at && ` · Closes: ${toKigali(wi.close_at)}`}
                    </p>
                    {!sub && (wi.open_at || wi.close_at || wi.duration_minutes || wi.attempt_expires_at) && (
                      <Countdown workItem={wi} />
                    )}
                    {sub && (
                      <div style={{ marginTop:8, display:'flex', gap:8, alignItems:'center', flexWrap:'wrap' }}>
                        <ScoreChip score={sub.score} maxScore={sub.max_score} />
                        <TagChip tag={sub.tag} />
                        {sub.file_name && <span style={{ fontSize:12, color:'var(--muted)' }}>File: {sub.file_name}</span>}
                      </div>
                    )}
                    {sub && sub.feedback && (
                      <div style={{ marginTop:8, background:'var(--blue-soft)', border:'0.5px solid var(--line-strong)', borderRadius:8, padding:'8px 12px', fontSize:13, color:'var(--text)', whiteSpace:'pre-wrap' }}>
                        <b style={{ color:'var(--blue)' }}>Teacher feedback:</b> {sub.feedback}
                      </div>
                    )}
                  </div>
                  {!sub && available && (
                    <Btn onClick={() => setDoWork(wi)} variant={past ? 'danger' : 'primary'}>
                      {wi.attempt_started_at ? 'Continue & Submit' : (past ? 'Submit Late' : 'Start Work')}
                    </Btn>
                  )}
                  {canResumeExpired && (
                    <Btn size="sm" variant="secondary" onClick={() => setDoWork(wi)}>
                      Check Reopen / View Draft
                    </Btn>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
      {doWork ? <WorkModal workItem={doWork} onClose={() => { setDoWork(null); reloadWork(true); reloadSubs(true); }} /> : null}
    </Page>
  );
}

// ── ANNOUNCEMENTS ──────────────────────────────────────────────────────────────
export function StudentAnnouncements() {
  const { markMultipleAsSeen } = useNotifications();
  const { toKigali } = useTime();
  const { data, loading, reload } = useData(api.student.getAnnouncements);
  const announcements = useMemo(() => data?.announcements || [], [data]);

  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) reload(true); }, 30000);
    return () => clearInterval(timer);
  }, [reload]);

  useEffect(() => {
    if (data) {
      markMultipleAsSeen(announcements.map(ann => `ann-${ann.id}`));
    }
  }, [data, announcements, markMultipleAsSeen]);
  const allReplies    = data?.replies || [];
  const [replyText, setReplyText] = useState({});
  const [posting, setPosting]     = useState({});

  const getReplies = (annId) => allReplies.filter(r => r.announcement_id === annId);

  const handleReply = async (annId) => {
    if (!replyText[annId]?.trim()) return;
    setPosting(p => ({ ...p, [annId]: true }));
    try {
      await api.student.postReply(annId, replyText[annId].trim());
      setReplyText(r => ({ ...r, [annId]: '' }));
      reload();
    } catch (e) { alert(e.message); }
    finally { setPosting(p => ({ ...p, [annId]: false })); }
  };

  return (
    <Page>
      <SectionHeader title="Announcements" subtitle="School-wide and module announcements" />
      {loading ? <Spinner /> : announcements.length === 0 ? <Empty message="No announcements yet." /> : (
        <div style={{ display:'flex', flexDirection:'column', gap:14 }}>
          {announcements.map(ann => {
            const replies = getReplies(ann.id);
            return (
              <Card key={ann.id} padding="16px 18px">
                <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', marginBottom:8, gap:8, flexWrap:'wrap' }}>
                  <div style={{ display:'flex', gap:6, flexWrap:'wrap', alignItems:'center' }}>
                    <Badge color={ann.poster_role === 'admin' ? 'red' : 'green'}>
                      {ann.poster_role === 'admin' ? '🏫 School-wide (Admin)' : `📚 ${ann.module_name || 'Teacher'}`}
                    </Badge>
                    <span style={{ fontSize:12, color:'var(--faint)' }}>by {ann.poster_name}</span>
                  </div>
                  <span style={{ fontSize:12, color:'var(--faint)' }}>{toKigali(ann.created_at)}</span>
                </div>
                <p style={{ fontSize:14, color:'var(--text)', lineHeight:1.65, margin:'0 0 12px', whiteSpace:'pre-wrap', wordBreak:'break-word' }}>
                  <Linkify text={ann.body} />
                </p>
                {replies.length > 0 && (
                  <div style={{ paddingTop:10, borderTop:'0.5px solid var(--line)', marginBottom:10 }}>
                    {replies.map(r => (
                      <div key={r.id} style={{ fontSize:13, padding:'6px 10px', background:'var(--surface-2)', borderRadius:7, marginBottom:5, border:'0.5px solid var(--line)' }}>
                        <strong style={{ color:r.author_role === 'student' || !r.author_role ? 'var(--blue)' : 'var(--success)' }}>
                          {r.author_name || r.student_name}{r.author_role && r.author_role !== 'student' ? ` (${r.author_role})` : ''}
                        </strong>: <Linkify text={r.body} />
                        <span style={{ fontSize:11, color:'var(--faint)', marginLeft:8 }}>{toKigali(r.created_at)}</span>
                      </div>
                    ))}
                  </div>
                )}
                <div style={{ display:'flex', gap:8 }}>
                  <input value={replyText[ann.id] || ''} onChange={e => setReplyText(r => ({ ...r, [ann.id]: e.target.value }))}
                    placeholder="Reply to this announcement..."
                    onKeyDown={e => { if (e.key === 'Enter') handleReply(ann.id); }}
                    style={{ flex:1, padding:'7px 12px', borderRadius:8, border:'1.5px solid var(--line-strong)', background:'var(--surface)', color:'var(--text)', fontSize:13, outline:'none' }}
                    onFocus={e => e.target.style.borderColor = 'var(--blue)'}
                    onBlur={e => e.target.style.borderColor = 'var(--line-strong)'}
                  />
                  <Btn size="sm" onClick={() => handleReply(ann.id)} loading={posting[ann.id]}>Reply</Btn>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </Page>
  );
}

// ── RESULTS ────────────────────────────────────────────────────────────────────
export function StudentResults() {
  const { markMultipleAsSeen, getSeenIds } = useNotifications();
  const { toKigali } = useTime();
  const { data, loading } = useData(api.student.getResults);
  const results = useMemo(() => data?.results || [], [data]);

  useEffect(() => {
    if (data) {
      const gradedIds = results.filter(r => r.score !== null).map(r => `result-${r.id}`);
      markMultipleAsSeen(gradedIds);
    }
  }, [data, results, markMultipleAsSeen]);

  const years = useMemo(() => {
    const byYear = new Map();
    results.forEach(r => {
      const key = r.year_id || 'none';
      if (!byYear.has(key)) byYear.set(key, { name: r.year_name || 'Earlier work', mods: new Map() });
      const y = byYear.get(key);
      if (!y.mods.has(r.module_id)) y.mods.set(r.module_id, []);
      y.mods.get(r.module_id).push(r);
    });
    return [...byYear.values()];
  }, [results]);

  return (
    <Page>
      <SectionHeader title="My Results" subtitle="Your scores per year and subject"
        action={results.length > 0 ? <Btn variant="ghost" onClick={() => window.print()}>🖨 Print / save as PDF</Btn> : null} />
      {loading ? <Spinner /> : results.length === 0 ? <Empty message="No results yet. Submit some work first." /> : (
        years.map(year => (
          <div key={year.name} style={{ marginBottom:28 }}>
            <h2 style={{ fontSize:15, fontWeight:700, color:'var(--muted)', textTransform:'uppercase', letterSpacing:'.5px', margin:'0 0 10px' }}>
              Academic year {year.name}
            </h2>
            {[...year.mods.values()].map(items => {
              const graded = items.filter(x => x.score !== null);
              const avg = graded.length > 0 ? (graded.reduce((a, x) => a + (x.score / x.max_score), 0) / graded.length * 100).toFixed(0) : null;
              return (
                <Card key={items[0].module_id + year.name} style={{ marginBottom:14 }} padding="16px 20px">
                  <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:12, gap:10 }}>
                    <div style={{ minWidth:0 }}>
                      <h3 style={{ fontSize:16, fontWeight:700, color:'var(--blue-dark)', margin:0 }}>{items[0].module_name}</h3>
                      <p style={{ fontSize:12, color:'var(--muted)', margin:'2px 0 0' }}>{items[0].class_name} · {items[0].teacher_name}</p>
                    </div>
                    {avg !== null && (
                      <div style={{ textAlign:'right', flexShrink:0 }}>
                        <div style={{ fontSize:11, color:'var(--muted)', marginBottom:2 }}>Average</div>
                        <div style={{ fontSize:20, fontWeight:800, color:parseInt(avg, 10) >= 70 ? 'var(--success)' : parseInt(avg, 10) >= 50 ? 'var(--warning)' : 'var(--danger)' }}>{avg}%</div>
                      </div>
                    )}
                  </div>
                  <div className="table-scroll">
                    <table style={{ width:'100%', borderCollapse:'collapse', fontSize:13 }}>
                      <thead>
                        <tr style={{ background:'var(--surface-2)' }}>
                          {['Assessment', 'Type', 'Deadline', 'Score', 'Tag'].map(h => (
                            <th key={h} style={{ padding:'8px 10px', textAlign:'left', fontWeight:600, color:'var(--muted)', borderBottom:'1px solid var(--line-strong)', fontSize:11, whiteSpace:'nowrap' }}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {items.map(item => (
                          <React.Fragment key={item.id}>
                            <tr style={{ borderBottom: item.feedback ? 'none' : '0.5px solid var(--line)' }}>
                              <td style={{ padding:'9px 10px', fontWeight:500, color:'var(--navy)', whiteSpace:'nowrap' }}>
                                <div style={{ display:'flex', alignItems:'center', gap:6 }}>
                                  {item.title}
                                  {item.is_late && <Badge color="red">LATE</Badge>}
                                  {item.score !== null && !getSeenIds().includes(`result-${item.id}`) && (
                                    <span style={{ background:'var(--success)', color:'var(--on-primary)', fontSize:8, fontWeight:800, padding:'1px 4px', borderRadius:3 }}>NEW</span>
                                  )}
                                </div>
                              </td>
                              <td style={{ padding:'9px 10px' }}><Badge color="blue">Assignment</Badge></td>
                              <td style={{ padding:'9px 10px', color:'var(--muted)', fontSize:12, whiteSpace:'nowrap' }}>{item.deadline ? toKigali(item.deadline) : '—'}</td>
                              <td style={{ padding:'9px 10px' }}><ScoreChip score={item.score} maxScore={item.max_score} /></td>
                              <td style={{ padding:'9px 10px' }}><TagChip tag={item.tag} /></td>
                            </tr>
                            {(item.feedback || item.file_name) && (
                              <tr style={{ borderBottom:'0.5px solid var(--line)' }}>
                                <td colSpan={5} style={{ padding:'0 10px 10px' }}>
                                  {item.feedback && <div style={{ background:'var(--blue-soft)', border:'0.5px solid var(--line-strong)', borderRadius:8, padding:'8px 12px', fontSize:13, color:'var(--text)', whiteSpace:'pre-wrap' }}>
                                    <b style={{ color:'var(--blue)' }}>Feedback:</b> {item.feedback}</div>}
                                  {item.file_name && <div style={{ fontSize:12, color:'var(--muted)', marginTop:4 }}>
                                    <FileIcon type={item.file_type} /> {item.file_name}{' '}
                                    <button onClick={() => api.files.submission(item.id, item.file_name).catch(e => alert(e.message))}
                                      style={{ background:'none', border:'none', color:'var(--blue)', cursor:'pointer', fontSize:12, textDecoration:'underline' }}>download my file</button>
                                  </div>}
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Card>
              );
            })}
          </div>
        ))
      )}
    </Page>
  );
}

// ── CHANGE PASSWORD ────────────────────────────────────────────────────────────
export { ChangePassword } from '../teacher/TeacherPages';
