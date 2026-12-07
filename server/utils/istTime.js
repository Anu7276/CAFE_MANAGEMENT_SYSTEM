/**
 * Asia/Kolkata (IST, UTC+05:30) Date & Time Helpers
 * Ensures all sales reports, daily settlements, and financial-year boundaries
 * are grouped consistently regardless of server OS timezone (TZ=UTC vs TZ=Asia/Kolkata).
 */

const IST_TIMEZONE = 'Asia/Kolkata';

const istPartsFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: IST_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false
});

/**
 * Extract IST calendar parts from a Date or ISO string.
 * @param {Date|string|number} input
 * @returns {{ year: number, month: number, day: number, hour: number, minute: number, second: number, dateKey: string }}
 */
function getIstParts(input = new Date()) {
  const date = input instanceof Date ? input : new Date(input);
  const parts = istPartsFormatter.formatToParts(date);
  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') {
      map[p.type] = p.value;
    }
  }
  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  // Intl hour12:false can occasionally return "24" for midnight in some engines
  const hour = Number(map.hour) === 24 ? 0 : Number(map.hour);
  const minute = Number(map.minute);
  const second = Number(map.second);
  const dateKey = `${map.year}-${map.month}-${map.day}`;

  return { year, month, day, hour, minute, second, dateKey };
}

/**
 * Returns YYYY-MM-DD string in Asia/Kolkata timezone.
 * @param {Date|string|number} input
 * @returns {string}
 */
function getIstDateKey(input = new Date()) {
  return getIstParts(input).dateKey;
}

/**
 * Returns the UTC timestamp (ms) corresponding to 00:00:00.000 IST for the given date.
 * @param {Date|string|number} input
 * @returns {number}
 */
function getIstStartOfDayMs(input = new Date()) {
  const { dateKey } = getIstParts(input);
  return new Date(`${dateKey}T00:00:00.000+05:30`).getTime();
}

/**
 * Returns the UTC timestamp (ms) corresponding to 23:59:59.999 IST for the given date.
 * @param {Date|string|number} input
 * @returns {number}
 */
function getIstEndOfDayMs(input = new Date()) {
  const { dateKey } = getIstParts(input);
  return new Date(`${dateKey}T23:59:59.999+05:30`).getTime();
}

/**
 * Returns the hour (0-23) in Asia/Kolkata timezone.
 * @param {Date|string|number} input
 * @returns {number}
 */
function getIstHour(input = new Date()) {
  return getIstParts(input).hour;
}

/**
 * Parses a YYYY-MM-DD (or ISO) start/end date filter into IST day boundary timestamps.
 * @param {string} [startDate]
 * @param {string} [endDate]
 * @returns {{ startMs: number | null, endMs: number | null }}
 */
function parseIstDateRange(startDate, endDate) {
  let startMs = null;
  let endMs = null;

  if (startDate) {
    const s = String(startDate).trim();
    startMs = /^\d{4}-\d{2}-\d{2}$/.test(s)
      ? new Date(`${s}T00:00:00.000+05:30`).getTime()
      : new Date(s).getTime();
  }

  if (endDate) {
    const e = String(endDate).trim();
    endMs = /^\d{4}-\d{2}-\d{2}$/.test(e)
      ? new Date(`${e}T23:59:59.999+05:30`).getTime()
      : new Date(e).getTime();
  }

  return { startMs, endMs };
}

module.exports = {
  IST_TIMEZONE,
  getIstParts,
  getIstDateKey,
  getIstStartOfDayMs,
  getIstEndOfDayMs,
  getIstHour,
  parseIstDateRange
};
