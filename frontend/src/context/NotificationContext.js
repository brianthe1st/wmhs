import React, { createContext, useContext, useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { api } from '../utils/api';
import { useAuth } from './AuthContext';
import { NOTIFICATION_SOUND_B64 } from '../utils/notificationSound';

const NotificationContext = createContext();

export const useNotifications = () => useContext(NotificationContext);

const playSound = () => {
  try {
    const audio = new Audio('data:audio/mp3;base64,' + NOTIFICATION_SOUND_B64);
    audio.play().catch(() => {});
  } catch { /* audio unavailable */ }
};

const seenStorageKey = (userId) => (userId ? `wmhs_seen_ids_${userId}` : 'wmhs_seen_ids');
const toastedStorageKey = (userId) => (userId ? `wmhs_toasted_ids_${userId}` : 'wmhs_toasted_ids');

function readList(key) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(v) ? v : [];
  } catch { return []; }
}

function writeList(key, arr) {
  try {
    localStorage.setItem(key, JSON.stringify(arr.slice(-500)));
  } catch { /* storage unavailable */ }
}

export const NotificationProvider = ({ children }) => {
  const { currentUser } = useAuth();
  const userId = currentUser?.id;
  const role = currentUser?.role;
  const mustChangePw = !!currentUser?.must_change_password;

  const [toast, setToast] = useState(null);
  const [isOnline, setIsOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [showOnlineStatus, setShowOnlineStatus] = useState(false);

  const [unseenCounts, setUnseenCounts] = useState({
    announcements: 0,
    mywork: 0,
    results: 0,
    classroom: 0,
    grading: 0,
  });

  const [seenIds, setSeenIds] = useState(() => readList(seenStorageKey(userId)));
  const [toastedIds, setToastedIds] = useState(() => readList(toastedStorageKey(userId)));
  const [activities, setActivities] = useState([]);
  const [feedLoading, setFeedLoading] = useState(false);

  // Sync per-user seen/toasted lists when the signed-in user changes.
  useEffect(() => {
    setSeenIds(readList(seenStorageKey(userId)));
    setToastedIds(readList(toastedStorageKey(userId)));
    if (!userId) setActivities([]);
  }, [userId]);

  // Connection monitoring
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      setShowOnlineStatus(true);
      setTimeout(() => setShowOnlineStatus(false), 3000);
    };
    const handleOffline = () => {
      setIsOnline(false);
      setShowOnlineStatus(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const seenSet = useMemo(() => new Set(seenIds), [seenIds]);
  const getSeenIds = useCallback(() => seenIds, [seenIds]);

  const markAsSeen = useCallback((id) => {
    if (!id) return;
    setSeenIds(prev => {
      if (prev.includes(id)) return prev;
      const next = [...prev, id];
      writeList(seenStorageKey(userId), next);
      return next;
    });
  }, [userId]);

  const markMultipleAsSeen = useCallback((ids) => {
    if (!ids || ids.length === 0) return;
    setSeenIds(prev => {
      const prevSet = new Set(prev);
      const newIds = ids.filter(id => id && !prevSet.has(id));
      if (newIds.length === 0) return prev;
      const next = [...prev, ...newIds];
      writeList(seenStorageKey(userId), next);
      return next;
    });
  }, [userId]);

  const markToasted = useCallback((ids) => {
    if (!ids || ids.length === 0) return;
    setToastedIds(prev => {
      const prevSet = new Set(prev);
      const newIds = ids.filter(id => id && !prevSet.has(id));
      if (newIds.length === 0) return prev;
      const next = [...prev, ...newIds];
      writeList(toastedStorageKey(userId), next);
      return next;
    });
  }, [userId]);

  const showToast = useCallback((message, type = 'info') => {
    setToast({ message, type, id: Date.now() });
    playSound();
    setTimeout(() => setToast(null), 5000);
  }, []);

  const updateUnseen = useCallback((key, items) => {
    const unseen = (items || []).filter(item => !seenSet.has(item.id));
    setUnseenCounts(prev => {
      if (prev[key] === unseen.length) return prev;
      return { ...prev, [key]: unseen.length };
    });
  }, [seenSet]);

  const fetchFeed = useCallback(async (silent = false) => {
    if (!userId || mustChangePw) return;
    if (!silent) setFeedLoading(true);
    try {
      let items = [];
      if (role === 'student') {
        const [annRes, wiRes, matRes, resRes, subRes] = await Promise.all([
          api.student.getAnnouncements().catch(() => ({ announcements: [] })),
          api.student.getWorkItems().catch(() => ({ workItems: [] })),
          api.student.getMaterials().catch(() => ({ materials: [] })),
          api.student.getResults().catch(() => ({ results: [] })),
          api.student.getSubmissions().catch(() => ({ submissions: [] })),
        ]);
        const subIds = new Set((subRes.submissions || []).map(s => s.work_item_id));
        const anns = annRes.announcements || [];
        const wis  = wiRes.workItems || [];
        const mats = matRes.materials || [];
        const ress = resRes.results || [];

        items = [
          ...anns.map(a => ({
            id: `ann-${a.id}`,
            rawId: a.id,
            kind: 'announcement',
            badge: a.poster_role === 'admin' ? 'School Notice' : 'Announcement',
            title: a.poster_role === 'admin' ? 'School-wide Announcement' : `${a.module_name || 'Class'} Announcement`,
            body: a.body,
            moduleId: a.module_id || null,
            moduleName: a.module_name || null,
            page: a.module_id ? 'classroom' : 'announcements',
            tab: 'stream',
            at: a.created_at,
          })),
          ...wis.map(w => ({
            id: `work-${w.id}`,
            rawId: w.id,
            kind: 'assignment',
            badge: 'Assignment',
            title: w.title,
            body: `${w.module_name}${subIds.has(w.id) ? ' · Submitted' : ''}`,
            moduleId: w.module_id,
            moduleName: w.module_name,
            page: 'classroom',
            tab: 'classwork',
            at: w.created_at,
          })),
          ...mats.map(m => ({
            id: `mat-${m.id}`,
            rawId: m.id,
            kind: 'material',
            badge: 'Notes',
            title: m.title,
            body: `${m.module_name} · ${String(m.file_type || 'file').toUpperCase()}`,
            moduleId: m.module_id,
            moduleName: m.module_name,
            page: 'classroom',
            tab: 'materials',
            at: m.uploaded_at,
          })),
          ...ress.filter(r => r.score !== null && r.graded_at).map(r => ({
            id: `result-${r.id}`,
            rawId: r.id,
            kind: 'grade',
            badge: 'Graded',
            title: `${r.title}: ${r.score}/${r.max_score}`,
            body: `${r.module_name}${r.feedback ? ' · Feedback added' : ''}`,
            moduleId: r.module_id,
            moduleName: r.module_name,
            page: 'results',
            tab: 'classwork',
            at: r.graded_at,
          })),
        ];
      } else if (role === 'teacher') {
        const [subRes, annRes] = await Promise.all([
          api.teacher.getSubmissions({ limit: 40 }).catch(() => ({ submissions: [] })),
          api.teacher.getAnnouncements().catch(() => ({ announcements: [] })),
        ]);
        const subs = subRes.submissions || [];
        const anns = (annRes.announcements || []).filter(a => a.scope === 'school');

        items = [
          ...subs.map(s => ({
            id: `sub-${s.id}`,
            rawId: s.id,
            kind: 'submission',
            badge: s.score === null && s.graded_by !== 'system' ? 'Needs Grading' : 'Submission',
            title: `${s.student_name} submitted ${s.work_title}`,
            body: `${s.class_name} · ${s.module_name}`,
            moduleId: s.module_id,
            moduleName: s.module_name,
            page: 'classroom',
            tab: 'grades',
            at: s.submitted_at,
            needsAction: s.score === null && s.graded_by !== 'system',
          })),
          ...anns.map(a => ({
            id: `ann-${a.id}`,
            rawId: a.id,
            kind: 'announcement',
            badge: 'School Notice',
            title: 'School-wide Announcement',
            body: a.body,
            moduleId: null,
            moduleName: null,
            page: 'dashboard',
            at: a.created_at,
          })),
        ];
      } else if (role === 'admin') {
        const [pwRes, audRes] = await Promise.all([
          api.admin.passwordRequests().catch(() => ({ requests: [] })),
          api.admin.audit(15).catch(() => ({ entries: [] })),
        ]);
        items = [
          ...(pwRes.requests || []).map(r => ({
            id: `pw-${r.id}`,
            rawId: r.id,
            kind: 'password',
            badge: 'Password Reset',
            title: `${r.name} requested a password reset`,
            body: `${r.role}${r.class_name ? ` · ${r.class_name}` : ''} · ${r.email}`,
            page: 'dashboard',
            at: r.created_at,
          })),
          ...(audRes.entries || []).map(e => ({
            id: `aud-${e.id}`,
            rawId: e.id,
            kind: 'activity',
            badge: 'Activity',
            title: e.action,
            body: `${e.actor_name || 'System'}${e.target ? ` · ${e.target}` : ''}`,
            page: 'activity',
            at: e.created_at,
          })),
        ];
      }

      items.sort((a, b) => new Date(b.at) - new Date(a.at));
      setActivities(items.slice(0, 40));
    } finally {
      if (!silent) setFeedLoading(false);
    }
  }, [userId, role, mustChangePw]);

  useEffect(() => {
    if (!userId || mustChangePw) return undefined;
    fetchFeed();
    const timer = setInterval(() => {
      if (!document.hidden) fetchFeed(true);
    }, 60000);
    return () => clearInterval(timer);
  }, [userId, mustChangePw, fetchFeed]);

  // Toast gently only when a brand-new item arrives during background polling (never on initial page load).
  const initialLoadDoneRef = useRef(false);
  useEffect(() => {
    if (!activities.length) return;
    if (!initialLoadDoneRef.current) {
      initialLoadDoneRef.current = true;
      markToasted(activities.map(a => a.id));
      return;
    }
    const toastedSet = new Set(toastedIds);
    const fresh = activities.filter(a => !seenSet.has(a.id) && !toastedSet.has(a.id));
    if (fresh.length > 0) {
      const first = fresh[0];
      showToast(`${first.badge}: ${first.title}`, first.kind);
      markToasted(fresh.map(f => f.id));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activities]);

  // Reset initial flag on user change
  useEffect(() => { initialLoadDoneRef.current = false; }, [userId]);

  const enrichedActivities = useMemo(
    () => activities.map(a => ({ ...a, unread: !seenSet.has(a.id) })),
    [activities, seenSet]
  );

  const unreadCount = useMemo(
    () => enrichedActivities.filter(a => a.unread).length,
    [enrichedActivities]
  );

  // Per-module unread summary so classroom cards can highlight new teacher posts/notes/assignments
  const moduleUnreadMap = useMemo(() => {
    const map = {};
    enrichedActivities.forEach(a => {
      if (!a.moduleId || !a.unread) return;
      if (!map[a.moduleId]) {
        map[a.moduleId] = {
          total: 0,
          stream: 0,
          classwork: 0,
          materials: 0,
          grades: 0,
          latestKind: a.kind,
          latestBadge: a.badge,
          latestTitle: a.title,
          latestAt: a.at,
        };
      }
      const entry = map[a.moduleId];
      entry.total += 1;
      if (a.tab === 'stream') entry.stream += 1;
      else if (a.tab === 'classwork') entry.classwork += 1;
      else if (a.tab === 'materials') entry.materials += 1;
      else if (a.tab === 'grades') entry.grades += 1;
    });
    return map;
  }, [enrichedActivities]);

  // Keep sidebar minimal: the topbar Notification Bell holds all details; sidebar only flags Classroom / Grading.
  useEffect(() => {
    if (!role) return;
    if (role === 'student') {
      const cls = enrichedActivities.filter(a => a.moduleId && a.unread).length;
      setUnseenCounts({ announcements: 0, mywork: 0, results: 0, classroom: cls, grading: 0 });
    } else if (role === 'teacher') {
      const sub = enrichedActivities.filter(a => a.kind === 'submission' && a.unread).length;
      setUnseenCounts({ announcements: 0, mywork: 0, results: 0, classroom: 0, grading: sub });
    }
  }, [enrichedActivities, role]);

  const markModuleTabSeen = useCallback((moduleId, tab) => {
    if (!moduleId) return;
    const ids = enrichedActivities
      .filter(a => a.moduleId === moduleId && (!tab || a.tab === tab) && a.unread)
      .map(a => a.id);
    if (ids.length > 0) markMultipleAsSeen(ids);
  }, [enrichedActivities, markMultipleAsSeen]);

  const markAllSeen = useCallback(() => {
    markMultipleAsSeen(activities.map(a => a.id));
  }, [activities, markMultipleAsSeen]);

  return (
    <NotificationContext.Provider
      value={{
        showToast,
        markAsSeen,
        markMultipleAsSeen,
        markModuleTabSeen,
        markAllSeen,
        refreshFeed: () => fetchFeed(true),
        unseenCounts,
        updateUnseen,
        getSeenIds,
        activities: enrichedActivities,
        unreadCount,
        moduleUnreadMap,
        feedLoading,
      }}
    >
      {children}

      {/* Offline Status Pill */}
      <AnimatePresence>
        {!isOnline && (
          <motion.div
            initial={{ opacity: 0, y: 50, x: '-50%' }}
            animate={{ opacity: 1, y: 0, x: '-50%' }}
            exit={{ opacity: 0, y: 50, x: '-50%', scale: 0.9 }}
            style={{
              position: 'fixed', bottom: 24, left: '50%', zIndex: 10000,
              background: 'var(--danger)', color: 'var(--on-primary)',
              padding: '10px 20px', borderRadius: '99px', fontSize: '13px', fontWeight: 600,
              display: 'flex', alignItems: 'center', gap: '10px',
              boxShadow: 'var(--shadow)', border: '1px solid var(--danger-line)', whiteSpace: 'nowrap'
            }}
          >
            <motion.span
              animate={{ opacity: [1, 0.4, 1] }}
              transition={{ repeat: Infinity, duration: 1.5 }}
              style={{ width: 8, height: 8, borderRadius: '50%', background: 'currentColor' }}
            />
            Offline
          </motion.div>
        )}
      </AnimatePresence>

      {/* Online Status Pill */}
      <AnimatePresence>
        {isOnline && showOnlineStatus && (
          <motion.div
            initial={{ opacity: 0, y: 50, x: '-50%' }}
            animate={{ opacity: 1, y: 0, x: '-50%' }}
            exit={{ opacity: 0, x: '-50%', scale: 0.9 }}
            style={{
              position: 'fixed', bottom: 24, left: '50%', zIndex: 10000,
              background: 'var(--success)', color: 'var(--on-primary)',
              padding: '10px 20px', borderRadius: '99px', fontSize: '13px', fontWeight: 600,
              display: 'flex', alignItems: 'center', gap: '10px',
              boxShadow: 'var(--shadow)', border: '1px solid var(--success-line)', whiteSpace: 'nowrap'
            }}
          >
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'currentColor' }} />
            Back online
          </motion.div>
        )}
      </AnimatePresence>

      {/* Toast UI */}
      <div
        style={{
          position: 'fixed',
          top: 'calc(env(safe-area-inset-top, 0px) + 64px)',
          left: 0,
          right: 0,
          zIndex: 9999,
          display: 'flex',
          justifyContent: 'center',
          padding: '0 12px',
          pointerEvents: 'none',
        }}
      >
        <AnimatePresence>
          {toast && (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, y: -24, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -16, scale: 0.94 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
              style={{
                pointerEvents: 'auto',
                width: '100%',
                maxWidth: '420px',
                background: 'var(--surface)',
                padding: '11px 14px',
                borderRadius: '14px',
                boxShadow: 'var(--shadow)',
                border: '1px solid var(--line-strong)',
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                boxSizing: 'border-box',
              }}
            >
              <div style={{
                width: '34px', height: '34px', borderRadius: '50%', background: 'var(--blue)',
                display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--on-primary)', flexShrink: 0
              }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M18 8a6 6 0 0 0-12 0c0 6-2 7-2 7h16s-2-1-2-7" />
                  <path d="M10 20a2 2 0 0 0 4 0" />
                </svg>
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                  New {toast.type}
                </div>
                <div style={{
                  fontSize: '13.5px',
                  lineHeight: 1.35,
                  color: 'var(--text)',
                  fontWeight: 500,
                  display: '-webkit-box',
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: 'vertical',
                  overflow: 'hidden',
                  wordBreak: 'break-word',
                }}>
                  {toast.message}
                </div>
              </div>
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => setToast(null)}
                style={{
                  border: 'none',
                  background: 'transparent',
                  cursor: 'pointer',
                  fontSize: '18px',
                  lineHeight: 1,
                  width: '28px',
                  height: '28px',
                  display: 'grid',
                  placeItems: 'center',
                  borderRadius: '8px',
                  color: 'var(--faint)',
                  flexShrink: 0,
                }}
              >
                ×
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </NotificationContext.Provider>
  );
};
