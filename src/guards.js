/**
 * Fail-closed privacy, intent, honesty, and 4DM-BACKDATE-REFUSE guards.
 * Matches AzielEliab/4dmap Phase 0/1 invariants.
 * Author: Aziel Eliab only.
 */

import { AZNewsError, EPISTEMIC_LADDER, HONESTY_FLAGS, REFUSAL_CODES } from "./constants.js";
import { compareSignedIsoEpochs, parseSignedIsoEpoch } from "./time.js";

const FORBIDDEN_KEYS = new Set([
  "legal_name",
  "legalname",
  "full_name",
  "fullname",
  "home",
  "home_address",
  "county",
  "ssn",
  "address",
  "street",
  "residence",
  "dob",
  "date_of_birth",
]);

const IDENTITY_PHRASES = [
  /\blegal\s+name\b/i,
  /\bhome\s+address\b/i,
  /\bcounty\s+of\b/i,
  /\b[A-Za-z][A-Za-z .'-]{1,40}\s+County\b/,
];

const INTENT_PHRASES = [
  /\bintent\b/i,
  /\bmotive\b/i,
  /\bguilt\b/i,
  /\bmeant to\b/i,
];

export function scanIdentity(value, path = "") {
  if (value === null || value === undefined) return;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      scanIdentity(value[i], `${path}${i}.`);
    }
    return;
  }
  if (typeof value === "object") {
    for (const [key, inner] of Object.entries(value)) {
      const low = String(key).toLowerCase().replace(/-/g, "_");
      if (FORBIDDEN_KEYS.has(low)) {
        throw new AZNewsError(
          REFUSAL_CODES.IDENTITY_LEAK,
          `field ${path}${key} is a forbidden private identity key (public identity is Aziel Eliab only)`
        );
      }
      scanIdentity(inner, `${path}${key}.`);
    }
    return;
  }
  if (typeof value === "string") {
    for (const pat of IDENTITY_PHRASES) {
      if (pat.test(value)) {
        throw new AZNewsError(
          REFUSAL_CODES.IDENTITY_LEAK,
          `forbidden private identity phrase matched at ${path || "root"}`
        );
      }
    }
  }
}

export function scanIntent(value, path = "") {
  if (value === null || value === undefined) return;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      scanIntent(value[i], `${path}${i}.`);
    }
    return;
  }
  if (typeof value === "object") {
    for (const [key, inner] of Object.entries(value)) {
      scanIntent(inner, `${path}${key}.`);
    }
    return;
  }
  if (typeof value === "string") {
    for (const pat of INTENT_PHRASES) {
      if (pat.test(value)) {
        throw new AZNewsError(
          REFUSAL_CODES.INTENT_CLAIM_REFUSED,
          `intent/motive/guilt attribution refused at ${path || "root"}`
        );
      }
    }
  }
}

export function validateEpistemic(epistemic) {
  const level = String(epistemic ?? "").trim().toUpperCase();
  if (!EPISTEMIC_LADDER.includes(level)) {
    throw new AZNewsError(
      REFUSAL_CODES.EPISTEMIC_INVALID,
      `epistemic must be one of [${EPISTEMIC_LADDER.join(", ")}], got ${JSON.stringify(epistemic)}`
    );
  }
  return level;
}

const HONESTY_KEYS = new Set([...Object.keys(HONESTY_FLAGS), "infilled"].map((k) => k.toLowerCase()));

/**
 * Honesty-flag checks are recursive across nested objects/arrays and case-insensitive
 * (e.g. LIVE: true or { meta: { live: true } } are refused).
 */
export function validateHonestyFlags(obj, path = "") {
  if (obj === null || obj === undefined || typeof obj !== "object") return;
  if (Array.isArray(obj)) {
    obj.forEach((item, i) => validateHonestyFlags(item, `${path}${i}.`));
    return;
  }
  for (const [key, value] of Object.entries(obj)) {
    const low = String(key).toLowerCase().replace(/-/g, "_");
    if (HONESTY_KEYS.has(low) && value !== false) {
      throw new AZNewsError(
        REFUSAL_CODES.HONESTY_REFUSE,
        `${path}${key} must remain false; AZNews does not claim live polling, deployed worker, spend, sovereignty, infill, or a second door`
      );
    }
    validateHonestyFlags(value, `${path}${key}.`);
  }
}

export function checkBackdateRefusal(payload, opts = {}) {
  function walk(val) {
    if (val === null || val === undefined) return;
    if (Array.isArray(val)) {
      for (const item of val) walk(item);
      return;
    }
    if (typeof val === "object") {
      for (const [k, v] of Object.entries(val)) {
        const low = String(k).toLowerCase().replace(/-/g, "_");
        if (low === "backdate_class" && v) {
          throw new AZNewsError(
            REFUSAL_CODES.BACKDATE_REFUSE,
            "backdate_class is refused (4DM-BACKDATE-REFUSE): stamp Γ at ingest time and carry historic epoch on T"
          );
        }
        walk(v);
      }
    }
  }
  walk(payload);

  if (opts.declared_at && opts.genesis) {
    parseSignedIsoEpoch(opts.declared_at);
    parseSignedIsoEpoch(opts.genesis);
    if (compareSignedIsoEpochs(opts.declared_at, opts.genesis) < 0) {
      throw new AZNewsError(
        REFUSAL_CODES.BACKDATE_REFUSE,
        `Γ declared_at (${opts.declared_at}) precedes genesis/ingest time (${opts.genesis}): stamp Γ at ingest time and carry historic epoch on T`
      );
    }
  }
}
