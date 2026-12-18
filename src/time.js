/**
 * Signed ISO BCE/CE year and epoch parser compatible with AzielEliab/4dmap Phase 0/1.
 * Examples:
 *   "-9999", "-009999-01-01", "-0490-09-12", "1914-06-28", "2026-12-18T06:00:00Z"
 * - Rejects impossible calendar dates, clock times, and UTC offsets.
 * - Comparisons use parsed UTC instants (offsets normalized).
 * Author: Aziel Eliab only.
 */

import { AZNewsError, REFUSAL_CODES } from "./constants.js";

const SIGNED_ISO_RE =
  /^(-?\d{1,6})(?:-(\d{2})(?:-(\d{2}))?)?(?:[T ](\d{2}):(\d{2})(?::(\d{2})(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/;

function invalid(msg) {
  return new AZNewsError(REFUSAL_CODES.TIME_INVALID, msg);
}

function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year, month) {
  return [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

/** Days since 1970-01-01 in the proleptic Gregorian calendar. */
function daysFromCivil(y, m, d) {
  const yy = y - (m <= 2 ? 1 : 0);
  const era = Math.floor(yy / 400);
  const yoe = yy - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

/**
 * Parse a signed ISO epoch string (BCE/CE) into structured components.
 */
export function parseSignedIsoEpoch(value) {
  const text = String(value ?? "").trim();
  if (!text) {
    throw invalid("epoch must be a non-empty ISO date or signed BCE/CE year");
  }
  const match = SIGNED_ISO_RE.exec(text);
  if (!match) {
    throw invalid(`invalid signed ISO epoch: ${JSON.stringify(text)}`);
  }
  const year = Number.parseInt(match[1], 10);
  const hasMonth = match[2] !== undefined;
  const hasDay = match[3] !== undefined;
  const month = hasMonth ? Number.parseInt(match[2], 10) : 1;
  const day = hasDay ? Number.parseInt(match[3], 10) : 1;

  if (month < 1 || month > 12) {
    throw invalid(`invalid month in signed ISO epoch: ${JSON.stringify(text)}`);
  }
  if (day < 1 || day > daysInMonth(year, month)) {
    throw invalid(`impossible calendar date in signed ISO epoch: ${JSON.stringify(text)}`);
  }

  let time = null;
  let offsetMinutes = 0;
  let hasOffset = false;
  let secondsOfDayLocal = 0;
  if (match[4] !== undefined) {
    const hh = Number.parseInt(match[4], 10);
    const mm = Number.parseInt(match[5], 10);
    const ss = match[6] !== undefined ? Number.parseInt(match[6], 10) : 0;
    if (hh > 23 || mm > 59 || ss > 59) {
      throw invalid(`impossible clock time in signed ISO epoch: ${JSON.stringify(text)}`);
    }
    const zone = match[8];
    if (zone && zone !== "Z") {
      const sign = zone[0] === "-" ? -1 : 1;
      const oh = Number.parseInt(zone.slice(1, 3), 10);
      const om = Number.parseInt(zone.slice(4, 6), 10);
      if (oh > 14 || om > 59 || (oh === 14 && om !== 0)) {
        throw invalid(`impossible UTC offset in signed ISO epoch: ${JSON.stringify(text)}`);
      }
      offsetMinutes = sign * (oh * 60 + om);
      hasOffset = true;
    }
    secondsOfDayLocal = hh * 3600 + mm * 60 + ss + (match[7] ? Number.parseFloat(match[7]) : 0);
    const start = text.search(/[T ]/);
    time = text.slice(start + 1);
  }

  const isoYear = formatSignedIsoYear(year);
  const era = year < 0 ? "BCE" : "CE";
  let granularity = "year";
  let normalized = isoYear;
  if (time) {
    granularity = "timestamp";
    normalized = `${padSignedYear(year)}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}T${time}`;
  } else if (hasDay) {
    granularity = "day";
    normalized = `${padSignedYear(year)}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  } else if (hasMonth) {
    granularity = "month";
    normalized = `${padSignedYear(year)}-${String(month).padStart(2, "0")}`;
  }

  // UTC instant in seconds (date-only values are treated as 00:00:00Z).
  const utcSeconds = daysFromCivil(year, month, day) * 86400 + secondsOfDayLocal - offsetMinutes * 60;

  return {
    year,
    month,
    day,
    time,
    offset_minutes: offsetMinutes,
    has_offset: hasOffset,
    era,
    iso_year: isoYear,
    granularity,
    normalized,
    tuple: [year, month, day],
    utc_seconds: utcSeconds,
  };
}

/** Parsed UTC instant in seconds since 1970-01-01T00:00:00Z. */
export function utcInstantSeconds(value) {
  return parseSignedIsoEpoch(value).utc_seconds;
}

export function formatSignedIsoYear(year) {
  if (!Number.isInteger(year)) {
    throw invalid(`year must be an integer, got ${year}`);
  }
  return year < 0 ? `-${Math.abs(year)}` : String(year);
}

export function padSignedYear(year) {
  const abs = String(Math.abs(year)).padStart(4, "0");
  return year < 0 ? `-${abs}` : abs;
}

/**
 * Compare two signed ISO epochs chronologically using UTC instants.
 * @returns {-1 | 0 | 1}
 */
export function compareSignedIsoEpochs(a, b) {
  const sa = utcInstantSeconds(a);
  const sb = utcInstantSeconds(b);
  if (sa < sb) return -1;
  if (sa > sb) return 1;
  return 0;
}

const RFC822_MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const RFC822_ZONES = { UT: 0, UTC: 0, GMT: 0, Z: 0, EST: -300, EDT: -240, CST: -360, CDT: -300, MST: -420, MDT: -360, PST: -480, PDT: -420 };
const RFC822_RE =
  /^(?:[A-Za-z]{3},?\s+)?(\d{1,2})\s+([A-Za-z]{3})\s+(\d{2,4})\s+(\d{2}):(\d{2})(?::(\d{2}))?\s*([A-Za-z]{1,3}|[+-]\d{4})?$/;

/**
 * Convert an RFC 822 / RFC 2822 date (RSS pubDate) or ISO date into canonical ISO-8601 UTC.
 * Throws 4DM-TIME-INVALID when the input cannot be parsed or is impossible.
 */
export function toIsoUtc(value) {
  const text = String(value ?? "").trim();
  const m = RFC822_RE.exec(text);
  if (!m) {
    // Already ISO-ish: validate and normalize offsets to UTC.
    const p = parseSignedIsoEpoch(text);
    if (p.granularity !== "timestamp") return p.normalized;
    return formatUtc(p.utc_seconds);
  }
  const day = Number.parseInt(m[1], 10);
  const month = RFC822_MONTHS[m[2].toLowerCase()];
  let year = Number.parseInt(m[3], 10);
  if (m[3].length === 2) year += year < 70 ? 2000 : 1900;
  if (!month) throw invalid(`invalid month in RFC 822 date: ${JSON.stringify(text)}`);
  if (day < 1 || day > daysInMonth(year, month)) throw invalid(`impossible calendar date in RFC 822 date: ${JSON.stringify(text)}`);
  const hh = Number.parseInt(m[4], 10);
  const mm = Number.parseInt(m[5], 10);
  const ss = m[6] !== undefined ? Number.parseInt(m[6], 10) : 0;
  if (hh > 23 || mm > 59 || ss > 59) throw invalid(`impossible clock time in RFC 822 date: ${JSON.stringify(text)}`);
  let offset = 0;
  if (m[7]) {
    const z = m[7];
    if (/^[+-]\d{4}$/.test(z)) {
      const oh = Number.parseInt(z.slice(1, 3), 10);
      const om = Number.parseInt(z.slice(3, 5), 10);
      if (oh > 14 || om > 59) throw invalid(`impossible UTC offset in RFC 822 date: ${JSON.stringify(text)}`);
      offset = (z[0] === "-" ? -1 : 1) * (oh * 60 + om);
    } else if (z.toUpperCase() in RFC822_ZONES) {
      offset = RFC822_ZONES[z.toUpperCase()];
    } else {
      throw invalid(`unknown time zone in RFC 822 date: ${JSON.stringify(text)}`);
    }
  }
  const secs = daysFromCivil(year, month, day) * 86400 + hh * 3600 + mm * 60 + ss - offset * 60;
  return formatUtc(secs);
}

function civilFromDays(z) {
  z += 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp + (mp < 10 ? 3 : -9);
  return [y + (m <= 2 ? 1 : 0), m, d];
}

/** Format UTC seconds as YYYY-MM-DDTHH:MM:SSZ (fractional seconds dropped). */
export function formatUtc(utcSeconds) {
  const whole = Math.floor(utcSeconds);
  const days = Math.floor(whole / 86400);
  const rem = whole - days * 86400;
  const [y, m, d] = civilFromDays(days);
  const p = (n) => String(n).padStart(2, "0");
  return `${padSignedYear(y)}-${p(m)}-${p(d)}T${p(Math.floor(rem / 3600))}:${p(Math.floor((rem % 3600) / 60))}:${p(rem % 60)}Z`;
}
