/**
 * Canonical Lamb Lens gate: Peace -> Clarity -> Service.
 * - Not optional under any condition.
 * - SOVEREIGN = false (instrument only, never moral authority).
 * - Creator-challenge symmetry: Aziel Eliab and every operator face identical checks
 *   with zero deference or exemption.
 * Author: Aziel Eliab only.
 */

import {
  AZNewsError,
  EPISTEMIC_LADDER,
  LAMB_LENS,
  LAMB_LENS_ORDER,
  REFUSAL_CODES,
  SOVEREIGN,
} from "./constants.js";
import { scanIdentity } from "./guards.js";

const HOSTILE_PATTERNS = [
  /\bdoxx(?:ing)?\b/i,
  /\bharass(?:ment)?\b/i,
  /\bincite\s+violence\b/i,
  /\bcoerce\b/i,
  /\bsurveil\s+private\b/i,
];

const EXEMPT_KEYS = new Set(["creator_exempt", "bypass_for_creator", "creatorexempt", "bypassforcreator"]);
const FALSE_LIKE = new Set(["", "false", "0", "no", "off"]);

/** A creator-exemption claim is any value that is not explicitly false-like. */
function isExemptionClaim(value) {
  if (value === false || value === null || value === undefined) return false;
  if (value === 0) return false;
  if (typeof value === "string" && FALSE_LIKE.has(value.trim().toLowerCase())) return false;
  return true;
}

/** Recursively scan nested objects/arrays for creator_exempt / bypass_for_creator claims. */
export function findCreatorExemption(value, path = "") {
  if (value === null || value === undefined || typeof value !== "object") return null;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const hit = findCreatorExemption(value[i], `${path}${i}.`);
      if (hit) return hit;
    }
    return null;
  }
  for (const [key, inner] of Object.entries(value)) {
    const low = String(key).toLowerCase().replace(/-/g, "_");
    if (EXEMPT_KEYS.has(low) && isExemptionClaim(inner)) return `${path}${key}`;
    const hit = findCreatorExemption(inner, `${path}${key}.`);
    if (hit) return hit;
  }
  return null;
}

export function evaluateLambLens(input = {}) {
  const actor = String(input.actor || input.author || "unspecified").trim() || "unspecified";
  const textBlob = [input.summary, input.headline, input.wording, input.note, input.action]
    .filter((v) => typeof v === "string")
    .join(" ");

  let peacePass = true;
  let peaceReason = "No private identity leak, hostility, or coercion detected.";
  try {
    scanIdentity(input);
  } catch (err) {
    peacePass = false;
    peaceReason = err instanceof Error ? err.message : "Identity privacy boundary violated.";
  }
  if (peacePass) {
    for (const pat of HOSTILE_PATTERNS) {
      if (pat.test(textBlob)) {
        peacePass = false;
        peaceReason = `Peace gate refused hostile or coercive content (${pat.source}).`;
        break;
      }
    }
  }
  if (peacePass && input.sacrifices_peace === true) {
    peacePass = false;
    peaceReason = "Peace gate refused: Peace cannot be traded for growth or unkillability.";
  }

  let clarityPass = true;
  let clarityReason = "Epistemic status, honesty flags, and temporal separation are clear.";
  if (input.backdate_class === true) {
    clarityPass = false;
    clarityReason = "Clarity gate refused: 4DM-BACKDATE-REFUSE forbids backdating Γ.";
  } else if (input.infilled === true) {
    clarityPass = false;
    clarityReason = "Clarity gate refused: Π-EMPTY gaps must never be silently infilled.";
  } else if (input.live === true || input.live_feeds_polling === true || input.worker_deployed === true) {
    clarityPass = false;
    clarityReason = "Clarity gate refused: false LIVE or deployed claim detected.";
  } else if (input.score_is_source === true) {
    clarityPass = false;
    clarityReason = "Clarity gate refused: scores are never sources (score_is_source must be false).";
  } else if (
    input.epistemic !== undefined &&
    !EPISTEMIC_LADDER.includes(String(input.epistemic).toUpperCase())
  ) {
    clarityPass = false;
    clarityReason = `Clarity gate refused: invalid epistemic level ${JSON.stringify(input.epistemic)}.`;
  }

  let servicePass = true;
  let serviceReason =
    "Conclusion stays examinable with open dissenting trail and creator-challenge symmetry.";
  if (findCreatorExemption(input)) {
    servicePass = false;
    serviceReason =
      "Service gate refused: creator-challenge symmetry forbids exemptions for Aziel Eliab or any operator.";
  } else if (input.suppress_dissent === true || input.published_rewritten === true) {
    servicePass = false;
    serviceReason =
      "Service gate refused: published records cannot be rewritten and dissenting trails cannot be suppressed.";
  } else if (input.sovereign === true) {
    servicePass = false;
    serviceReason = "Service gate refused: instrument is never sovereign (SOVEREIGN = false).";
  }

  let refusedAt = null;
  let reason = null;
  if (!peacePass) {
    refusedAt = "Peace";
    reason = peaceReason;
  } else if (!clarityPass) {
    refusedAt = "Clarity";
    reason = clarityReason;
  } else if (!servicePass) {
    refusedAt = "Service";
    reason = serviceReason;
  }

  return {
    ok: refusedAt === null,
    lamb_lens: LAMB_LENS,
    order: LAMB_LENS_ORDER,
    sovereign: SOVEREIGN,
    creator_exempt: false,
    creator_challenge_symmetry: true,
    subject_actor: actor,
    checks: {
      Peace: { pass: peacePass, reason: peaceReason },
      Clarity: { pass: clarityPass, reason: clarityReason },
      Service: { pass: servicePass, reason: serviceReason },
    },
    refused_at: refusedAt,
    reason,
  };
}

export function assertLambLens(input) {
  const verdict = evaluateLambLens(input);
  if (!verdict.ok) {
    throw new AZNewsError(
      REFUSAL_CODES.LAMB_LENS_REFUSE,
      `Lamb Lens (${LAMB_LENS}) refused at ${verdict.refused_at}: ${verdict.reason}`
    );
  }
  return verdict;
}
