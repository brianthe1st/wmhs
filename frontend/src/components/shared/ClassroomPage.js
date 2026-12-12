import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../../utils/api';
import { useAuth } from '../../context/AuthContext';
import { useNotifications } from '../../context/NotificationContext';
import { useTime } from '../../context/TimeContext';
import { useData, ReplyThread, EditTextModal, YearSelect } from './Common';
import {
  Page, Card, Btn, Badge, Modal, Input, Textarea, Spinner, ErrorMsg, Empty,
  SectionHeader, SearchBox, FileIcon, Linkify, ScoreChip, TagChip, fmtBytes,
} from './UI';
import {
  Countdown, WorkModal, CreateWorkModal, EditWorkModal,
  ReopenWorkModal, ViewWorkModal, GradeSubmissionModal,
} from './WorkModals';

const NO_DATA = () => Promise.resolve({});

const BANNER_THEMES = [
  'linear-gradient(135deg, #155799 0%, #1d70b8 100%)',
  'linear-gradient(135deg, #0d6953 0%, #158f71 100%)',
  'linear-gradient(135deg, #0369a1 0%, #0284c7 100%)',
  'linear-gradient(135deg, #162e4d 0%, #244a7a 100%)',
  'linear-gradient(135deg, #334155 0%, #475569 100%)',
  'linear-gradient(135deg, #166534 0%, #15803d 100%)',
];

export function bannerFor(seed) {
  const s = String(seed || '');
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return BANNER_THEMES[h % BANNER_THEMES.length];
}

const initialsOf = (name) =>
  String(name || '?').split(' ').filter(Boolean).map(n => n[0]).join('').slice(0, 2).toUpperCase();

const INTERACTION_KEY = (userId) => `wmhs_recent_modules_${userId || 'anon'}`;

export function getModuleInteractions(userId) {
  try {
    return JSON.parse(localStorage.getItem(INTERACTION_KEY(userId)) || '{}') || {};
  } catch { return {}; }
}

export function recordModuleInteraction(userId, moduleId) {
  if (!userId || !moduleId) return;
  try {
    const map = getModuleInteractions(userId);
    map[moduleId] = Date.now();
    localStorage.setItem(INTERACTION_KEY(userId), JSON.stringify(map));
  } catch { /* storage unavailable */ }
}

const typeLabel = () => 'Assignment';

