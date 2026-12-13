import React, { useState, useEffect, useRef } from 'react';
import { api } from '../../utils/api';
import { useAuth } from '../../context/AuthContext';
import { useTime } from '../../context/TimeContext';
import { useDraft, LEGACY_ANSWER_KEY } from '../../hooks/useDraft';
import {
  Btn, Badge, Input, Select, Textarea, Modal, ErrorMsg, Spinner,
  Notice, FileIcon, Linkify, TAGS, fmtBytes
} from './UI';
import SubmissionStatusCard from './SubmissionStatusCard';

// Kigali is UTC+2 all year. Convert between ISO and <input type=datetime-local> values.
export const toUTC = (val) => val ? new Date(val + ':00+02:00').toISOString() : null;
export const toLocalInput = (iso) => iso ? new Date(new Date(iso).getTime() + 2 * 3600 * 1000).toISOString().slice(0, 16) : '';

// ── COUNTDOWN COMPONENT ────────────────────────────────────────────────────────
export function Countdown({ workItem, onExpire }) {
  const { serverTime, now } = useTime();
  const firedExpireRef = useRef(false);
  const onExpireRef = useRef(onExpire);
  useEffect(() => { onExpireRef.current = onExpire; }, [onExpire]);

  const getStatus = () => {
    if (!serverTime) return null;
    const sNow = now();
    const opens = workItem.open_at ? new Date(workItem.open_at) : null;
    const personalEnd = workItem.attempt_expires_at ? new Date(workItem.attempt_expires_at) : null;
    const closes = workItem.close_at ? new Date(workItem.close_at) : null;
    const isFixed = Boolean(opens && closes);

    if (opens && opens > sNow) {
      return { label: 'Opens in:', target: opens, color: 'var(--warning)' };
    }
    if (isFixed) {
      if (closes > sNow) {
        return { label: 'Closes in:', target: closes, color: 'var(--danger)' };
      }
      return { expiredTarget: closes };
    }
    if (personalEnd) {
      if (personalEnd > sNow) {
        return { label: 'Your time left:', target: personalEnd, color: 'var(--danger)' };
      }
      return { expiredTarget: personalEnd };
    }
    if (closes) {
      if (closes > sNow) {
        return { label: 'Closes in:', target: closes, color: 'var(--danger)' };
      }
      return { expiredTarget: closes };
    }
    return null;
  };

  const status = getStatus();
  const hasExpired = Boolean(status && status.expiredTarget);

  useEffect(() => {
    if (hasExpired && !firedExpireRef.current) {
      firedExpireRef.current = true;
      if (onExpireRef.current) onExpireRef.current(workItem.id);
    } else if (!hasExpired) {
      firedExpireRef.current = false;
    }
  }, [hasExpired, workItem.id]);

  if (!serverTime) return null;

  if (!status || hasExpired) {
    if (!hasExpired && workItem.duration_minutes && !workItem.attempt_started_at && !(workItem.open_at && workItem.close_at)) {
      return (
        <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--blue)', marginTop: 6 }}>
          ⏱ Timer: {workItem.duration_minutes} min once opened
        </div>
      );
    }
    return null;
  }

  const diff = status.target.getTime() - now().getTime();
  if (diff <= 0) return null;

  const h = Math.floor(diff / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  const s = Math.floor((diff % 60000) / 1000);

  return (
    <div style={{ fontSize: 12, fontWeight: 700, color: status.color, marginTop: 6, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
      <span>{status.label}</span>
      <span style={{ fontFamily: 'monospace', background: 'var(--surface)', padding: '2px 6px', borderRadius: 4, border: `1px solid ${status.color}` }}>
        {h.toString().padStart(2, '0')}:{m.toString().padStart(2, '0')}:{s.toString().padStart(2, '0')}
      </span>
      {workItem.duration_minutes && !workItem.attempt_started_at && !(workItem.open_at && workItem.close_at) && (
        <span style={{ color: 'var(--muted)', fontWeight: 500 }}>· {workItem.duration_minutes} min limit</span>
      )}
    </div>
  );
}

// A stable UUID per submit attempt; retries reuse it so a lost response cannot
// create a second submission.
function makeSubmissionKey() {
  try {
    const c = window.crypto || window.msCrypto;
    if (c && typeof c.randomUUID === 'function') return c.randomUUID();
    if (c && typeof c.getRandomValues === 'function') {
      const b = new Uint8Array(16);
      c.getRandomValues(b);
      b[6] = (b[6] & 0x0f) | 0x40;
      b[8] = (b[8] & 0x3f) | 0x80;
      const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
      return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
    }
  } catch { /* fall back below */ }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.floor(Math.random() * 16);
    const v = c === 'x' ? r : ((r & 0x3) | 0x8);
    return v.toString(16);
  });
}

// Lock background scroll safely on iOS Safari and keep full-screen fixed overlays
// sized to visualViewport so opening the virtual keyboard does not bounce the page.
function useMobileOverlayViewport(overlayRef) {
  useEffect(() => {
    const body = document.body;
    const html = document.documentElement;
    const scrollY = window.scrollY || window.pageYOffset || 0;
    const prevBodyStyle = {
      overflow: body.style.overflow,
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      right: body.style.right,
      width: body.style.width,
    };
    const prevHtmlScroll = html.style.scrollBehavior;

    html.style.scrollBehavior = 'auto';
    body.style.overflow = 'hidden';
    body.style.position = 'fixed';
    body.style.top = `-${scrollY}px`;
    body.style.left = '0';
    body.style.right = '0';
    body.style.width = '100%';

    const syncViewport = () => {
      const el = overlayRef.current;
      const vv = window.visualViewport;
      if (!el || !vv) return;
      el.style.top = `${Math.max(0, vv.offsetTop)}px`;
      el.style.height = `${vv.height}px`;
      el.style.bottom = 'auto';
    };

    syncViewport();
    const vv = window.visualViewport;
    if (vv) {
      vv.addEventListener('resize', syncViewport);
      vv.addEventListener('scroll', syncViewport);
    }

    return () => {
      if (vv) {
        vv.removeEventListener('resize', syncViewport);
        vv.removeEventListener('scroll', syncViewport);
      }
      body.style.overflow = prevBodyStyle.overflow;
      body.style.position = prevBodyStyle.position;
      body.style.top = prevBodyStyle.top;
      body.style.left = prevBodyStyle.left;
      body.style.right = prevBodyStyle.right;
      body.style.width = prevBodyStyle.width;
      window.scrollTo(0, scrollY);
      html.style.scrollBehavior = prevHtmlScroll;
    };
  }, [overlayRef]);
}

