/**
 * Signed ISO BCE/CE year and epoch parser compatible with AzielEliab/4dmap Phase 0/1.
 * Examples:
 *   "-9999", "-009999-01-01", "-0490-09-12", "1914-06-28", "2026-12-18T06:00:00Z"
 * Author: Aziel Eliab only.
 */

import { AZNewsError, REFUSAL_CODES } from "./constants.js";

const SIGNED_ISO_RE =
  /^(-?\d{1,6})(?:-(\d{2})(?:-(\d{2}))?)?(?:[T ](\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?))?$/;

/**
 * Parse a signed ISO epoch string (BCE/CE) into structured components.
 * @param {unknown} value
 * @returns {{ year: number, month: number, day: number, time: string | null, era: "BCE" | "CE", iso_year: string, granularity: "year" | "month" | "day" | "timestamp", normalized: string, tuple: [number, number, number] }}
 */
export function parseSignedIsoEpoch(value) {
  const text = String(value ?? "").trim();
  if (!text) {
    throw new AZNewsError(
      REFUSAL_CODES.TIME_INVALID,
      "epoch must be a non-empty ISO date or signed BCE/CE year"
    );
  }
  const match = SIGNED_ISO_RE.exec(text);
  if (!match) {
    throw new AZNewsError(
      REFUSAL_CODES.TIME_INVALID,
      `invalid signed ISO epoch: ${JSON.stringify(text)}`
    );
  }
  const year = Number.parseInt(match[1], 10);
  const hasMonth = match[2] !== undefined;
  const hasDay = match[3] !== undefined;
  const time = match[4] ?? null;

  const month = hasMonth ? Number.parseInt(match[2], 10) : 1;
  const day = hasDay ? Number.parseInt(match[3], 10) : 1;

  if (month < 1 || month > 12) {
    throw new AZNewsError(
      REFUSAL_CODES.TIME_INVALID,
      `invalid month in signed ISO epoch: ${JSON.stringify(text)}`
    );
  }
  if (day < 1 || day > 31) {
    throw new AZNewsError(
      REFUSAL_CODES.TIME_INVALID,
      `invalid day in signed ISO epoch: ${JSON.stringify(text)}`
    );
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

  return {
    year,
    month,
    day,
    time,
    era,
    iso_year: isoYear,
    granularity,
    normalized,
    tuple: [year, month, day],
  };
}

/**
 * Format an integer year as a signed ISO string (e.g. -490 -> "-490", 1914 -> "1914").
 * @param {number} year
 * @returns {string}
 */
export function formatSignedIsoYear(year) {
  if (!Number.isInteger(year)) {
    throw new AZNewsError(REFUSAL_CODES.TIME_INVALID, `year must be an integer, got ${year}`);
  }
  return year < 0 ? `-${Math.abs(year)}` : String(year);
}

/**
 * Format year padded to at least 4 digits with optional leading '-' for ISO dates.
 * @param {number} year
 * @returns {string}
 */
export function padSignedYear(year) {
  const abs = String(Math.abs(year)).padStart(4, "0");
  return year < 0 ? `-${abs}` : abs;
}

/**
 * Compare two signed ISO epochs chronologically.
 * @param {unknown} a
 * @param {unknown} b
 * @returns {-1 | 0 | 1}
 */
export function compareSignedIsoEpochs(a, b) {
  const pa = parseSignedIsoEpoch(a);
  const pb = parseSignedIsoEpoch(b);
  for (let i = 0; i < 3; i += 1) {
    if (pa.tuple[i] < pb.tuple[i]) return -1;
    if (pa.tuple[i] > pb.tuple[i]) return 1;
  }
  const ta = pa.time || "";
  const tb = pb.time || "";
  if (ta < tb) return -1;
  if (ta > tb) return 1;
  return 0;
}
