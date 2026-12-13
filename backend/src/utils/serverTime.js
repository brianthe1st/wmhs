const { Client } = require('ntp-time');

const client = new Client('pool.ntp.org', 123, { timeout: 10000 });
let timeOffset = 0; // ms to add to local clock

async function syncTime() {
  try {
    const time = await client.syncTime();
    // time.transmitTimestamp is seconds since 1900
    // NTP Epoch is 1900-01-01, JS Epoch is 1970-01-01
    // Difference is 2208988800 seconds
    const ntpMillis = (time.transmitTimestamp - 2208988800) * 1000;
    const localMillis = Date.now();
    const off = ntpMillis - localMillis;
    if (Math.abs(off) > 6 * 3600 * 1000) { console.error('[ServerTime] Ignoring implausible offset', off); return; }
    timeOffset = off;
    console.log(`[ServerTime] Synced. Offset: ${timeOffset}ms. NTP Time: ${new Date(ntpMillis).toISOString()}`);
  } catch (err) {
    console.error('[ServerTime] Sync failed:', err.message);
  }
}

// Initial sync
syncTime();

// Sync every 5 minutes
setInterval(syncTime, 5 * 60 * 1000).unref();

/**
 * Returns the current NTP-corrected time as a Date object.
 */
function now() {
  return new Date(Date.now() + timeOffset);
}

/**
 * Checks if the current corrected time is past the given deadline.
 */
function isLate(deadline) {
  if (!deadline) return false;
  return now() > new Date(deadline);
}

/**
 * Determines the timing mode of a work item from the three timing fields.
 * Exactly four timed configurations are supported:
 * - 'fixed'       Mode 1: Opening Time + Closing Time (shared fixed session)
 * - 'open_limit'  Mode 2: Opening Time + Time Limit (individual timer after shared open)
 * - 'close_limit' Mode 3: Closing Time + Time Limit (individual timer capped by cutoff)
 * - 'individual'  Mode 4: Time Limit only (individual timer)
 * 'untimed' means no timing fields are configured (existing behaviour).
 */
function getTimingMode(wi) {
  const hasOpen = Boolean(wi?.open_at);
  const hasClose = Boolean(wi?.close_at);
  const mins = Number(wi?.duration_minutes);
  const hasLimit = Number.isInteger(mins) && mins > 0;

  if (hasOpen && hasClose) return 'fixed';
  if (hasOpen && hasLimit) return 'open_limit';
  if (hasClose && hasLimit) return 'close_limit';
  if (hasLimit) return 'individual';
  return 'untimed';
}

function parseDuration(durationMinutes) {
  if (durationMinutes === null || durationMinutes === undefined || String(durationMinutes).trim() === '') return null;
  return Number(durationMinutes);
}

/**
 * Validates the four supported timing configurations and rejects everything else.
 */
function validateTimingConfig({ openAt, closeAt, durationMinutes }) {
  const hasOpen = Boolean(openAt);
  const hasClose = Boolean(closeAt);
  const mins = parseDuration(durationMinutes);

  if (mins !== null && (!Number.isInteger(mins) || mins < 1 || mins > 600)) {
    return { valid: false, error: 'Time limit must be between 1 and 600 minutes.' };
  }

  if (hasOpen && hasClose) {
    if (mins !== null) {
      return {
        valid: false,
        error: 'Use either a fixed session (Opening + Closing) or a Time Limit — not all three. Set a Time Limit only for individual timing.',
      };
    }
    const openMs = new Date(openAt).getTime();
    const closeMs = new Date(closeAt).getTime();
    if (Number.isNaN(openMs) || Number.isNaN(closeMs)) {
      return { valid: false, error: 'Opening and closing times must be valid dates.' };
    }
    if (closeMs <= openMs) {
      return { valid: false, error: 'Closing time must be after opening time.' };
    }
    return { valid: true, mode: 'fixed' };
  }

  if (hasOpen) {
    if (mins === null) {
      return {
        valid: false,
        error: 'Opening Time requires either a Closing Time (fixed session) or a Time Limit (individual timer after opening).',
      };
    }
    return { valid: true, mode: 'open_limit' };
  }

  if (hasClose) {
    if (mins === null) {
      return {
        valid: false,
        error: 'Closing Time requires a Time Limit. Without a Time Limit, configure both Opening Time and Closing Time.',
      };
    }
    return { valid: true, mode: 'close_limit' };
  }

  if (mins !== null) return { valid: true, mode: 'individual' };
  return { valid: true, mode: 'untimed' };
}

/**
 * Checks if the current corrected time is within the given window.
 */
function isWithinWindow(opensAt, closesAt) {
  const currentTime = now();
  if (opensAt && currentTime < new Date(opensAt)) {
    return { open: false, reason: 'Assignment not open yet' };
  }
  if (closesAt && currentTime >= new Date(closesAt)) {
    return { open: false, reason: 'Assignment is closed' };
  }
  return { open: true };
}

/**
 * Computes the server-authoritative expiration timestamp for a student's attempt.
 * - Mode 1 fixed:       Closing Time (shared deadline for every student).
 * - Mode 2 open_limit:  Attempt start + Time Limit.
 * - Mode 3 close_limit: Earlier of Attempt start + Time Limit and Closing Time.
 * - Mode 4 individual:  Attempt start + Time Limit.
 */
function computeAttemptExpiresAt(wi, startedAt) {
  const hasOpen = Boolean(wi?.open_at);
  const hasClose = Boolean(wi?.close_at);
  const mins = Number(wi?.duration_minutes);
  const hasLimit = Number.isInteger(mins) && mins > 0;

  if (hasOpen && hasClose) return new Date(wi.close_at);

  const byClose = hasClose ? new Date(wi.close_at) : null;
  const byDuration = (hasLimit && startedAt)
    ? new Date(new Date(startedAt).getTime() + mins * 60 * 1000)
    : null;

  if (hasOpen) return byDuration;                        // Mode 2
  if (hasClose && byDuration) return byDuration < byClose ? byDuration : byClose; // Mode 3
  if (byDuration) return byDuration;                     // Mode 4
  if (byClose) return byClose;                           // legacy close-only data
  return null;
}

/**
 * Returns the status of the time synchronization.
 */
function getStatus() {
  return {
    synced: timeOffset !== 0,
    offset: timeOffset,
    serverTime: now().toISOString(),
    timezone: 'Africa/Kigali'
  };
}

module.exports = {
  now,
  isLate,
  isWithinWindow,
  getTimingMode,
  validateTimingConfig,
  computeAttemptExpiresAt,
  getStatus
};