// ── MY CLASSROOM HUB (Google Classroom-style grid of modules inside a class) ───
export function MyClassroomsPage({ selectedModuleId, setSelectedModuleId, initialTab = 'stream' }) {
  const { currentUser } = useAuth();
  const { moduleUnreadMap } = useNotifications();
  const { now, toKigali } = useTime();
  const isStudent = currentUser.role === 'student';
  const isTeacher = currentUser.role === 'teacher';

  const { data: modData, loading, error } = useData(
    isStudent ? api.student.getModules : api.teacher.getModules
  );
  const { data: wiData }  = useData(isStudent ? api.student.getWorkItems : api.teacher.getWorkItems);
  const { data: subData } = useData(isStudent ? api.student.getSubmissions : NO_DATA);
  const { data: sumData } = useData(isTeacher ? api.teacher.getGradingSummary : NO_DATA);
  const { data: matData } = useData(isStudent ? api.student.getMaterials : api.teacher.getMaterials);

  const [classFilter, setClassFilter] = useState('all');
  const [search, setSearch] = useState('');

  const modules   = useMemo(() => modData?.modules || [], [modData]);
  const classInfo = modData?.classInfo || null;
  const workItems = useMemo(() => wiData?.workItems || [], [wiData]);
  const subs      = useMemo(() => subData?.submissions || [], [subData]);
  const summaryWI = useMemo(() => sumData?.workItems || [], [sumData]);
  const materials = useMemo(() => matData?.materials || [], [matData]);

  const submittedIds = useMemo(() => new Set(subs.map(s => s.work_item_id)), [subs]);

  const classOptions = useMemo(() => {
    const map = new Map();
    modules.forEach(m => {
      if (!map.has(m.class_id)) {
        map.set(m.class_id, { id: m.class_id, name: m.class_name, level: m.level, stream: m.stream, programme: m.programme });
      }
    });
    return [...map.values()].sort((a, b) => (a.level ?? 0) - (b.level ?? 0) || String(a.name).localeCompare(String(b.name)));
  }, [modules]);

  const filteredModules = useMemo(() => {
    const q = search.trim().toLowerCase();
    return modules.filter(m => {
      if (isTeacher && classFilter !== 'all' && m.class_id !== classFilter) return false;
      if (q && !`${m.name} ${m.code || ''} ${m.class_name || ''} ${m.teacher_name || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [modules, isTeacher, classFilter, search]);

  const groupedByClass = useMemo(() => {
    const map = new Map();
    filteredModules.forEach(m => {
      const key = m.class_id || m.class_name || 'class';
      if (!map.has(key)) {
        map.set(key, {
          id: m.class_id,
          name: m.class_name,
          level: m.level,
          programme: m.programme,
          modules: [],
        });
      }
      map.get(key).modules.push(m);
    });
    return [...map.values()];
  }, [filteredModules]);

  if (selectedModuleId) {
    return (
      <ClassroomPage
        moduleId={selectedModuleId}
        initialTab={initialTab}
        onBack={() => setSelectedModuleId(null)}
      />
    );
  }

  const renderCard = (m) => {
    const modWork = workItems.filter(w => w.module_id === m.id);
    const modMats = materials.filter(x => x.module_id === m.id);
    const unreadInfo = moduleUnreadMap[m.id];

    let statusPill = null;
    let previewItems = [];

    if (isStudent) {
      const pending = modWork
        .filter(w => !submittedIds.has(w.id))
        .sort((a, b) => {
          if (a.deadline && b.deadline) return new Date(a.deadline) - new Date(b.deadline);
          if (a.deadline) return -1;
          if (b.deadline) return 1;
          return new Date(b.created_at) - new Date(a.created_at);
        });
      const overdue = pending.filter(w => w.deadline && new Date(w.deadline) < now()).length;
      if (overdue > 0) statusPill = <Badge color="red">{overdue} past due</Badge>;
      else if (pending.length > 0) statusPill = <Badge color="amber">{pending.length} to do</Badge>;
      else if (modWork.length > 0) statusPill = <Badge color="green">All caught up</Badge>;
      previewItems = pending.slice(0, 2);
    } else {
      const modSum = summaryWI.filter(w => w.module_id === m.id);
      const toGrade = modSum.reduce((n, w) => n + Number(w.to_grade || 0), 0);
      if (toGrade > 0) statusPill = <Badge color="amber">{toGrade} to grade</Badge>;
      previewItems = modWork.slice(0, 2);
    }

    const teacherDisplay = m.teacher_name || currentUser.name;

    return (
      <div
        role="button"
        tabIndex={0}
        key={m.id}
        className="gc-card"
        onClick={() => setSelectedModuleId(m.id)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setSelectedModuleId(m.id);
          }
        }}
      >
        <div className="gc-card-banner" style={{ background: bannerFor(m.id) }}>
          <div className="gc-card-banner-top">
            <span className="gc-card-class">{m.class_name}</span>
            {m.code && <span className="gc-card-code">{m.code}</span>}
          </div>
          <h3 className="gc-card-title">{m.name}</h3>
          <div className="gc-card-sub">
            {isStudent ? teacherDisplay : `${m.student_count ?? 0} students`}
          </div>
          <div className="gc-card-avatar" title={teacherDisplay}>
            {initialsOf(teacherDisplay)}
          </div>
        </div>

        <div className="gc-card-body">
          {statusPill && <div style={{ marginBottom: 8 }}>{statusPill}</div>}
          {previewItems.length > 0 ? (
            <div className="gc-card-upcoming">
              {previewItems.map(w => (
                <div key={w.id} className="gc-card-upcoming-item">
                  <span className="gc-card-upcoming-title">{w.title}</span>
                  <span className="gc-card-upcoming-due">
                    {w.deadline ? `Due ${toKigali(w.deadline)}` : typeLabel(w)}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="gc-card-empty">
              {isStudent ? 'No pending work right now' : 'Click to post in Stream or Classwork'}
            </div>
          )}
        </div>

        <div className="gc-card-footer">
          <span>
            {unreadInfo ? (
              <span className="gc-activity-tag">
                <span className="gc-activity-dot" aria-hidden="true" />
                {unreadInfo.total} new
              </span>
            ) : (
              `${modWork.length} classwork · ${modMats.length} materials`
            )}
          </span>
          <span className="gc-card-open">Open →</span>
        </div>
      </div>
    );
  };

  const subtitle = isStudent
    ? (classInfo
        ? `${classInfo.name} · ${classInfo.programme} · ${modules.length} ${modules.length === 1 ? 'module' : 'modules'} in your class`
        : 'All modules inside your class')
    : `${modules.length} ${modules.length === 1 ? 'module' : 'modules'} across ${classOptions.length} ${classOptions.length === 1 ? 'class' : 'classes'}`;

  return (
    <Page>
      <SectionHeader title="My Classroom" subtitle={subtitle} />
      <ErrorMsg message={error} />

      {(modules.length > 3 || (isTeacher && classOptions.length > 1)) && (
        <div className="board-toolbar">
          {modules.length > 3 && (
            <SearchBox value={search} onChange={setSearch} placeholder="Search modules…" />
          )}
          {isTeacher && classOptions.length > 1 && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`gc-filter-pill${classFilter === 'all' ? ' active' : ''}`}
                onClick={() => setClassFilter('all')}
              >
                All classes
              </button>
              {classOptions.map(c => (
                <button
                  type="button"
                  key={c.id}
                  className={`gc-filter-pill${classFilter === c.id ? ' active' : ''}`}
                  onClick={() => setClassFilter(c.id)}
                >
                  {c.name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {loading ? <Spinner /> : filteredModules.length === 0 ? (
        <Empty message={modules.length === 0
          ? (isStudent ? 'No modules found in your class yet.' : 'No modules assigned yet. Ask admin to assign you.')
          : 'No modules match your filter.'} />
      ) : isTeacher && classFilter === 'all' && groupedByClass.length > 1 ? (
        groupedByClass.map(group => (
          <section key={group.id} className="board-section">
            <div className="gc-class-heading">
              <h3>{group.name}</h3>
              <span>Level {group.level} · {group.programme}</span>
              <span className="board-level-badge">{group.modules.length} {group.modules.length === 1 ? 'module' : 'modules'}</span>
            </div>
            <div className="gc-grid">
              {group.modules.map(renderCard)}
            </div>
          </section>
        ))
      ) : (
        <div className="gc-grid">
          {filteredModules.map(renderCard)}
        </div>
      )}
    </Page>
  );
}

// ── SINGLE CLASSROOM (Stream · Classwork · Materials · People · Grades) ───────
export function ClassroomPage({ moduleId, initialTab = 'stream', onBack, backLabel = 'Back to My Classroom' }) {
  const { currentUser } = useAuth();
  const { moduleUnreadMap, markModuleTabSeen, refreshFeed } = useNotifications();
  const { now, toKigali } = useTime();

  useEffect(() => {
    recordModuleInteraction(currentUser?.id, moduleId);
  }, [currentUser?.id, moduleId]);

  const isTeacher = currentUser.role === 'teacher';
  const isStudent = currentUser.role === 'student';
  const isAdmin   = currentUser.role === 'admin';

  const { data: info, loading: infoLoading, error: infoError } = useData(
    () => api.classroom.get(moduleId), [moduleId]
  );

  const { data: adminFeed, reload: reloadAdminFeed } = useData(
    isAdmin ? () => api.classroom.feed(moduleId) : NO_DATA, [moduleId, isAdmin]
  );

  const { data: workData, reload: reloadWork } = useData(
    isStudent ? api.student.getWorkItems : isTeacher ? api.teacher.getWorkItems : NO_DATA
  );
  const { data: subData, reload: reloadSubs } = useData(
    isStudent ? api.student.getSubmissions : NO_DATA
  );
  const { data: sumData, reload: reloadSummary } = useData(
    isTeacher ? api.teacher.getGradingSummary : NO_DATA
  );
  const { data: matData, reload: reloadMats } = useData(
    isStudent ? api.student.getMaterials : isTeacher ? api.teacher.getMaterials : NO_DATA
  );
  const { data: annData, reload: reloadAnns } = useData(
    isStudent ? api.student.getAnnouncements : isTeacher ? api.teacher.getAnnouncements : NO_DATA,
    [],
    60000
  );

  const [tab, setTab] = useState(initialTab || 'stream');
  const [classworkFilter, setClassworkFilter] = useState('all'); // all | todo
  const [peopleSearch, setPeopleSearch] = useState('');

  useEffect(() => {
    setTab(initialTab || 'stream');
  }, [moduleId, initialTab]);

  // Mark items in the active tab as seen shortly after viewing this module tab.
  useEffect(() => {
    if (!moduleId || !tab) return undefined;
    const t = setTimeout(() => markModuleTabSeen(moduleId, tab), 900);
    return () => clearTimeout(t);
  }, [moduleId, tab, markModuleTabSeen]);

  const [postText, setPostText] = useState('');
  const [posting, setPosting] = useState(false);
  const [postErr, setPostErr] = useState('');
  const [editingAnn, setEditingAnn] = useState(null);

  const [doWork, setDoWork] = useState(null);

  const [showCreateWork, setShowCreateWork] = useState(false);
  const [showCreateMenu, setShowCreateMenu] = useState(false);
  const [editingWork, setEditingWork] = useState(null);
  const [reopeningWork, setReopeningWork] = useState(null);
  const [viewingWork, setViewingWork] = useState(null);
  const [showUpload, setShowUpload] = useState(false);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadErr, setUploadErr] = useState('');
  const [uploading, setUploading] = useState(false);
  const [renamingMat, setRenamingMat] = useState(null);

  const [gradeYear, setGradeYear] = useState('');
  const [exporting, setExporting] = useState(false);
  const [focusWorkId, setFocusWorkId] = useState('');
  const [gradeModal, setGradeModal] = useState(null);

  const { data: reportData, loading: reportLoading, reload: reloadReport } = useData(
    isTeacher && tab === 'grades' ? () => api.teacher.getReport(moduleId, gradeYear) : NO_DATA,
    [moduleId, gradeYear, tab, isTeacher]
  );
  const { data: focusSubData, loading: focusSubLoading, reload: reloadFocusSubs } = useData(
    isTeacher && tab === 'grades' && focusWorkId
      ? () => api.teacher.getSubmissions({ workItemId: focusWorkId, year: gradeYear || undefined, limit: 300 })
      : NO_DATA,
    [focusWorkId, gradeYear, tab, isTeacher]
  );

  const cls = info?.classroom;

  const announcements = useMemo(() => {
    const raw = isAdmin ? (adminFeed?.announcements || []) : (annData?.announcements || []);
    return raw.filter(a => a.module_id === moduleId);
  }, [isAdmin, adminFeed, annData, moduleId]);

  const replies = useMemo(
    () => (isAdmin ? (adminFeed?.replies || []) : (annData?.replies || [])),
    [isAdmin, adminFeed, annData]
  );

  const workItems = useMemo(() => {
    const raw = isAdmin ? (adminFeed?.workItems || []) : (workData?.workItems || []);
    return raw.filter(w => w.module_id === moduleId)
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  }, [isAdmin, adminFeed, workData, moduleId]);

  const submissions = useMemo(() => subData?.submissions || [], [subData]);
  const summaryById = useMemo(
    () => Object.fromEntries((sumData?.workItems || []).map(w => [w.id, w])),
    [sumData]
  );

  const materials = useMemo(() => {
    const raw = isAdmin ? (adminFeed?.materials || []) : (matData?.materials || []);
    return raw.filter(m => m.module_id === moduleId)
      .sort((a, b) => new Date(b.uploaded_at) - new Date(a.uploaded_at));
  }, [isAdmin, adminFeed, matData, moduleId]);

  const getSub = (wiId) => submissions.find(s => s.work_item_id === wiId);

  const isBeforeOpen = (wi) => Boolean(wi.open_at && new Date(wi.open_at) > now());
  const isAttemptExpired = (wi) => {
    const t = now();
    if (wi.close_at && new Date(wi.close_at) <= t) return true;
    if (wi.attempt_expires_at && new Date(wi.attempt_expires_at) <= t) return true;
    return false;
  };
  const isAvailable = (wi) => !isBeforeOpen(wi) && !isAttemptExpired(wi);
  const isPast = (wi) => Boolean(
    (wi.deadline && new Date(wi.deadline) < now()) ||
    (wi.reopen_marks_late && Number(wi.reopen_count || 0) > 0)
  );

  const streamFeed = useMemo(() => {
    const items = [
      ...announcements.map(a => ({ kind: 'announcement', id: `ann-${a.id}`, at: a.created_at, data: a })),
      ...workItems.map(w => ({ kind: 'work', id: `work-${w.id}`, at: w.created_at, data: w })),
      ...materials.map(m => ({ kind: 'material', id: `mat-${m.id}`, at: m.uploaded_at, data: m })),
    ];
    return items.sort((a, b) => new Date(b.at) - new Date(a.at));
  }, [announcements, workItems, materials]);

  const upcomingWork = useMemo(() => {
    if (isStudent) {
      return workItems
        .filter(w => !submissions.some(s => s.work_item_id === w.id))
        .sort((a, b) => {
          if (a.deadline && b.deadline) return new Date(a.deadline) - new Date(b.deadline);
          if (a.deadline) return -1;
          if (b.deadline) return 1;
          return new Date(b.created_at) - new Date(a.created_at);
        })
        .slice(0, 3);
    }
    return workItems
      .filter(w => {
        const sum = summaryById[w.id];
        return (sum && Number(sum.to_grade) > 0) || (w.deadline && new Date(w.deadline) >= now());
      })
      .slice(0, 3);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workItems, submissions, summaryById, isStudent]);

  const refreshAll = async () => {
    if (isAdmin) return reloadAdminFeed(true);
    await Promise.all([
      reloadWork(true),
      reloadMats(true),
      reloadAnns(true),
      isStudent ? reloadSubs(true) : reloadSummary(true),
    ]);
    refreshFeed();
  };

  const handlePost = async () => {
    if (!postText.trim()) return;
    setPosting(true); setPostErr('');
    try {
      await api.teacher.postAnnouncement({ moduleId, body: postText.trim() });
      setPostText('');
      await reloadAnns(true);
      refreshFeed();
    } catch (e) { setPostErr(e.message); }
    finally { setPosting(false); }
  };

  const handleDeleteAnn = async (id) => {
    if (!window.confirm('Delete this announcement?')) return;
    try { await api.teacher.deleteAnnouncement(id); await reloadAnns(true); refreshFeed(); }
    catch (e) { alert(e.message); }
  };

  const handleDeleteWork = async (id) => {
    if (!window.confirm('Delete this classwork? All student submissions will also be deleted.')) return;
    try {
      await api.teacher.deleteWorkItem(id);
      await Promise.all([reloadWork(true), reloadSummary(true)]);
      refreshFeed();
    } catch (e) { alert(e.message); }
  };

  const handleUpload = async () => {
    setUploadErr('');
    if (!uploadTitle.trim()) return setUploadErr('Give the material a title.');
    if (!uploadFile) return setUploadErr('Choose a file to upload.');
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', uploadFile);
      fd.append('moduleId', moduleId);
      fd.append('title', uploadTitle.trim());
      await api.teacher.uploadMaterial(fd);
      setShowUpload(false); setUploadTitle(''); setUploadFile(null);
      await reloadMats(true);
      refreshFeed();
      setTab('materials');
    } catch (e) { setUploadErr(e.message); }
    finally { setUploading(false); }
  };

  const handleDeleteMaterial = async (id) => {
    if (!window.confirm('Delete this material?')) return;
    try { await api.teacher.deleteMaterial(id); await reloadMats(true); refreshFeed(); }
    catch (e) { alert(e.message); }
  };

  const tabs = useMemo(() => {
    const base = [
      { key: 'stream',    label: 'Stream' },
      { key: 'classwork', label: `Classwork (${workItems.length})` },
      { key: 'materials', label: `Materials (${materials.length})` },
      { key: 'people',    label: 'People' },
    ];
    if (isTeacher) base.push({ key: 'grades', label: 'Grades' });
    return base;
  }, [isTeacher, workItems.length, materials.length]);

  if (infoLoading) return <Page><Spinner /></Page>;

  if (infoError || !cls) {
    return (
      <Page>
        <button className="classroom-back" onClick={onBack}><span aria-hidden="true">←</span> {backLabel}</button>
        <ErrorMsg message={infoError || 'Classroom not found.'} />
      </Page>
    );
  }

  const renderStream = () => (
    <div className="gc-stream-layout">
      <aside className="gc-upcoming-col">
        <Card padding="16px 18px">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <h3 style={{ fontSize: 14, fontWeight: 700, color: 'var(--navy)', margin: 0 }}>
              {isStudent ? 'Upcoming' : 'Classwork queue'}
            </h3>
            <button
              type="button"
              onClick={() => setTab('classwork')}
              style={{ border: 'none', background: 'none', color: 'var(--blue)', fontSize: 12, fontWeight: 600, cursor: 'pointer', padding: 0 }}
            >
              View all
            </button>
          </div>
          {upcomingWork.length === 0 ? (
            <p style={{ fontSize: 13, color: 'var(--muted)', margin: 0 }}>
              {isStudent ? 'No work due soon!' : 'All caught up right now.'}
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {upcomingWork.map(w => {
                const sum = isTeacher ? summaryById[w.id] : null;
                const available = isAvailable(w);
                return (
                  <button
                    type="button"
                    key={w.id}
                    className="gc-upcoming-item"
                    onClick={() => {
                      if (isStudent && available) setDoWork(w);
                      else setTab('classwork');
                    }}
                  >
                    <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--navy)' }}>{w.title}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 2 }}>
                      {isTeacher && sum && Number(sum.to_grade) > 0
                        ? `${sum.to_grade} to grade`
                        : w.deadline ? `Due ${toKigali(w.deadline)}` : typeLabel(w)}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </Card>
      </aside>

      <div className="gc-stream-main">
        {isTeacher && (
          <Card style={{ marginBottom: 16 }}>
            <Textarea
              value={postText}
              onChange={(e) => setPostText(e.target.value)}
              placeholder={`Announce something to ${cls.name}…`}
              rows={3}
              maxLength={5000}
            />
            {postErr && <div style={{ fontSize: 12, color: 'var(--danger)', marginBottom: 8 }}>{postErr}</div>}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
              <div style={{ display: 'flex', gap: 8 }}>
                <Btn size="sm" variant="secondary" onClick={() => setShowCreateWork(true)}>+ Classwork</Btn>
                <Btn size="sm" variant="ghost" onClick={() => { setShowUpload(true); setUploadErr(''); setUploadTitle(''); setUploadFile(null); }}>+ Material</Btn>
              </div>
              <Btn onClick={handlePost} loading={posting} disabled={!postText.trim()}>Post</Btn>
            </div>
          </Card>
        )}

        {streamFeed.length === 0 ? (
          <div className="classroom-empty">No announcements, assignments, or materials posted in this stream yet.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {streamFeed.map((item) => {
              if (item.kind === 'announcement') {
                const ann = item.data;
                const isOwn = isTeacher && ann.posted_by === currentUser.id && ann.scope === 'module';
                return (
                  <Card key={item.id} padding="18px 20px">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
                      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                        <div className="classroom-avatar">{initialsOf(ann.poster_name)}</div>
                        <div>
                          <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--navy)' }}>{ann.poster_name || 'Teacher'}</div>
                          <div style={{ fontSize: 12, color: 'var(--faint)' }}>{toKigali(ann.created_at)}</div>
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                        <Badge color={ann.poster_role === 'admin' ? 'red' : 'green'}>
                          {ann.poster_role === 'admin' ? 'School-wide' : 'Announcement'}
                        </Badge>
                        {isOwn && (
                          <>
                            <Btn size="sm" variant="ghost" onClick={() => setEditingAnn(ann)}>Edit</Btn>
                            <Btn size="sm" variant="danger" onClick={() => handleDeleteAnn(ann.id)}>Delete</Btn>
                          </>
                        )}
                      </div>
                    </div>
                    <p style={{ fontSize: 14, color: 'var(--text)', lineHeight: 1.65, margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                      <Linkify text={ann.body} />
                    </p>
                    {(isTeacher || isStudent) && (
                      <ReplyThread
                        replies={replies.filter(r => r.announcement_id === ann.id)}
                        onSend={async (text) => {
                          await (isTeacher ? api.teacher.postReply(ann.id, text) : api.student.postReply(ann.id, text));
                          await reloadAnns(true);
                        }}
                      />
                    )}
                  </Card>
                );
              }

              if (item.kind === 'work') {
                const w = item.data;
                const sub = isStudent ? getSub(w.id) : null;
                const available = isAvailable(w);
                return (
                  <Card key={item.id} padding="14px 18px">
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: 1 }}>
                        <div className="gc-stream-icon gc-stream-icon--work" aria-hidden="true">📋</div>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--navy)' }}>
                            {cls.teacherName} posted a new assignment: {w.title}
                          </div>
                          <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                            {toKigali(w.created_at)}{w.deadline ? ` · Due ${toKigali(w.deadline)}` : ''}
                          </div>
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        {isStudent && sub && <ScoreChip score={sub.score} maxScore={sub.max_score} />}
                        {isStudent && !sub && available ? (
                          <Btn size="sm" onClick={() => setDoWork(w)}>Open</Btn>
                        ) : (
                          <Btn size="sm" variant="secondary" onClick={() => setTab('classwork')}>View</Btn>
                        )}
                      </div>
                    </div>
                  </Card>
                );
              }

              const mat = item.data;
              return (
                <Card key={item.id} padding="14px 18px">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: 1 }}>
                      <div className="gc-stream-icon gc-stream-icon--mat" aria-hidden="true">📄</div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--navy)' }}>
                          {cls.teacherName} posted new material: {mat.title}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                          {toKigali(mat.uploaded_at)}{mat.file_size ? ` · ${fmtBytes(mat.file_size)}` : ''}
                        </div>
                      </div>
                    </div>
                    <Btn size="sm" variant="secondary" onClick={() => api.files.material(mat.id, mat.file_name).catch(e => alert(e.message))}>
                      Open file
                    </Btn>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );

  const renderClasswork = () => {
    const visibleWork = workItems.filter(w => {
      if (classworkFilter === 'todo' && isStudent) return !getSub(w.id);
      return true;
    });
    const completedCount = isStudent ? workItems.filter(w => getSub(w.id)).length : 0;

    return (
      <>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 18 }}>
          {isStudent ? (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              {[
                ['all', `All (${workItems.length})`],
                ['todo', `To Do (${workItems.length - completedCount})`],
              ].map(([k, lbl]) => (
                <button
                  type="button"
                  key={k}
                  className={`gc-filter-pill${classworkFilter === k ? ' active' : ''}`}
                  onClick={() => setClassworkFilter(k)}
                >
                  {lbl}
                </button>
              ))}
            </div>
          ) : (
            <div style={{ fontSize: 13, color: 'var(--muted)' }}>
              {workItems.length} {workItems.length === 1 ? 'assignment' : 'assignments'}
            </div>
          )}

          {isTeacher && (
            <div className="gc-create-wrap">
              <Btn onClick={() => setShowCreateMenu(v => !v)}>+ Create ▾</Btn>
              {showCreateMenu && (
                <>
                  <div className="gc-create-backdrop" onClick={() => setShowCreateMenu(false)} />
                  <div className="gc-create-menu" role="menu">
                    <button type="button" className="gc-create-item" role="menuitem" onClick={() => { setShowCreateMenu(false); setShowCreateWork(true); }}>
                      <span aria-hidden="true">📋</span>
                      <div>
                        <strong>Assignment</strong>
                        <small>Open-ended, auto-graded MCQ, or mixed</small>
                      </div>
                    </button>
                    <button type="button" className="gc-create-item" role="menuitem" onClick={() => { setShowCreateMenu(false); setShowUpload(true); setUploadErr(''); setUploadTitle(''); setUploadFile(null); }}>
                      <span aria-hidden="true">📄</span>
                      <div>
                        <strong>Material</strong>
                        <small>Upload PDF, slides, or study notes</small>
                      </div>
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {visibleWork.length === 0 ? (
          <div className="classroom-empty">
            {classworkFilter === 'todo' ? 'You have completed all assignments in this module!' : 'No assignments posted yet.'}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {visibleWork.map((w) => {
              const sub = isStudent ? getSub(w.id) : null;
              const sum = isTeacher ? summaryById[w.id] : null;
              const submitted = Number(sum?.submitted ?? w.submission_count ?? 0);
              const toGrade = Number(sum?.to_grade || 0);
              const beforeOpen = isBeforeOpen(w);
              const expired = isAttemptExpired(w);
              const available = isAvailable(w);
              const past = isPast(w);
              const canResumeExpired = isStudent && !sub && !beforeOpen && expired && Boolean(w.attempt_started_at);

              return (
                <Card key={w.id} padding="16px 20px">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 14, flexWrap: 'wrap' }}>
                    <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 7 }}>
                        <Badge color="blue">{typeLabel(w)}</Badge>
                        {w.duration_minutes && <Badge color="gray">⏱ {w.duration_minutes} min</Badge>}
                        {w.reopen_count > 0 && <Badge color="teal">Reopened ×{w.reopen_count}</Badge>}
                        {isStudent && (sub
                          ? <Badge color="green">✓ Submitted</Badge>
                          : beforeOpen ? <Badge color="amber">Not open yet</Badge>
                            : expired ? <Badge color="red">{w.attempt_started_at ? 'Time expired · draft saved' : 'Closed'}</Badge>
                            : past ? <Badge color="red">Late window open</Badge>
                            : w.attempt_started_at ? <Badge color="blue">In progress</Badge>
                            : <Badge color="amber">Pending</Badge>)}
                        {isTeacher && (
                          <Badge color={toGrade > 0 ? 'amber' : submitted > 0 ? 'green' : 'gray'}>
                            {toGrade > 0 ? `${toGrade} to grade` : submitted > 0 ? 'All graded' : 'No submissions'}
                          </Badge>
                        )}
                      </div>
                      <h4 style={{ fontSize: 15.5, fontWeight: 600, color: 'var(--navy)', margin: '0 0 4px' }}>{w.title}</h4>
                      <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: 0 }}>
                        {w.deadline ? `Due ${toKigali(w.deadline)}` : 'No deadline'}
                        {w.open_at && ` · Opens ${toKigali(w.open_at)}`}
                        {w.close_at && ` · Closes ${toKigali(w.close_at)}`}
                        {(isTeacher || isAdmin) && ` · ${submitted} submitted · Max ${w.max_score}`}
                      </p>
                      {isStudent && !sub && (w.open_at || w.close_at || w.duration_minutes || w.attempt_expires_at) && <Countdown workItem={w} />}
                      {w.instructions && (
                        <p style={{ fontSize: 13, color: 'var(--text)', margin: '8px 0 0', lineHeight: 1.5, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                          <Linkify text={w.instructions} />
                        </p>
                      )}
                      {sub && (
                        <div style={{ marginTop: 10, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                          <ScoreChip score={sub.score} maxScore={sub.max_score} />
                          <TagChip tag={sub.tag} />
                          {sub.file_name && (
                            <button
                              type="button"
                              onClick={() => api.files.submission(sub.id, sub.file_name).catch(e => alert(e.message))}
                              style={{ background: 'none', border: 'none', color: 'var(--blue)', fontSize: 12, cursor: 'pointer', textDecoration: 'underline', padding: 0 }}
                            >
                              📎 {sub.file_name}
                            </button>
                          )}
                        </div>
                      )}
                      {sub && sub.feedback && (
                        <div style={{ marginTop: 8, background: 'var(--blue-soft)', border: '0.5px solid var(--line-strong)', borderRadius: 8, padding: '8px 12px', fontSize: 13, color: 'var(--text)', whiteSpace: 'pre-wrap' }}>
                          <b style={{ color: 'var(--blue)' }}>Teacher feedback:</b> {sub.feedback}
                        </div>
                      )}
                    </div>

                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {isStudent && !sub && available && (
                        <Btn variant={past ? 'danger' : 'primary'} onClick={() => setDoWork(w)}>
                          {w.attempt_started_at ? 'Continue & Submit' : (past ? 'Submit late' : 'Start work')}
                        </Btn>
                      )}
                      {canResumeExpired && (
                        <Btn size="sm" variant="secondary" onClick={() => setDoWork(w)}>
                          Check Reopen / View Draft
                        </Btn>
                      )}
                      {isTeacher && (
                        <>
                          <Btn size="sm" variant="secondary" onClick={() => setViewingWork(w)}>View</Btn>
                          <Btn size="sm" variant="ghost" onClick={() => setEditingWork(w)}>Edit</Btn>
                          <Btn size="sm" variant="secondary" onClick={() => setReopeningWork(w)}>Reopen</Btn>
                          <Btn size="sm" variant={toGrade > 0 ? 'primary' : 'secondary'} onClick={() => { setFocusWorkId(w.id); setTab('grades'); }}>
                            {toGrade > 0 ? `Grade (${toGrade})` : 'Submissions'}
                          </Btn>
                          <Btn size="sm" variant="danger" onClick={() => handleDeleteWork(w.id)}>Delete</Btn>
                        </>
                      )}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </>
    );
  };

  const renderMaterials = () => (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
        <div style={{ fontSize: 13, color: 'var(--muted)' }}>
          {materials.length} {materials.length === 1 ? 'material' : 'materials'} in {cls.name}
        </div>
        {isTeacher && (
          <Btn onClick={() => { setShowUpload(true); setUploadErr(''); setUploadTitle(''); setUploadFile(null); }}>+ Upload Material</Btn>
        )}
      </div>

      {materials.length === 0 ? (
        <div className="classroom-empty">No materials uploaded yet.</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {materials.map((mat) => (
            <Card key={mat.id} padding="14px 18px">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                  <FileIcon type={mat.file_type} />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 500, color: 'var(--navy)' }}>{mat.title}</div>
                    <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                      Uploaded {toKigali(mat.uploaded_at)}{mat.file_size ? ` · ${fmtBytes(mat.file_size)}` : ''}
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                  <Badge color="gray">{String(mat.file_type || 'file').toUpperCase()}</Badge>
                  <Btn size="sm" variant="secondary" onClick={() => api.files.material(mat.id, mat.file_name).catch(e => alert(e.message))}>Open</Btn>
                  {isTeacher && (
                    <>
                      <Btn size="sm" variant="ghost" onClick={() => setRenamingMat(mat)}>Rename</Btn>
                      <Btn size="sm" variant="danger" onClick={() => handleDeleteMaterial(mat.id)}>Delete</Btn>
                    </>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  );

  const renderPeople = () => {
    const q = peopleSearch.trim().toLowerCase();
    const studentsList = (info?.students || []).filter(s =>
      !q || `${s.name} ${s.email || ''}`.toLowerCase().includes(q)
    );
    return (
      <div className="classroom-people">
        <section>
          <h3 className="classroom-people-title">Teacher</h3>
          <div className="classroom-person">
            <div className="classroom-avatar classroom-avatar--lg">{initialsOf(cls.teacherName)}</div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--navy)' }}>{cls.teacherName}</div>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                {cls.teacherEmail ? cls.teacherEmail : 'Module Teacher'}
              </div>
            </div>
          </div>
        </section>

        <section style={{ marginTop: 26 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
            <h3 className="classroom-people-title" style={{ margin: 0 }}>
              Students <span style={{ fontWeight: 400, color: 'var(--faint)' }}>· {cls.studentCount}</span>
            </h3>
            {(info?.students || []).length > 8 && (
              <SearchBox value={peopleSearch} onChange={setPeopleSearch} placeholder="Find student…" />
            )}
          </div>
          {studentsList.length === 0 ? (
            <div style={{ fontSize: 13, color: 'var(--faint)', padding: '8px 0' }}>
              {(info?.students || []).length === 0 ? 'No students enrolled yet.' : 'No students match your search.'}
            </div>
          ) : (
            <div className="classroom-people-grid">
              {studentsList.map((s) => (
                <div key={s.id} className="classroom-person">
                  <div className="classroom-avatar">{initialsOf(s.name)}</div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 500, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.name}</div>
                    {s.email && (
                      <div style={{ fontSize: 11, color: 'var(--faint)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.email}</div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    );
  };

  const renderGrades = () => {
    const rStudents  = reportData?.students || [];
    const rWorkItems = reportData?.workItems || [];
    const rSubs      = reportData?.submissions || [];
    const focusSubs  = focusSubData?.submissions || [];
    const focusedWork = workItems.find(w => w.id === focusWorkId) || rWorkItems.find(w => w.id === focusWorkId);

    const getRepSub = (studentId, wiId) => rSubs.find(s => s.student_id === studentId && s.work_item_id === wiId);

    const doExport = async () => {
      setExporting(true);
      try { await api.teacher.exportReport(moduleId, gradeYear); }
      catch (e) { alert(e.message); }
      finally { setExporting(false); }
    };

    return (
      <>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap', marginBottom: 18 }}>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end', flex: 1 }}>
            <div style={{ minWidth: 190 }}>
              <YearSelect value={gradeYear} onChange={(y) => { setGradeYear(y); setFocusWorkId(''); }} />
            </div>
            <div className="ui-field" style={{ minWidth: 220, flex: '1 1 220px' }}>
              <label className="ui-label">Grade Submissions For</label>
              <select className="ui-select" value={focusWorkId} onChange={e => setFocusWorkId(e.target.value)}>
                <option value="">— Overview gradebook —</option>
                {workItems.map(w => {
                  const sum = summaryById[w.id];
                  const pending = Number(sum?.to_grade || 0);
                  return (
                    <option key={w.id} value={w.id}>
                      {w.title}{pending > 0 ? ` (${pending} to grade)` : ''}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>
          <Btn variant="secondary" onClick={doExport} loading={exporting}>⬇ Export CSV</Btn>
        </div>

        {focusWorkId && (
          <Card style={{ marginBottom: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
              <div>
                <h3 style={{ fontSize: 15, fontWeight: 700, color: 'var(--navy)', margin: 0 }}>
                  {focusedWork ? focusedWork.title : 'Submissions'}
                </h3>
                <p style={{ fontSize: 12, color: 'var(--muted)', margin: '2px 0 0' }}>
                  {focusSubs.length} {focusSubs.length === 1 ? 'submission' : 'submissions'}
                </p>
              </div>
              <Btn size="sm" variant="ghost" onClick={() => setFocusWorkId('')}>Show full gradebook</Btn>
            </div>
            {focusSubLoading ? <Spinner /> : focusSubs.length === 0 ? (
              <Empty message="No submissions for this assignment yet." />
            ) : (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Student</th>
                      <th>Submitted</th>
                      <th>Status</th>
                      <th>Score</th>
                      <th>Tag</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {focusSubs.map(s => (
                      <tr key={s.id}>
                        <td>
                          <div style={{ fontWeight: 500, color: 'var(--navy)' }}>{s.student_name}</div>
                          {s.duplicate_flag && <Badge color="red">Duplicate</Badge>}
                          {s.file_name && <div style={{ fontSize: 11, color: 'var(--muted)' }}>File attached</div>}
                        </td>
                        <td style={{ color: 'var(--muted)', whiteSpace: 'nowrap' }}>
                          <div>{toKigali(s.submitted_at)}</div>
                          {s.is_late && <span style={{ fontSize: 9, color: 'var(--danger)', fontWeight: 800, textTransform: 'uppercase' }}>Late</span>}
                        </td>
                        <td>
                          {s.graded_by === 'system' ? <Badge color="teal">Auto</Badge>
                            : s.score !== null ? <Badge color="green">Graded</Badge>
                            : <Badge color="amber">Pending</Badge>}
                        </td>
                        <td><ScoreChip score={s.score} maxScore={s.max_score} /></td>
                        <td><TagChip tag={s.tag} /></td>
                        <td>
                          {s.graded_by !== 'system' && (
                            <Btn size="sm" variant={s.score !== null ? 'ghost' : 'primary'} onClick={() => setGradeModal(s)}>
                              {s.score !== null ? 'Edit' : 'Grade'}
                            </Btn>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        )}

        {reportLoading ? <Spinner /> : (
          <Card>
            <h3 style={{ fontSize: 15, fontWeight: 700, color: 'var(--navy)', marginBottom: 14 }}>Module Gradebook</h3>
            {rWorkItems.length === 0 ? <Empty message="No classwork in this academic year." /> : (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Student</th>
                      {rWorkItems.map(wi => (
                        <th key={wi.id} style={{ textAlign: 'center' }}>
                          <div>{wi.title}</div>
                          <div style={{ fontSize: 10, color: 'var(--faint)', fontWeight: 400 }}>{wi.type} / {wi.max_score}</div>
                        </th>
                      ))}
                      <th style={{ textAlign: 'center' }}>Avg%</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rStudents.map(st => {
                      const scores = rWorkItems.map(wi => { const s = getRepSub(st.id, wi.id); return s?.score != null ? s.score / s.max_score : null; });
                      const graded = scores.filter(s => s !== null);
                      const avg = graded.length > 0 ? (graded.reduce((a, b) => a + b, 0) / graded.length * 100).toFixed(0) : null;
                      return (
                        <tr key={st.id}>
                          <td style={{ fontWeight: 500, color: 'var(--navy)', whiteSpace: 'nowrap' }}>{st.name}</td>
                          {rWorkItems.map(wi => {
                            const s = getRepSub(st.id, wi.id);
                            return (
                              <td key={wi.id} style={{ textAlign: 'center' }}>
                                {s ? <ScoreChip score={s.score} maxScore={s.max_score} /> : <Badge color="gray">—</Badge>}
                              </td>
                            );
                          })}
                          <td style={{ textAlign: 'center', fontWeight: 700, color: 'var(--blue)', fontSize: 13 }}>{avg ?? '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        )}
      </>
    );
  };

  return (
    <Page>
      <div className="classroom-page">
        <div className="classroom-header gc-banner" style={{ background: bannerFor(cls.moduleId) }}>
          <button className="classroom-back gc-banner-back" onClick={onBack}>
            <span aria-hidden="true">←</span> {backLabel}
          </button>
          <div className="classroom-code">
            <span className="gc-banner-pill">{cls.classCode}</span>
            <span className="gc-banner-code">{cls.code}</span>
          </div>
          <h1 className="classroom-title gc-banner-title">{cls.name}</h1>
          <p className="classroom-meta gc-banner-meta">
            Level {cls.level} {cls.programme} · {cls.teacherName} · {cls.studentCount} {cls.studentCount === 1 ? 'student' : 'students'}
          </p>
        </div>

        <div className="classroom-tabs" role="tablist" aria-label="Classroom sections">
          {tabs.map((t) => {
            const tabUnread = moduleUnreadMap[moduleId]?.[t.key] || 0;
            return (
              <button
                key={t.key}
                role="tab"
                aria-selected={tab === t.key}
                className={`classroom-tab${tab === t.key ? ' active' : ''}`}
                onClick={() => setTab(t.key)}
              >
                <span>{t.label}</span>
                {tabUnread > 0 && <span className="gc-tab-dot" aria-label={`${tabUnread} new`} />}
              </button>
            );
          })}
        </div>

        <div className="classroom-body" role="tabpanel">
          {tab === 'stream' && renderStream()}
          {tab === 'classwork' && renderClasswork()}
          {tab === 'materials' && renderMaterials()}
          {tab === 'people' && renderPeople()}
          {tab === 'grades' && isTeacher && renderGrades()}
        </div>

        {doWork && (
          <WorkModal
            workItem={doWork}
            onClose={() => { setDoWork(null); reloadWork(true); reloadSubs(true); }}
          />
        )}

        {showCreateWork && (
          <CreateWorkModal
            defaultModuleId={moduleId}
            classroomLabel={`${cls.classCode} · ${cls.name}`}
            onClose={() => setShowCreateWork(false)}
            onCreated={() => { setShowCreateWork(false); refreshAll(); setTab('classwork'); }}
          />
        )}

        {editingWork && (
          <EditWorkModal
            work={editingWork}
            classroomLabel={`${cls.classCode} · ${cls.name}`}
            onClose={() => setEditingWork(null)}
            onSaved={() => { setEditingWork(null); refreshAll(); }}
          />
        )}

        {reopeningWork && (
          <ReopenWorkModal
            work={reopeningWork}
            onClose={() => setReopeningWork(null)}
            onReopened={() => { setReopeningWork(null); refreshAll(); }}
          />
        )}

        {viewingWork && (
          <ViewWorkModal work={viewingWork} onClose={() => setViewingWork(null)} />
        )}

        {editingAnn && (
          <EditTextModal
            title="Edit announcement"
            initial={editingAnn.body}
            onSave={async (t) => { await api.teacher.editAnnouncement(editingAnn.id, t); await reloadAnns(true); }}
            onClose={() => setEditingAnn(null)}
          />
        )}

        {renamingMat && (
          <EditTextModal
            title="Rename material"
            initial={renamingMat.title}
            max={200}
            onSave={async (t) => { await api.teacher.renameMaterial(renamingMat.id, t); await reloadMats(true); }}
            onClose={() => setRenamingMat(null)}
          />
        )}

        {gradeModal && (
          <GradeSubmissionModal
            submission={gradeModal}
            onClose={() => setGradeModal(null)}
            onGraded={() => {
              setGradeModal(null);
              reloadFocusSubs(true);
              reloadReport(true);
              reloadSummary(true);
            }}
          />
        )}

        {showUpload && (
          <Modal title="Upload material" onClose={() => setShowUpload(false)}>
            <ErrorMsg message={uploadErr} />
            <Input label="Title" value={uploadTitle} onChange={(e) => setUploadTitle(e.target.value)} placeholder="e.g. Chapter 1 notes" required />
            <div style={{ marginBottom: 14 }}>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--muted)', marginBottom: 5, textTransform: 'uppercase' }}>File *</label>
              <input type="file" accept=".pdf,.pptx,.docx,.xlsx,.jpg,.jpeg,.png" onChange={(e) => setUploadFile(e.target.files[0])} style={{ width: '100%', fontSize: 13 }} />
              <p style={{ fontSize: 11, color: 'var(--faint)', marginTop: 4 }}>Allowed: PDF, PPTX, DOCX, XLSX, JPG, PNG. Max 10MB.</p>
            </div>
            <Btn onClick={handleUpload} loading={uploading} style={{ width: '100%' }}>Upload</Btn>
          </Modal>
        )}
      </div>
    </Page>
  );
}

export default ClassroomPage;