// ── WORK MODAL (student: multiple choice / written / mixed) ────────────────────
export function WorkModal({ workItem, onClose }) {
  const { now } = useTime();
  const { currentUser } = useAuth();
  const [qs, setQs] = useState([]);
  const [loading, setLoading] = useState(true);
  const { answers, setAnswer, clearDraft, saveState } = useDraft(
    workItem.id,
    currentUser?.id,
    loading ? null : qs.map(q => q.id)
  );
  const [content, setContent] = useState('');
  const [file, setFile] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const [result, setResult] = useState(null);
  const [visibility, setVisibility] = useState({ revealAnswers: false, showScoreImmediately: false });
  const [submittedAnswers, setSubmittedAnswers] = useState(null);
  const [correct, setCorrect] = useState(null);
  const [submitFailed, setSubmitFailed] = useState('');
  const [timing, setTiming] = useState(null);
  const [expired, setExpired] = useState(false);
  const [checkingReopen, setCheckingReopen] = useState(false);
  const [reopenNotice, setReopenNotice] = useState('');
  const [timeLeft, setTimeLeft] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState('');
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);
  const [waiting, setWaiting] = useState(false);
  const examRef = useRef(null);
  const timerRef = useRef(null);
  const draftSyncTimerRef = useRef(null);
  const serverOffsetRef = useRef(null);
  const serverDraftRef = useRef(null);
  const hydratedServerDraftRef = useRef(false);
  const resultRef = useRef(null);
  const qsRef = useRef([]);
  const answersRef = useRef({});
  const contentRef = useRef('');
  const fileRef = useRef(null);
  const sendingRef = useRef(false);
  const waitingRef = useRef(false);
  const expiredRef = useRef(false);
  const attemptKeyRef = useRef(null);

  useEffect(() => { expiredRef.current = expired; }, [expired]);
  useEffect(() => { resultRef.current = result; }, [result]);
  useEffect(() => { qsRef.current = qs; }, [qs]);
  useMobileOverlayViewport(examRef);

  useEffect(() => { answersRef.current = answers; }, [answers]);

  const flushServerDraft = (immediate = false) => {
    if (expiredRef.current || resultRef.current || sendingRef.current) return;
    if (draftSyncTimerRef.current) {
      clearTimeout(draftSyncTimerRef.current);
      draftSyncTimerRef.current = null;
    }
    const send = () => {
      if (expiredRef.current || resultRef.current) return;
      const payload = qsRef.current.length ? JSON.stringify(answersRef.current) : contentRef.current;
      api.student.saveDraft(workItem.id, payload).catch(e => {
        if (/expired|closed|locked/i.test(e.message || '')) {
          expiredRef.current = true;
          setExpired(true);
          setConfirm(false);
          setTimeLeft(0);
        }
      });
    };
    if (immediate) send();
    else draftSyncTimerRef.current = setTimeout(send, 400);
  };

  const handleAnswer = (id, value, immediateSync = false) => {
    if (expiredRef.current) return;
    answersRef.current = { ...answersRef.current, [id]: value };
    setAnswer(id, value);
    flushServerDraft(immediateSync);
  };

  useEffect(() => {
    api.student.getQuestions(workItem.id)
      .then(d => {
        if (d.serverTime) {
          serverOffsetRef.current = new Date(d.serverTime).getTime() - Date.now();
        }
        serverDraftRef.current = d.draftContent ?? null;
        setQs(d.questions || []);
        const t = d.timing || null;
        setTiming(t);
        const isExp = Boolean(t?.expired);
        setExpired(isExp);
        expiredRef.current = isExp;
        setLoading(false);
      })
      .catch(e => {
        if (/already submitted/i.test(e.message || '')) clearDraft();
        setErr(e.message); setLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workItem.id, clearDraft]);

  // Hydrate from server draft if local storage has no saved answers (e.g. page refresh / new device)
  useEffect(() => {
    if (loading || hydratedServerDraftRef.current) return;
    hydratedServerDraftRef.current = true;
    const serverDraft = serverDraftRef.current;
    if (!serverDraft) return;
    if (Object.keys(answersRef.current || {}).length > 0) return;

    if (qs.length > 0) {
      try {
        const parsed = JSON.parse(serverDraft);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          for (const [k, v] of Object.entries(parsed)) {
            answersRef.current = { ...answersRef.current, [k]: v };
            setAnswer(k, v);
          }
        }
      } catch { /* ignore malformed server draft */ }
    } else if (typeof serverDraft === 'string' && serverDraft) {
      answersRef.current = { [LEGACY_ANSWER_KEY]: serverDraft };
      setAnswer(LEGACY_ANSWER_KEY, serverDraft);
      setContent(serverDraft);
      contentRef.current = serverDraft;
    }
  }, [loading, qs.length, setAnswer]);

  useEffect(() => {
    if (loading || qs.length) return;
    const value = answers[LEGACY_ANSWER_KEY];
    const text = typeof value === 'string' ? value : '';
    if (text !== contentRef.current) {
      setContent(text);
      contentRef.current = text;
    }
  }, [answers, loading, qs.length]);

  useEffect(() => {
    const onHide = () => {
      if (document.hidden) flushServerDraft(true);
    };
    const onUnload = () => flushServerDraft(true);
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onUnload);
    return () => {
      if (draftSyncTimerRef.current) clearTimeout(draftSyncTimerRef.current);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onUnload);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workItem.id]);

  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  const getAttemptKey = () => {
    if (!attemptKeyRef.current) attemptKeyRef.current = makeSubmissionKey();
    return attemptKeyRef.current;
  };

  const cancelWaiting = () => {
    waitingRef.current = false;
    setWaiting(false);
    setErr('');
  };

  const checkReopened = async (silent = false) => {
    if (!silent) setCheckingReopen(true);
    try {
      const d = await api.student.getQuestions(workItem.id);
      const t = d.timing || null;
      const isExp = Boolean(t?.expired);
      setTiming(t);
      setExpired(isExp);
      expiredRef.current = isExp;
      if (d.questions && d.questions.length > 0 && qs.length === 0) setQs(d.questions);
      if (!isExp) {
        setErr('');
        setReopenNotice('Reopened! Your saved answers are still here — you can edit and submit now.');
      }
    } catch (e) {
      if (!silent) setErr(e.message);
    } finally {
      if (!silent) setCheckingReopen(false);
    }
  };

  useEffect(() => {
    if (!expired || result) return undefined;
    const poll = setInterval(() => {
      if (!document.hidden) checkReopened(true);
    }, 12000);
    return () => clearInterval(poll);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expired, result, workItem.id]);

  const sendSubmission = async () => {
    if (sendingRef.current || result || expiredRef.current) {
      if (expiredRef.current) setConfirm(false);
      return;
    }
    const submissionKey = getAttemptKey();
    sendingRef.current = true;
    setSubmitting(true);
    setErr('');

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), 15000) : null;
    try {
      const payload = qs.length ? JSON.stringify(answersRef.current) : contentRef.current;
      let res;
      if (fileRef.current) {
        const fd = new FormData();
        fd.append('workItemId', workItem.id);
        fd.append('content', payload);
        fd.append('submissionKey', submissionKey);
        fd.append('file', fileRef.current);
        res = await api.student.submit(fd, controller ? controller.signal : undefined);
      } else {
        res = await api.student.submit(
          { workItemId: workItem.id, content: payload, submissionKey },
          controller ? controller.signal : undefined
        );
      }
      setSubmittedAnswers({ ...answersRef.current });
      setResult(res.submission);
      setCorrect(res.correctAnswers || null);
      setVisibility(res.visibility || {
        revealAnswers: !!(res.correctAnswers && Object.keys(res.correctAnswers).length > 0),
        showScoreImmediately: res.submission?.score !== null && res.submission?.score !== undefined,
      });
      setSubmitFailed('');
      setConfirm(false);
      waitingRef.current = false;
      setWaiting(false);
      clearInterval(timerRef.current);
      clearDraft();
    } catch (e) {
      setConfirm(false);
      if (/expired|closed/i.test(e.message || '')) {
        setExpired(true);
        expiredRef.current = true;
        setTimeLeft(0);
        setErr('');
      } else {
        setSubmitFailed('Not sent yet. Your answers are safely saved on this device. Check your connection and try again.');
      }
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
      sendingRef.current = false;
      setSubmitting(false);
    }
  };

  const doSubmit = () => {
    if (sendingRef.current || waitingRef.current || result || expiredRef.current) {
      if (expiredRef.current) setConfirm(false);
      return;
    }
    getAttemptKey();
    if (!online) {
      waitingRef.current = true;
      setWaiting(true);
      setConfirm(false);
      setErr('');
      return;
    }
    sendSubmission();
  };

  useEffect(() => {
    if (online && waitingRef.current && !sendingRef.current && !result && !expiredRef.current) {
      waitingRef.current = false;
      setWaiting(false);
      sendSubmission();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online]);

  const effectiveExpiresAt = timing?.mode === 'fixed'
    ? (timing?.closeAt || workItem.close_at || null)
    : (timing?.expiresAt || workItem.close_at || null);

  useEffect(() => {
    if (loading || !effectiveExpiresAt || result) {
      if (!effectiveExpiresAt) setTimeLeft(null);
      return undefined;
    }
    const currentServerNow = () => (serverOffsetRef.current !== null
      ? new Date(Date.now() + serverOffsetRef.current)
      : now());
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((new Date(effectiveExpiresAt).getTime() - currentServerNow().getTime()) / 1000));
      setTimeLeft(remaining);
      if (remaining <= 0) {
        clearInterval(timerRef.current);
        if (draftSyncTimerRef.current) {
          clearTimeout(draftSyncTimerRef.current);
          draftSyncTimerRef.current = null;
        }
        setExpired(true);
        expiredRef.current = true;
        setConfirm(false);
        setWaiting(false);
        waitingRef.current = false;
      }
    };
    tick();
    timerRef.current = setInterval(tick, 1000);
    return () => clearInterval(timerRef.current);
  }, [loading, effectiveExpiresAt, result]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickFile = (e) => {
    if (expiredRef.current) return;
    const f = e.target.files && e.target.files[0];
    if (!f) { setFile(null); fileRef.current = null; return; }
    if (f.size > 10 * 1024 * 1024) { setErr('That file is larger than 10 MB.'); e.target.value = ''; return; }
    setErr(''); setFile(f); fileRef.current = f;
  };

  const fmtTime = s => {
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;
    return hrs > 0
      ? `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
      : `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };
  const answerCount = Object.values(answers).filter(v => v !== undefined && v !== '').length;
  const hasWritten = qs.some(q => q.question_type === 'open');
  const reviewAnswers = submittedAnswers || answers;

  const showAnswerReview = Boolean(
    visibility?.revealAnswers && correct && Object.keys(correct).length > 0 && qs.length > 0
  );

  const headerSub = [
    workItem.module_name,
    expired ? 'Time expired · waiting for teacher' : (!loading && !result && !submitFailed && (qs.length ? `${answerCount}/${qs.length} answered` : (content.trim() ? 'Draft ready' : 'Written assignment'))),
  ].filter(Boolean).join(' · ');

  return (
    <div ref={examRef} className="gc-exam" role="dialog" aria-modal="true" aria-label={workItem.title}>
      <header className="gc-exam-header">
        <div className="gc-studio-header-left">
          <button type="button" className="gc-studio-close" onClick={onClose} aria-label="Exit assignment">×</button>
          <div className="gc-studio-icon" aria-hidden="true">📋</div>
          <div style={{ minWidth: 0 }}>
            <h2 className="gc-exam-title">{workItem.title}</h2>
            {headerSub && <div className="gc-studio-sub">{headerSub}</div>}
          </div>
        </div>
        {(timeLeft !== null || expired) && !result && (
          <div className={`gc-exam-timer${expired || timeLeft < 60 ? ' danger' : ''}`}>
            <span>{expired ? 'Status' : (timing?.mode === 'fixed' ? 'Closes in' : 'Time left')}</span>
            <strong>{expired ? 'EXPIRED' : fmtTime(timeLeft)}</strong>
          </div>
        )}
      </header>

      <main className="gc-exam-body">
        {loading ? (
          <div className="gc-exam-center"><Spinner /></div>
        ) : result ? (
          showAnswerReview ? (
            <div>
              <SubmissionStatusCard
                status="success"
                title="Submitted & Graded!"
                message="Your answers have been recorded. Review your results below."
                score={result.score}
                maxScore={result.max_score}
                hasOpen={hasWritten}
                onClose={onClose}
              />
              <div className="q-divider" style={{ textAlign: 'left', marginTop: 22 }}>Answer Review</div>
              <div style={{ textAlign: 'left' }}>
                {qs.map((q, i) => {
                  const picked = reviewAnswers[q.id];
                  const shown = q.question_type === 'open'
                    ? (picked || 'No answer')
                    : (Number.isInteger(picked) ? (q.options || [])[picked] : 'Not answered');
                  const isRight = q.question_type !== 'open' && picked === correct[q.id];
                  return (
                    <div key={q.id} style={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 10, padding: 12, marginBottom: 10, textAlign: 'left' }}>
                      <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--navy)', marginBottom: 4 }}>{i + 1}. {q.question_text}</div>
                      <div style={{ fontSize: 12.5, color: q.question_type === 'open' ? 'var(--muted)' : (isRight ? 'var(--success)' : 'var(--danger)') }}>
                        {shown}{q.question_type !== 'open' && !isRight && correct[q.id] !== undefined ? ` · Correct: ${(q.options || [])[correct[q.id]]}` : ''}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="gc-exam-center">
              <div className="gc-exam-focus-card">
                <SubmissionStatusCard
                  status="success"
                  score={visibility?.showScoreImmediately ? result.score : null}
                  maxScore={result.max_score}
                  hasOpen={hasWritten}
                  message={
                    (visibility?.showScoreImmediately && result.score !== null
                      ? 'Your assignment has been recorded and your MCQ score is shown above.'
                      : 'Your work has been safely recorded and sent to your teacher. You are all set!')
                  }
                  onClose={onClose}
                />
              </div>
            </div>
          )
        ) : submitFailed ? (
          <div className="gc-exam-center">
            <div className="gc-exam-focus-card">
              <SubmissionStatusCard
                status="error"
                message={submitFailed}
                onRetry={() => { setSubmitFailed(''); doSubmit(); }}
                onBack={() => setSubmitFailed('')}
              />
            </div>
          </div>
        ) : confirm ? (
          <div className="gc-exam-center">
            <div className="gc-exam-confirm">
              <div className="gc-exam-confirm-badge" aria-hidden="true">🔒</div>
              <h3 style={{ fontSize: 19, fontWeight: 700, color: 'var(--navy)', margin: '0 0 8px' }}>Ready to submit?</h3>
              <p style={{ fontSize: 14, color: 'var(--muted)', margin: '0 0 18px', lineHeight: 1.55 }}>
                Once submitted, you <strong>cannot</strong> go back or edit. Your work will be locked permanently.
              </p>
              {file && (
                <div className="gc-exam-confirm-file">Attached: {file.name} ({fmtBytes(file.size)})</div>
              )}
              <ErrorMsg message={err} />
              <div style={{ display: 'flex', gap: 10, justifyContent: 'center', marginTop: 18 }}>
                <Btn variant="secondary" onClick={() => setConfirm(false)}>Go back</Btn>
                <Btn onClick={doSubmit} loading={submitting}>Yes, submit</Btn>
              </div>
            </div>
          </div>
        ) : (
          <div className="gc-exam-sheet">
            {expired && (
              <div className="gc-exam-expired-banner" role="status">
                <div style={{ fontSize: 22, lineHeight: 1 }} aria-hidden="true">⏳</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--danger)' }}>
                    Time expired — Editing is locked
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--text)', marginTop: 3, lineHeight: 1.45 }}>
                    Your saved answers are kept. Waiting for your teacher to reopen this work.
                  </div>
                </div>
                <Btn size="sm" variant="secondary" loading={checkingReopen} onClick={() => checkReopened(false)}>
                  Check if Reopened
                </Btn>
              </div>
            )}
            {!expired && reopenNotice && (
              <Notice tone="info">{reopenNotice}</Notice>
            )}
            <div
              aria-live="polite"
              style={{
                fontSize: 12,
                lineHeight: '18px',
                minHeight: 18,
                marginBottom: 12,
                color: saveState === 'error' ? 'var(--danger)' : 'var(--faint)',
                visibility: (saveState === 'error' || saveState === 'saved' || saveState === 'saving' || !online) ? 'visible' : 'hidden',
              }}
            >
              {saveState === 'error'
                ? 'Could not save draft on this device'
                : !online
                  ? 'Offline. Your answers are safe on this device'
                  : saveState === 'saving'
                    ? 'Saving on this device…'
                    : saveState === 'saved'
                      ? 'Saved on this device'
                      : '\u00A0'}
            </div>
            {waiting && !expired && (
              <div style={{ border: '1px solid var(--line)', borderRadius: 10, padding: '12px 14px', marginBottom: 14, background: 'var(--surface)' }}>
                <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--navy)' }}>Waiting for connection</div>
                <div style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 3 }}>
                  Your answers are saved on this device. They will be sent automatically when you are online.
                </div>
                <Btn variant="secondary" size="sm" style={{ marginTop: 8 }} onClick={cancelWaiting}>Cancel waiting</Btn>
              </div>
            )}
            {(timing?.allowLate || (workItem.deadline && new Date(workItem.deadline) < now())) && !expired && (
              <div style={{ fontSize: 12.5, color: 'var(--warning)', marginBottom: 12 }}>
                {timing?.allowLate
                  ? 'Late window is active. Submitting now will mark your work as Late.'
                  : 'Past due date — your submission will be marked as Late.'}
              </div>
            )}
            <ErrorMsg message={err} />
            {(workItem.instructions || workItem.task) && (
              <div style={{ marginBottom: 16 }}>
                <span className="section-label">Instructions</span>
                <div className="instructions-box">
                  {workItem.instructions ? <Linkify text={workItem.instructions} /> : workItem.task}
                </div>
              </div>
            )}
            {qs.length > 0 ? (
              <>
                <div className="q-divider">Questions ({qs.length})</div>
                {qs.map((q, qi) => (
                  <div key={q.id} className="q-card" style={{ opacity: expired ? 0.8 : 1 }}>
                    <div className="q-card-head" style={{ marginBottom: q.question_type === 'open' ? 8 : 12 }}>
                      <span className="q-number">{qi + 1}</span>
                      <div className="q-text">{q.question_text}</div>
                      <span style={{
                        marginLeft: 'auto', flex: 'none', fontSize: 10, fontWeight: 700, whiteSpace: 'nowrap',
                        color: q.question_type === 'open' ? 'var(--warning)' : 'var(--blue)'
                      }}>
                        {q.question_type === 'open' ? `Written · ${q.points} mark${q.points === 1 ? '' : 's'}` : `MCQ · ${q.points} mark${q.points === 1 ? '' : 's'}`}
                      </span>
                    </div>
                    {q.question_type === 'open' ? (
                      <textarea value={answers[q.id] || ''} onChange={e => handleAnswer(q.id, e.target.value)} rows={4}
                        disabled={expired}
                        placeholder="Write your answer here..."
                        style={{ width: '100%', padding: '10px 12px', borderRadius: 8, fontSize: 14, border: '1.5px solid var(--line)', outline: 'none', resize: 'vertical', fontFamily: 'inherit', boxSizing: 'border-box' }} />
                    ) : (q.options || []).map((opt, oi) => (
                      <label key={oi} className={`q-option${answers[q.id] === oi ? ' selected' : ''}`}>
                        <input type="radio" name={`q-${q.id}`} checked={answers[q.id] === oi} disabled={expired} onChange={() => handleAnswer(q.id, oi, true)} />
                        <span>{opt}</span>
                      </label>
                    ))}
                  </div>
                ))}
              </>
            ) : (
              <div style={{ marginBottom: 16 }}>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--muted)', marginBottom: 6, textTransform: 'uppercase' }}>Your Answer</label>
                <textarea value={content} onChange={e => { setContent(e.target.value); contentRef.current = e.target.value; handleAnswer(LEGACY_ANSWER_KEY, e.target.value); }} rows={8}
                  disabled={expired}
                  placeholder="Write your answer here..."
                  style={{ width: '100%', padding: '12px 14px', borderRadius: 10, fontSize: 14, border: '1.5px solid var(--line)', outline: 'none', resize: 'vertical', fontFamily: 'inherit', boxSizing: 'border-box' }} />
              </div>
            )}
            <div style={{ marginBottom: 18 }}>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--muted)', marginBottom: 5, textTransform: 'uppercase' }}>Attach a file (optional)</label>
              <input type="file" onChange={pickFile} disabled={expired} accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.png,.jpg,.jpeg,.zip" style={{ fontSize: 14, maxWidth: '100%' }} />
              <div style={{ fontSize: 11.5, color: 'var(--faint)', marginTop: 4 }}>PDF, Word, PowerPoint, Excel, text, image or ZIP · max 10 MB</div>
              <div style={{ fontSize: 11.5, color: 'var(--faint)', marginTop: 2 }}>Files are not saved in the draft. Re-attach if you refresh.</div>
              {file && <div style={{ fontSize: 12.5, color: 'var(--text)', marginTop: 4 }}>File: {file.name} ({fmtBytes(file.size)})</div>}
            </div>
            <div className="gc-exam-footer">
              <span style={{ fontSize: 13.5, color: expired ? 'var(--danger)' : 'var(--muted)', fontWeight: 500 }}>
                {expired
                  ? 'Submissions locked until teacher reopens'
                  : (qs.length ? `${answerCount}/${qs.length} answered` : (content.length ? 'Answer ready' : 'No answer typed'))}
              </span>
              <Btn size="lg" disabled={expired || waiting} onClick={() => {
                if (expiredRef.current) return;
                if (!file && (qs.length ? answerCount === 0 : !content.trim())) {
                  setErr('Answer at least one question or attach a file first.'); return;
                }
                setErr(''); setConfirm(true);
              }}>{expired ? 'Locked (Time Expired)' : (waiting ? 'Waiting for connection' : 'Submit Work')}</Btn>
            </div>
            {hasWritten && <p style={{ fontSize: 11.5, color: 'var(--faint)', marginTop: 10 }}>Written answers are graded by your teacher after you submit.</p>}
          </div>
        )}
      </main>
    </div>
  );
}

