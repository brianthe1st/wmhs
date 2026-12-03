// Local-only student answer drafts. Nothing here talks to the server.

const PREFIX = 'wmhs-draft:';

export const draftKey = (userId, workItemId) => `${PREFIX}${userId}:${workItemId}`;

export function readDraft(userId, workItemId) {
  try {
    const raw = localStorage.getItem(draftKey(userId, workItemId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.answers !== 'object' || Array.isArray(parsed.answers)) return null;
    return { answers: parsed.answers, updatedAt: parsed.updatedAt || null };
  } catch {
    return null;
  }
}

export function writeDraft(userId, workItemId, answers) {
  try {
    localStorage.setItem(draftKey(userId, workItemId), JSON.stringify({
      answers,
      updatedAt: new Date().toISOString(),
    }));
    return true;
  } catch {
    return false;
  }
}

export function removeDraft(userId, workItemId) {
  try {
    localStorage.removeItem(draftKey(userId, workItemId));
    return true;
  } catch {
    return false;
  }
}

export function clearDraftsForUser(userId) {
  if (!userId) return;
  try {
    const prefix = `${PREFIX}${userId}:`;
    const keys = [];
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key && key.startsWith(prefix)) keys.push(key);
    }
    for (const key of keys) localStorage.removeItem(key);
  } catch {
    /* storage may be blocked or full — no draft data can be read then either */
  }
}
