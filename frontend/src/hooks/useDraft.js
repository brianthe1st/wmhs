import { useCallback, useEffect, useRef, useState } from 'react';
import { readDraft, removeDraft, writeDraft } from '../utils/draftStorage';

// Legacy assignments have no question rows; their typed answer lives under this key.
export const LEGACY_ANSWER_KEY = '__content__';

const SAVE_DELAY_MS = 120;

export function useDraft(workItemId, userId, validQuestionIds = null) {
  const [answers, setAnswersState] = useState({});
  const [saveState, setSaveState] = useState('idle');

  const metaRef = useRef({ workItemId, userId });
  const answersRef = useRef({});
  const timerRef = useRef(null);
  metaRef.current = { workItemId, userId };

  const hasQuestionList = validQuestionIds !== null;
  const validIdsKey = validQuestionIds ? [...validQuestionIds].sort().join('|') : '';

  // Restore only after the question list is known, so deleted questions are ignored.
  useEffect(() => {
    if (!workItemId || !userId) return;

    const draft = readDraft(userId, workItemId);
    let restored = draft?.answers || {};

    if (hasQuestionList) {
      const allowed = validIdsKey ? new Set(validIdsKey.split('|')) : null;
      const clean = {};
      for (const [id, value] of Object.entries(restored)) {
        if (allowed ? allowed.has(id) : id === LEGACY_ANSWER_KEY) clean[id] = value;
      }
      restored = clean;
    }

    answersRef.current = restored;
    setAnswersState(restored);
    setSaveState(draft ? 'saved' : 'idle');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workItemId, userId, validIdsKey, hasQuestionList]);

  const scheduleSave = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setSaveState('saving');
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      const { workItemId: wiId, userId: uId } = metaRef.current;
      const ok = writeDraft(uId, wiId, answersRef.current);
      setSaveState(ok ? 'saved' : 'error');
    }, SAVE_DELAY_MS);
  }, []);

  const setAnswer = useCallback((questionId, value) => {
    answersRef.current = { ...answersRef.current, [questionId]: value };
    setAnswersState(answersRef.current);
    scheduleSave();
  }, [scheduleSave]);

  const clearDraft = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const { workItemId: wiId, userId: uId } = metaRef.current;
    const ok = removeDraft(uId, wiId);
    answersRef.current = {};
    setAnswersState({});
    setSaveState(ok ? 'idle' : 'error');
  }, []);

  // Always flush any unsaved in-memory answers on unmount (unless cleared),
  // so closing or refreshing never loses answers when waiting for a reopen.
  useEffect(() => () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const { workItemId: wiId, userId: uId } = metaRef.current;
    if (wiId && uId && Object.keys(answersRef.current || {}).length > 0) {
      writeDraft(uId, wiId, answersRef.current);
    }
  }, []);

  return { answers, setAnswer, clearDraft, saveState };
}