// ── QUESTION BUILDER (teacher: MCQ + written mix) ──────────────────────────────
const blankQuestion = (questionType = 'mcq') => ({
  questionText: '', questionType, points: 1,
  options: ['', '', '', ''], correctOption: 0,
});
export const questionPoints = (list) => list.reduce((sum, q) => sum + (parseInt(q.points, 10) || 1), 0);

export function questionProblem(list) {
  for (let i = 0; i < list.length; i++) {
    const q = list[i];
    if (!String(q.questionText || '').trim()) return `Question ${i + 1} needs text.`;
    if (!Number.isInteger(Number(q.points)) || Number(q.points) < 1) return `Question ${i + 1} needs at least 1 mark.`;
    if (q.questionType === 'open') continue;
    const opts = (q.options || []).map(o => String(o || '').trim());
    if (opts.filter(Boolean).length < 2) return `Question ${i + 1} needs at least two options.`;
    if (opts.some((o, oi) => !o && oi <= Math.max(...opts.map((v, vi) => v ? vi : -1)))) {
      return `Question ${i + 1} has an empty option between filled ones.`;
    }
    if (!Number.isInteger(Number(q.correctOption)) || Number(q.correctOption) < 0 || Number(q.correctOption) >= opts.length) {
      return `Choose the correct option for question ${i + 1}.`;
    }
  }
  return '';
}

export function QuestionBuilder({ questions, onChange }) {
  const add = (type) => onChange(q => [...q, blankQuestion(type)]);
  const update = (i, k, v) => onChange(q => q.map((x, idx) => idx === i ? { ...x, [k]: v } : x));
  const setOption = (qi, oi, v) => onChange(q => q.map((x, idx) => idx === qi
    ? { ...x, options: x.options.map((o, oi2) => oi2 === oi ? v : o) } : x));
  const addOption = (qi) => onChange(q => q.map((x, idx) => idx === qi && x.options.length < 6
    ? { ...x, options: [...x.options, ''] } : x));
  const removeOption = (qi, oi) => onChange(q => q.map((x, idx) => {
    if (idx !== qi || x.options.length <= 2) return x;
    const nextOpts = x.options.filter((_, idx2) => idx2 !== oi);
    let nextCorrect = Number(x.correctOption);
    if (nextCorrect === oi) nextCorrect = 0;
    else if (nextCorrect > oi) nextCorrect -= 1;
    return { ...x, options: nextOpts, correctOption: nextCorrect };
  }));
  const move = (i, dir) => onChange(q => {
    const j = i + dir;
    if (j < 0 || j >= q.length) return q;
    const copy = [...q];
    [copy[i], copy[j]] = [copy[j], copy[i]];
    return copy;
  });
  const remove = (i) => onChange(q => q.filter((_, idx) => idx !== i));

  return (
    <div>
      {questions.length === 0 ? (
        <div style={{ padding: '18px 16px', borderRadius: 10, border: '1px dashed var(--line-strong)', background: 'var(--surface-2)', textAlign: 'center', marginBottom: 14 }}>
          <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--navy)', marginBottom: 4 }}>No questions added yet</div>
          <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: 0 }}>
            Students will get a written answer box + optional file upload. Add questions below for MCQ, written, or a mix.
          </p>
        </div>
      ) : (
        questions.map((q, qi) => (
          <div key={qi} className="q-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
              <span className="q-number">{qi + 1}</span>
              <span style={{
                fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.4px',
                color: q.questionType === 'open' ? 'var(--warning)' : 'var(--blue)'
              }}>
                {q.questionType === 'open' ? 'Written answer' : 'Multiple choice'}
              </span>
              <label style={{ marginLeft: 'auto', fontSize: 11.5, color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
                Points
                <input type="number" min="1" max="100" value={q.points}
                  onChange={e => update(qi, 'points', e.target.value)}
                  style={{ width: 56, padding: '4px 7px', borderRadius: 6, border: '1.5px solid var(--line)', fontSize: 12 }} />
              </label>
              <div style={{ display: 'flex', gap: 4 }}>
                <Btn size="sm" variant="ghost" disabled={qi === 0} onClick={() => move(qi, -1)} title="Move up">↑</Btn>
                <Btn size="sm" variant="ghost" disabled={qi === questions.length - 1} onClick={() => move(qi, 1)} title="Move down">↓</Btn>
                <Btn size="sm" variant="danger" onClick={() => remove(qi)}>Remove</Btn>
              </div>
            </div>
            <Textarea label="Question" value={q.questionText} onChange={e => update(qi, 'questionText', e.target.value)}
              placeholder="Enter the question..." rows={2} maxLength={1000} />
            {q.questionType === 'mcq' ? (
              <div style={{ marginTop: 4 }}>
                {q.options.map((opt, oi) => (
                  <div key={oi} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                    <input type="radio" name={`correct-${qi}`} checked={Number(q.correctOption) === oi}
                      onChange={() => update(qi, 'correctOption', oi)} style={{ accentColor: 'var(--blue)', cursor: 'pointer' }}
                      title="Mark as correct answer" />
                    <input value={opt} onChange={e => setOption(qi, oi, e.target.value)} placeholder={`Option ${oi + 1}`}
                      style={{ flex: 1, padding: '7px 10px', borderRadius: 7, border: '1.5px solid var(--line)', fontSize: 13, outline: 'none' }} />
                    {Number(q.correctOption) === oi && <span style={{ fontSize: 11, color: 'var(--success)', fontWeight: 700, whiteSpace: 'nowrap' }}>✓ Correct</span>}
                    {q.options.length > 2 && (
                      <button type="button" onClick={() => removeOption(qi, oi)} title="Remove option"
                        style={{ border: 'none', background: 'transparent', color: 'var(--faint)', cursor: 'pointer', fontSize: 16, padding: '2px 5px' }}>
                        ×
                      </button>
                    )}
                  </div>
                ))}
                {q.options.length < 6 && (
                  <button type="button" onClick={() => addOption(qi)}
                    style={{ border: 'none', background: 'none', color: 'var(--blue)', fontSize: 12, fontWeight: 600, cursor: 'pointer', padding: '4px 0', marginTop: 2 }}>
                    + Add option
                  </button>
                )}
              </div>
            ) : (
              <p style={{ fontSize: 12, color: 'var(--faint)', margin: '2px 0 0' }}>Students type their answer; you grade it in Grading.</p>
            )}
          </div>
        ))
      )}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <Btn size="sm" variant="secondary" onClick={() => add('mcq')}>+ Multiple choice</Btn>
        <Btn size="sm" variant="secondary" onClick={() => add('open')}>+ Written answer</Btn>
      </div>
    </div>
  );
}

// ── GOOGLE CLASSROOM-STYLE ASSIGNMENT STUDIO (Create & Edit) ───────────────────
function WorkStudio({ mode, work = null, modules = [], defaultModuleId = '', classroomLabel = '', onClose, onSaved }) {
  const studioRef = useRef(null);
  useMobileOverlayViewport(studioRef);
  const isEdit = mode === 'edit';
  const locked = isEdit && Number(work?.submission_count || 0) > 0;

  const [form, setForm] = useState(() => isEdit ? {
    title: work.title || '',
    instructions: work.instructions || '',
    moduleId: work.module_id || defaultModuleId || '',
    maxScore: String(work.max_score || 20),
    deadline: toLocalInput(work.deadline),
    openAt: toLocalInput(work.open_at),
    closeAt: toLocalInput(work.close_at),
    durationMinutes: work.duration_minutes ? String(work.duration_minutes) : '',
    revealAnswers: Boolean(work.reveal_answers),
    showScoreImmediately: Boolean(work.show_score_immediately),
  } : {
    title: '',
    instructions: '',
    moduleId: defaultModuleId || '',
    maxScore: '20',
    deadline: '',
    openAt: '',
    closeAt: '',
    durationMinutes: '',
    revealAnswers: false,
    showScoreImmediately: false,
  });

  const [qs, setQs] = useState([]);
  const [showWindow, setShowWindow] = useState(() => isEdit && !!(work?.open_at || work?.close_at || work?.duration_minutes));
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  useEffect(() => {
    if (!isEdit) return undefined;
    api.teacher.getQuestions(work.id)
      .then(d => setQs((d.questions || []).map(q => ({
        questionText: q.question_text,
        questionType: q.question_type || 'mcq',
        points: q.points || 1,
        options: (q.options && q.options.length >= 2) ? q.options : ['', '', '', ''],
        correctOption: q.correct_option || 0,
      }))))
      .catch(() => {});
    return undefined;
  }, [isEdit, work?.id]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const totalPoints = qs.length ? questionPoints(qs) : (parseInt(form.maxScore, 10) || (isEdit ? work.max_score : 20));

  const handleSave = async () => {
    setErr('');
    if (!form.title.trim() || form.title.trim().length < 2) return setErr('Give this assignment a title (at least 2 characters).');
    if (!isEdit && !form.moduleId) return setErr('Select a module / class.');
    const problem = locked ? null : questionProblem(qs);
    if (problem) return setErr(problem);

    const revealAnswers = Boolean(form.revealAnswers);
    const showScoreImmediately = revealAnswers || Boolean(form.showScoreImmediately);

    const durationMinutes = form.durationMinutes ? parseInt(form.durationMinutes, 10) : null;
    if (durationMinutes !== null && (isNaN(durationMinutes) || durationMinutes < 1 || durationMinutes > 600)) {
      return setErr('Time limit must be between 1 and 600 minutes.');
    }

    const hasOpen = Boolean(form.openAt);
    const hasClose = Boolean(form.closeAt);
    if (hasOpen && hasClose && durationMinutes !== null) {
      return setErr('Use either a fixed session (Opens At + Closes At) or a Time Limit — not all three.');
    }
    if (hasOpen && hasClose) {
      const openMs = new Date(toUTC(form.openAt)).getTime();
      const closeMs = new Date(toUTC(form.closeAt)).getTime();
      if (closeMs <= openMs) {
        return setErr('Closing time must be after opening time.');
      }
    }
    if (hasOpen && !hasClose && durationMinutes === null) {
      return setErr('Opens At needs either Closes At (fixed session) or a Time Limit (individual timer after opening).');
    }
    if (hasClose && !hasOpen && durationMinutes === null) {
      return setErr('Closes At needs a Time Limit. Without a Time Limit, set both Opens At and Closes At.');
    }

    setSaving(true);
    try {
      if (isEdit) {
        await api.teacher.updateWorkItem(work.id, {
          title: form.title.trim(),
          instructions: form.instructions.trim(),
          maxScore: totalPoints,
          deadline: toUTC(form.deadline),
          openAt: toUTC(form.openAt),
          closeAt: toUTC(form.closeAt),
          durationMinutes,
          revealAnswers,
          showScoreImmediately,
        });
        if (!locked) await api.teacher.saveQuestions(work.id, qs);
      } else {
        const wi = await api.teacher.createWorkItem({
          moduleId: form.moduleId,
          type: 'assignment',
          title: form.title.trim(),
          instructions: form.instructions.trim(),
          maxScore: totalPoints,
          deadline: toUTC(form.deadline),
          openAt: toUTC(form.openAt),
          closeAt: toUTC(form.closeAt),
          durationMinutes,
          revealAnswers,
          showScoreImmediately,
        });
        if (qs.length) await api.teacher.saveQuestions(wi.workItem.id, qs);
      }
      onSaved();
    } catch (e) {
      setErr(e.message);
      setSaving(false);
    }
  };

  return (
    <div ref={studioRef} className="gc-studio" role="dialog" aria-modal="true" aria-label={isEdit ? 'Edit Assignment' : 'Create Assignment'}>
      <header className="gc-studio-header">
        <div className="gc-studio-header-left">
          <button type="button" className="gc-studio-close" onClick={onClose} aria-label="Close">×</button>
          <div className="gc-studio-icon" aria-hidden="true">📋</div>
          <div style={{ minWidth: 0 }}>
            <h2 className="gc-studio-title">{isEdit ? 'Edit Assignment' : 'Create Assignment'}</h2>
            {classroomLabel && <div className="gc-studio-sub">{classroomLabel}</div>}
          </div>
        </div>
        <div className="gc-studio-actions">
          <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
          <Btn onClick={handleSave} loading={saving}>
            {isEdit ? 'Save changes' : 'Assign'}
          </Btn>
        </div>
      </header>

      <div className="gc-studio-body">
        <div className="gc-studio-main">
          <ErrorMsg message={err} />
          {locked && (
            <Notice tone="info">
              {work.submission_count} students have already submitted. Questions are locked; you can still update the title, instructions, dates, and reveal settings.
            </Notice>
          )}

          <div className="ui-card" style={{ padding: '20px 22px', marginBottom: 18 }}>
            <Input
              label="Title"
              value={form.title}
              onChange={e => set('title', e.target.value)}
              required
              maxLength={200}
              placeholder="e.g. OSI Model Case Study or React Hooks Assessment"
            />
            <Textarea
              label="Instructions (optional)"
              value={form.instructions}
              onChange={e => set('instructions', e.target.value)}
              rows={4}
              maxLength={5000}
              placeholder="Add clear guidance, links, or expectations for students…"
              style={{ marginBottom: 0 }}
            />
          </div>

          {!locked && (
            <div className="ui-card" style={{ padding: '20px 22px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
                <div>
                  <h3 style={{ fontSize: 15, fontWeight: 700, color: 'var(--navy)', margin: 0 }}>
                    Questions ({qs.length})
                  </h3>
                  <p style={{ fontSize: 12, color: 'var(--muted)', margin: '2px 0 0' }}>
                    MCQs auto-grade automatically; written questions wait for your review in Grading.
                  </p>
                </div>
                {qs.length > 0 && (
                  <Badge color="blue">Total: {totalPoints} marks</Badge>
                )}
              </div>
              <QuestionBuilder questions={qs} onChange={setQs} />
            </div>
          )}
        </div>

        <aside className="gc-studio-side">
          <div className="ui-card" style={{ padding: '18px 20px' }}>
            <h3 style={{ fontSize: 13, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.5px', color: 'var(--muted)', margin: '0 0 16px' }}>
              Settings
            </h3>

            {!isEdit && !defaultModuleId ? (
              <Select
                label="For"
                value={form.moduleId}
                onChange={e => set('moduleId', e.target.value)}
                options={[{ value: '', label: '— Select module —' }, ...modules.map(m => ({ value: m.id, label: `${m.class_name} · ${m.name}` }))]}
              />
            ) : classroomLabel ? (
              <div className="ui-field">
                <label className="ui-label">For</label>
                <div className="gc-studio-chip">{classroomLabel}</div>
              </div>
            ) : null}

            <div className="ui-field">
              <label className="ui-label">Points</label>
              {qs.length > 0 ? (
                <div className="gc-studio-chip">
                  <strong>{totalPoints}</strong> points (from {qs.length} {qs.length === 1 ? 'question' : 'questions'})
                </div>
              ) : (
                <input
                  type="number"
                  min="1"
                  max="1000"
                  className="ui-input"
                  value={form.maxScore}
                  onChange={e => set('maxScore', e.target.value)}
                />
              )}
            </div>

            <div className="ui-field">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <label className="ui-label" style={{ margin: 0 }}>Due Date</label>
                {form.deadline && (
                  <button type="button" onClick={() => set('deadline', '')}
                    style={{ border: 'none', background: 'none', color: 'var(--blue)', fontSize: 11.5, fontWeight: 600, cursor: 'pointer', padding: 0 }}>
                    Clear
                  </button>
                )}
              </div>
              <input
                type="datetime-local"
                className="ui-input"
                value={form.deadline}
                onChange={e => set('deadline', e.target.value)}
              />
            </div>

            <div style={{ borderTop: '1px solid var(--line)', paddingTop: 14, marginTop: 6, marginBottom: 14 }}>
              <label className="ui-label" style={{ marginBottom: 10 }}>After Submitting</label>

              <label className="gc-check-row">
                <input
                  type="checkbox"
                  checked={form.showScoreImmediately || form.revealAnswers}
                  disabled={form.revealAnswers}
                  onChange={e => set('showScoreImmediately', e.target.checked)}
                />
                <div>
                  <div className="gc-check-title">Show MCQ score immediately</div>
                  <div className="gc-check-sub">Students see their auto-graded marks right after submitting.</div>
                </div>
              </label>

              <label className="gc-check-row" style={{ marginTop: 10 }}>
                <input
                  type="checkbox"
                  checked={form.revealAnswers}
                  onChange={e => {
                    const checked = e.target.checked;
                    setForm(f => ({
                      ...f,
                      revealAnswers: checked,
                      showScoreImmediately: checked ? true : f.showScoreImmediately,
                    }));
                  }}
                />
                <div>
                  <div className="gc-check-title">Reveal correct answers after submitting</div>
                  <div className="gc-check-sub">
                    When unticked (recommended for exams), students only see a clean confirmation card.
                  </div>
                </div>
              </label>
            </div>

            <div style={{ borderTop: '1px solid var(--line)', paddingTop: 14, marginTop: 6 }}>
              <button
                type="button"
                onClick={() => setShowWindow(v => !v)}
                style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', border: 'none', background: 'none', padding: 0, cursor: 'pointer', color: 'var(--navy)', fontSize: 13, fontWeight: 600 }}
              >
                <span>Timed Window (optional)</span>
                <span style={{ color: 'var(--muted)' }}>{showWindow ? '▲' : '▼'}</span>
              </button>
              {showWindow && (
                <div style={{ marginTop: 12 }}>
                  <div className="ui-field">
                    <label className="ui-label">Time Limit (minutes)</label>
                    <input
                      type="number"
                      min="1"
                      max="600"
                      placeholder="e.g. 30 (optional)"
                      className="ui-input"
                      value={form.durationMinutes}
                      onChange={e => set('durationMinutes', e.target.value)}
                    />
                  </div>
                  <div className="ui-field">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                      <label className="ui-label" style={{ margin: 0 }}>Opens At (sync start)</label>
                      {form.openAt && (
                        <button type="button" onClick={() => set('openAt', '')}
                          style={{ border: 'none', background: 'none', color: 'var(--blue)', fontSize: 11.5, fontWeight: 600, cursor: 'pointer', padding: 0 }}>
                          Clear
                        </button>
                      )}
                    </div>
                    <input type="datetime-local" className="ui-input" value={form.openAt} onChange={e => set('openAt', e.target.value)} />
                  </div>
                  <div className="ui-field" style={{ marginBottom: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                      <label className="ui-label" style={{ margin: 0 }}>Closes At (hard lock)</label>
                      {form.closeAt && (
                        <button type="button" onClick={() => set('closeAt', '')}
                          style={{ border: 'none', background: 'none', color: 'var(--blue)', fontSize: 11.5, fontWeight: 600, cursor: 'pointer', padding: 0 }}>
                          Clear
                        </button>
                      )}
                    </div>
                    <input type="datetime-local" className="ui-input" value={form.closeAt} onChange={e => set('closeAt', e.target.value)} />
                  </div>
                </div>
              )}
              <p style={{ fontSize: 11.5, color: 'var(--faint)', margin: '8px 0 0', lineHeight: 1.45 }}>
                <strong>Fixed Session:</strong> Opens At + Closes At — everyone shares the same closing deadline.<br />
                <strong>Open + Limit:</strong> Opens At + Time Limit — each student gets the full limit after opening.<br />
                <strong>Close + Limit:</strong> Closes At + Time Limit — each student gets the limit, capped by Closes At.<br />
                <strong>Time Limit only:</strong> each student&apos;s timer starts when they begin.<br />
                When the deadline is reached the attempt locks; it is never submitted automatically.
              </p>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

export function ReopenWorkModal({ work, onClose, onReopened }) {
  const { now } = useTime();
  const sNow = now();
  const closePassed = Boolean(work.close_at && new Date(work.close_at) <= sNow);
  const duePassed = Boolean(work.deadline && new Date(work.deadline) <= sNow);

  // Legacy rows may store all three timing fields. They actually run as a fixed
  // session (open + close), so prefill that valid configuration instead of a
  // close + limit combination the teacher did not choose.
  const legacyAllThree = Boolean(work.open_at && work.close_at && work.duration_minutes);
  const [durationMinutes, setDurationMinutes] = useState(() => (
    legacyAllThree && !closePassed
      ? ''
      : (work.duration_minutes ? String(work.duration_minutes) : '15')
  ));
  const [closeAt, setCloseAt] = useState(() => (!closePassed && work.close_at ? toLocalInput(work.close_at) : ''));
  const [deadline, setDeadline] = useState(() => (work.deadline ? toLocalInput(work.deadline) : ''));
  const [allowLate, setAllowLate] = useState(() => duePassed || closePassed || Boolean(work.duration_minutes));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const handleReopen = async () => {
    setErr('');
    const mins = durationMinutes.trim() ? parseInt(durationMinutes, 10) : null;
    if (mins !== null && (isNaN(mins) || mins < 1 || mins > 600)) {
      return setErr('Duration must be between 1 and 600 minutes.');
    }
    setSaving(true);
    try {
      await api.teacher.reopenWorkItem(work.id, {
        durationMinutes: mins,
        closeAt: toUTC(closeAt),
        deadline: toUTC(deadline),
        allowLate: Boolean(allowLate),
      });
      onReopened();
    } catch (e) {
      setErr(e.message);
      setSaving(false);
    }
  };

  return (
    <Modal title={`Reopen for Class · ${work.title}`} onClose={onClose} width={480}>
      <ErrorMsg message={err} />
      <Notice tone="info">
        This reopens the assignment for <strong>every unsubmitted student</strong> in this class. Students who already submitted stay locked, and anyone who expired keeps their saved answers.
      </Notice>

      <div className="ui-field" style={{ marginTop: 14 }}>
        <label className="ui-label">New Time Limit (minutes, optional)</label>
        <input
          type="number"
          min="1"
          max="600"
          className="ui-input"
          placeholder="Leave blank for no countdown"
          value={durationMinutes}
          onChange={e => setDurationMinutes(e.target.value)}
        />
      </div>

      <div className="ui-field">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
          <label className="ui-label" style={{ margin: 0 }}>New Closes At (optional)</label>
          {closeAt && (
            <button type="button" onClick={() => setCloseAt('')}
              style={{ border: 'none', background: 'none', color: 'var(--blue)', fontSize: 11.5, fontWeight: 600, cursor: 'pointer', padding: 0 }}>
              Clear
            </button>
          )}
        </div>
        <input type="datetime-local" className="ui-input" value={closeAt} onChange={e => setCloseAt(e.target.value)} />
      </div>

      <div className="ui-field">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
          <label className="ui-label" style={{ margin: 0 }}>Due Date (optional)</label>
          {deadline && (
            <button type="button" onClick={() => setDeadline('')}
              style={{ border: 'none', background: 'none', color: 'var(--blue)', fontSize: 11.5, fontWeight: 600, cursor: 'pointer', padding: 0 }}>
              Clear
            </button>
          )}
        </div>
        <input type="datetime-local" className="ui-input" value={deadline} onChange={e => setDeadline(e.target.value)} />
      </div>

      <label className="gc-check-row" style={{ marginBottom: 16 }}>
        <input type="checkbox" checked={allowLate} onChange={e => setAllowLate(e.target.checked)} />
        <div>
          <div className="gc-check-title">Allow &amp; mark reopened submissions as Late</div>
          <div className="gc-check-sub">Students who submit after reopening will still go through, flagged with a LATE badge.</div>
        </div>
      </label>

      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
        <Btn variant="secondary" onClick={onClose}>Cancel</Btn>
        <Btn onClick={handleReopen} loading={saving}>Reopen for Class</Btn>
      </div>
    </Modal>
  );
}

export function CreateWorkModal({ modules = [], defaultModuleId = '', classroomLabel = '', onClose, onCreated }) {
  return (
    <WorkStudio
      mode="create"
      modules={modules}
      defaultModuleId={defaultModuleId}
      classroomLabel={classroomLabel}
      onClose={onClose}
      onSaved={onCreated}
    />
  );
}

export function EditWorkModal({ work, classroomLabel = '', onClose, onSaved }) {
  return (
    <WorkStudio
      mode="edit"
      work={work}
      classroomLabel={classroomLabel}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
}

// ── VIEW CLASSWORK DETAILS MODAL (teacher) ─────────────────────────────────────
export function ViewWorkModal({ work, onClose }) {
  const { toKigali } = useTime();
  const [qs, setQs] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.teacher.getQuestions(work.id)
      .then(d => setQs(d.questions || []))
      .catch(() => setQs([]))
      .finally(() => setLoading(false));
  }, [work.id]);

  return (
    <Modal title={work.title} onClose={onClose}>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <Badge color="blue">Assignment</Badge>
        <Badge color={work.reveal_answers ? 'green' : 'gray'}>
          {work.reveal_answers ? 'Answers revealed after submit' : 'Answers hidden (exam mode)'}
        </Badge>
        {work.show_score_immediately && !work.reveal_answers && (
          <Badge color="teal">Immediate MCQ score</Badge>
        )}
        {work.duration_minutes && (
          <Badge color="gray">⏱ {work.duration_minutes} min</Badge>
        )}
        {work.reopen_count > 0 && (
          <Badge color="amber">Reopened ×{work.reopen_count}</Badge>
        )}
      </div>
      {work.type === 'assignment' && work.task && (
        <div className="q-card" style={{ marginTop: 12 }}>
          <div className="q-card-head" style={{ marginBottom: 0 }}>
            <span className="q-number" style={{ flexBasis: 'auto', width: 'auto', padding: '0 9px', borderRadius: 6, fontSize: 10, letterSpacing: '.5px' }}>TASK</span>
            <div className="q-text" style={{ whiteSpace: 'pre-wrap' }}>{work.task}</div>
          </div>
        </div>
      )}
      <div style={{ marginTop: 12 }}>
        <span className="section-label">Instructions</span>
        <div className="instructions-box">
          {work.instructions ? <Linkify text={work.instructions} /> : <span style={{ color: 'var(--faint)' }}>No instructions provided.</span>}
        </div>
      </div>
      {work.deadline && <p style={{ fontSize: 13, color: 'var(--muted)', marginTop: 10 }}>Deadline: {toKigali(work.deadline)}</p>}
      {loading ? <Spinner /> : qs.length > 0 && (
        <div>
          <div className="q-divider">Questions ({qs.length})</div>
          {qs.map((q, i) => (
            <div key={q.id} className="q-card" style={{ padding: 12, marginBottom: 8 }}>
              <div className="q-card-head" style={{ marginBottom: 8 }}>
                <span className="q-number" style={{ flexBasis: 24, width: 24, height: 24 }}>{i + 1}</span>
                <div className="q-text" style={{ fontSize: 13 }}>{q.question_text}</div>
                <span style={{ marginLeft: 'auto', flex: 'none', fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.4px', color: q.question_type === 'open' ? 'var(--warning)' : 'var(--blue)' }}>
                  {q.question_type === 'open' ? 'Written' : `MCQ · ${q.points} mark${q.points === 1 ? '' : 's'}`}
                </span>
              </div>
              {q.question_type === 'open' ? (
                <div style={{ fontSize: 12, color: 'var(--faint)', paddingLeft: 34 }}>Answered in writing · {q.points} mark{q.points === 1 ? '' : 's'} · graded by teacher</div>
              ) : (q.options || []).map((o, oi) => (
                <div key={oi} style={{ fontSize: 13, padding: '4px 0 4px 36px', color: oi === q.correct_option ? 'var(--success)' : 'var(--muted)', fontWeight: oi === q.correct_option ? 600 : 400 }}>
                  {oi === q.correct_option ? '✓ ' : '○ '}{o}{oi === q.correct_option ? ' — correct answer' : ''}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

// ── GRADE SUBMISSION MODAL (teacher) ───────────────────────────────────────────
export function GradeSubmissionModal({ submission, onClose, onGraded }) {
  const [gradeAnswers, setGradeAnswers] = useState([]);
  const [gradeMarks, setGradeMarks] = useState({});
  const [gradeForm, setGradeForm] = useState({
    score: submission.score ?? '',
    tag: submission.tag ?? '',
    feedback: submission.feedback ?? '',
  });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    api.teacher.getSubmissionAnswers(submission.id).then(d => {
      const rows = d.answers || [];
      setGradeAnswers(rows);
      const marks = {};
      rows.filter(a => a.question_type === 'open').forEach(a => { marks[a.id] = a.points_earned || 0; });
      setGradeMarks(marks);
    }).catch(() => {});
  }, [submission.id]);

  const handleGrade = async () => {
    setErr('');
    const written = gradeAnswers.filter(a => a.question_type === 'open');
    let payload;
    if (written.length) {
      payload = {
        questionGrades: written.map(a => ({ questionId: a.id, points: parseInt(gradeMarks[a.id], 10) || 0 })),
        tag: gradeForm.tag || null,
        feedback: gradeForm.feedback.trim() || null,
      };
    } else {
      const score = parseInt(gradeForm.score, 10);
      if (isNaN(score) || score < 0) return setErr('Enter a valid score.');
      payload = { score, tag: gradeForm.tag || null, feedback: gradeForm.feedback.trim() || null };
    }
    setSaving(true);
    try {
      await api.teacher.gradeSubmission(submission.id, payload);
      onGraded();
    } catch (e) { setErr(e.message); }
    finally { setSaving(false); }
  };

  const isStructuredJson = gradeAnswers.length > 0 || /^\s*\{\s*"[0-9a-f]{8}-/i.test(submission.content || '');

  return (
    <Modal title="Grade Submission" onClose={onClose} width={500}>
      <div style={{ background: 'var(--surface-2)', borderRadius: 8, padding: 12, marginBottom: 16 }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--navy)', marginBottom: 4 }}>{submission.student_name}</div>
        <div style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 8 }}>{submission.work_title}</div>
        {submission.work_task && (
          <div style={{ background: 'var(--blue-soft)', border: '1px solid var(--line-strong)', borderLeft: '3px solid var(--blue)', borderRadius: 8, padding: '8px 11px', marginBottom: 10, whiteSpace: 'pre-wrap', fontSize: 13, fontWeight: 600, color: 'var(--navy)' }}>
            {submission.work_task}
          </div>
        )}
        {!isStructuredJson && (
          <>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--faint)', textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: 4 }}>Student answer</div>
            <div style={{ fontSize: 13, color: 'var(--text)', lineHeight: 1.6, maxHeight: 140, overflow: 'auto', whiteSpace: 'pre-wrap' }}>
              {submission.content || <i style={{ color: 'var(--faint)' }}>No typed answer.</i>}
            </div>
          </>
        )}
        {submission.file_name && (
          <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <FileIcon type={submission.file_type} /> <span style={{ fontSize: 13 }}>{submission.file_name}</span>
            {submission.file_size ? <span style={{ fontSize: 11, color: 'var(--faint)' }}>{fmtBytes(submission.file_size)}</span> : null}
            <Btn size="sm" variant="secondary" onClick={() => api.files.submission(submission.id, submission.file_name).catch(e => alert(e.message))}>Open file</Btn>
          </div>
        )}
        {submission.duplicate_flag && (
          <div style={{ marginTop: 8, padding: '6px 10px', background: 'var(--tint-red)', borderRadius: 6, fontSize: 12, color: 'var(--danger)' }}>
            Similar content detected in another submission. Review carefully before grading.
          </div>
        )}
      </div>
      {gradeAnswers.length > 0 && (
        <div style={{ marginBottom: 14 }}>
          <div className="q-divider">Answers</div>
          {gradeAnswers.map((a, i) => {
            const written = a.question_type === 'open';
            const chosen = Number.isInteger(a.selected_option) ? (a.options || [])[a.selected_option] : null;
            const correct = (a.options || [])[a.correct_option];
            return (
              <div key={a.id} className="q-card" style={{ padding: 11, marginBottom: 8 }}>
                <div className="q-card-head" style={{ marginBottom: 8 }}>
                  <span className="q-number" style={{ flexBasis: 24, width: 24, height: 24 }}>{i + 1}</span>
                  <div className="q-text" style={{ fontSize: 13 }}>{a.question_text}</div>
                  <span style={{ marginLeft: 'auto', flex: 'none', fontSize: 10, fontWeight: 700, color: written ? 'var(--warning)' : 'var(--blue)' }}>
                    {written ? 'Written' : 'MCQ'}
                  </span>
                </div>
                {written ? (
                  <>
                    <div style={{ fontSize: 13, color: 'var(--text)', lineHeight: 1.6, whiteSpace: 'pre-wrap', paddingLeft: 34, marginBottom: 8 }}>
                      {a.answer_text || <span style={{ color: 'var(--faint)', fontStyle: 'italic' }}>No answer.</span>}
                    </div>
                    <div style={{ paddingLeft: 34, display: 'flex', alignItems: 'center', gap: 8 }}>
                      <label style={{ fontSize: 12, color: 'var(--muted)' }}>Marks (max {a.points})</label>
                      <input type="number" min="0" max={a.points} value={gradeMarks[a.id] ?? 0}
                        onChange={e => setGradeMarks(m => ({ ...m, [a.id]: e.target.value }))}
                        style={{ width: 64, padding: '5px 7px', borderRadius: 6, border: '1.5px solid var(--line)', fontSize: 12 }} />
                    </div>
                  </>
                ) : (
                  <div style={{ fontSize: 12, paddingLeft: 34, color: a.points_earned > 0 ? 'var(--success)' : 'var(--danger)' }}>
                    {chosen ?? 'Not answered'} · {a.points_earned > 0 ? `correct (+${a.points_earned})` : `correct answer: ${correct}`} · max {a.points}
                  </div>
                )}
              </div>
            );
          })}
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--navy)', textAlign: 'right' }}>
            Auto marks: {gradeAnswers.filter(a => a.question_type !== 'open').reduce((n, a) => n + Number(a.points_earned || 0), 0)}
            {' + '}Written: {gradeAnswers.filter(a => a.question_type === 'open').reduce((n, a) => n + (parseInt(gradeMarks[a.id], 10) || 0), 0)}
            {' = '}{gradeAnswers.reduce((n, a) => n + (a.question_type === 'open' ? (parseInt(gradeMarks[a.id], 10) || 0) : Number(a.points_earned || 0)), 0)}
            {' / '}{submission.max_score}
          </div>
        </div>
      )}
      <ErrorMsg message={err} />
      {(!gradeAnswers.some(a => a.question_type === 'open')) && (
        <Input label={`Score (out of ${submission.max_score})`} type="number"
          value={gradeForm.score} onChange={e => setGradeForm(f => ({ ...f, score: e.target.value }))}
          placeholder={`0–${submission.max_score}`} />
      )}
      <div style={{ marginBottom: 14 }}>
        <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--muted)', marginBottom: 6, textTransform: 'uppercase' }}>
          Quick Tag (optional)
        </label>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {TAGS.map(t => (
            <button key={t} type="button" onClick={() => setGradeForm(f => ({ ...f, tag: f.tag === t ? '' : t }))}
              style={{
                padding: '6px 12px', borderRadius: 6, cursor: 'pointer', fontSize: 12, fontWeight: gradeForm.tag === t ? 600 : 400,
                border: `1.5px solid ${gradeForm.tag === t ? 'var(--warning)' : 'var(--line)'}`,
                background: gradeForm.tag === t ? 'var(--tint-amber)' : 'var(--surface)',
                color: gradeForm.tag === t ? 'var(--warning)' : 'var(--muted)'
              }}>
              {t}
            </button>
          ))}
        </div>
      </div>
      <Textarea label="Feedback for the student (optional)" value={gradeForm.feedback} onChange={e => setGradeForm(f => ({ ...f, feedback: e.target.value }))} rows={3} maxLength={2000} placeholder="What was good? What should they improve?" />
      <Btn onClick={handleGrade} loading={saving} style={{ width: '100%' }}>Save Grade</Btn>
    </Modal>
  );
}
