/**
 * 4DMap Phase 0/1 compatible 4DM-CARD builder and verifier.
 * Author: Aziel Eliab only.
 */

import {
  AUTHOR,
  AZNewsError,
  FOURDMAP_SPEC,
  GENESIS_PREV,
  HONESTY_FLAGS,
  PI_EMPTY,
  REFUSAL_CODES,
  SCHEMA,
} from "./constants.js";
import { canonicalJson, sha256Canonical } from "./crypto.js";
import {
  checkBackdateRefusal,
  scanIdentity,
  scanIntent,
  validateEpistemic,
  validateHonestyFlags,
} from "./guards.js";
import { compareSignedIsoEpochs, parseSignedIsoEpoch } from "./time.js";

export const HASH_RE = /^[0-9a-f]{64}$/;

export function canonicalCardPayload(card) {
  return {
    delta: card.delta ?? null,
    gamma: card.gamma ?? null,
    id: String(card.id ?? ""),
    note: String(card.note ?? ""),
    pi: card.pi ?? null,
    prev: String(card.prev ?? GENESIS_PREV),
    src: String(card.src ?? ""),
    t: card.t ?? null,
  };
}

export async function computeCardDigest(card) {
  return sha256Canonical(canonicalCardPayload(card));
}

export async function build4DMCard(params) {
  scanIdentity(params);
  scanIntent(params);
  if (params.extra) {
    validateHonestyFlags(params.extra);
  }
  validateHonestyFlags(params);

  const epistemic = validateEpistemic(params.epistemic);
  const parsedEventEpoch = parseSignedIsoEpoch(params.epoch);
  const parsedIngest = parseSignedIsoEpoch(params.ingested_at);
  const genesis = params.genesis || parsedIngest.normalized;
  const declaredAt = params.declared_at || parsedIngest.normalized;

  checkBackdateRefusal(params, {
    genesis,
    declared_at: declaredAt,
  });

  if (params.span_from && params.span_to) {
    if (compareSignedIsoEpochs(params.span_from, params.span_to) > 0) {
      throw new AZNewsError(
        REFUSAL_CODES.TIME_INVALID,
        `span_from (${params.span_from}) cannot be later than span_to (${params.span_to})`
      );
    }
  }

  const place = String(params.place || "").trim();
  const hasLat = params.lat !== undefined && params.lat !== null && params.lat !== "";
  const hasLon = params.lon !== undefined && params.lon !== null && params.lon !== "";
  if (hasLat !== hasLon) {
    throw new AZNewsError(
      REFUSAL_CODES.ANCHOR_REQUIRED,
      "Latitude and longitude must be supplied together."
    );
  }
  let lat = null;
  let lon = null;
  if (hasLat) {
    lat = Number(params.lat);
    lon = Number(params.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      throw new AZNewsError(REFUSAL_CODES.ANCHOR_REQUIRED, "Latitude and longitude must be numbers.");
    }
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      throw new AZNewsError(
        REFUSAL_CODES.ANCHOR_REQUIRED,
        "Latitude must be between -90 and 90, and longitude between -180 and 180."
      );
    }
  }

  const isAbsent = epistemic === "ABSENT";
  if (!isAbsent && !place && lat === null) {
    throw new AZNewsError(
      REFUSAL_CODES.ANCHOR_REQUIRED,
      "A non-ABSENT 4DM-CARD requires a place or latitude/longitude anchor."
    );
  }

  const namedEvent = String(params.named_event || "").trim();
  if (!namedEvent) {
    throw new AZNewsError(REFUSAL_CODES.EVENT_REQUIRED, "A 4DM-CARD requires a named_event.");
  }

  const entities = Array.from(
    new Set((params.entities || []).map((e) => String(e).trim()).filter(Boolean))
  ).sort();
  const locations = Array.from(
    new Set([place, ...(params.locations || [])].map((l) => String(l).trim()).filter(Boolean))
  ).sort();

  const tAxis = {
    epoch: parsedEventEpoch.normalized,
    iso_year: parsedEventEpoch.iso_year,
    era: parsedEventEpoch.era,
    granularity: parsedEventEpoch.granularity,
    ingested_at: parsedIngest.normalized,
  };

  const deltaAxis = {
    place: place || null,
    lat,
    lon,
    span_from: params.span_from ? parseSignedIsoEpoch(params.span_from).normalized : parsedEventEpoch.normalized,
    span_to: params.span_to ? parseSignedIsoEpoch(params.span_to).normalized : parsedEventEpoch.normalized,
    change_kind: isAbsent ? "gap" : "event_pin",
  };

  const gammaAxis = {
    named_event: namedEvent,
    entities,
    locations,
    declared_at: parseSignedIsoEpoch(declaredAt).normalized,
  };

  const piAxis = isAbsent
    ? PI_EMPTY
    : {
        epistemic,
        epistemic_note: String(params.epistemic_note || "").trim() || null,
        status: "PINNED",
        infilled: false,
        source_url: params.source_url || null,
        source_hash: params.source_hash || null,
        content_hash: params.content_hash || null,
      };

  const prev = String(params.prev || GENESIS_PREV);
  if (params.prev !== undefined && params.prev !== null && params.prev !== "" && !HASH_RE.test(String(params.prev))) {
    throw new AZNewsError(REFUSAL_CODES.HASH_FAIL, "prev must be a 64-character lowercase hex SHA-256 digest.");
  }
  if (params.h !== undefined && params.h !== null && params.h !== "" && !HASH_RE.test(String(params.h))) {
    throw new AZNewsError(REFUSAL_CODES.HASH_FAIL, "h must be a 64-character lowercase hex SHA-256 digest.");
  }
  for (const field of ["source_hash", "content_hash"]) {
    const v = params[field];
    if (v !== undefined && v !== null && v !== "" && !HASH_RE.test(String(v))) {
      throw new AZNewsError(REFUSAL_CODES.HASH_FAIL, field + " must be a 64-character lowercase hex SHA-256 digest.");
    }
  }
  const src = String(params.src || "aznews").trim();
  const note = String(params.note || "").trim();

  let id = String(params.id || "").trim();
  if (!id) {
    const seed = await sha256Canonical({ t: tAxis, delta: deltaAxis, gamma: gammaAxis, pi: piAxis, prev });
    id = `4dm-${seed.slice(0, 12)}`;
  }

  const card = {
    schema: SCHEMA,
    spec: FOURDMAP_SPEC,
    author: AUTHOR,
    id,
    t: tAxis,
    delta: deltaAxis,
    gamma: gammaAxis,
    pi: piAxis,
    prev,
    src,
    note,
    epistemic,
    infilled: false,
    ...HONESTY_FLAGS,
    h: "",
  };

  card.h = await computeCardDigest(card);
  return card;
}

export async function buildGapCard(params) {
  const parsed = parseSignedIsoEpoch(params.query_epoch);
  const layer = String(params.layer || "aznews.timeline").trim();
  const reason =
    String(params.reason || "").trim() ||
    `No source record covers ${layer} at epoch ${parsed.normalized}; recorded as explicit gap (${PI_EMPTY}), never infilled.`;

  return build4DMCard({
    epoch: parsed.normalized,
    ingested_at: params.ingested_at,
    genesis: params.genesis,
    named_event: `Gap record for ${layer} at ${parsed.normalized}`,
    epistemic: "ABSENT",
    epistemic_note: reason,
    src: params.src || "aznews.gap",
    note: reason,
    prev: params.prev || GENESIS_PREV,
  });
}

/**
 * Verify a 4DM-CARD: 8-field canonical digest, hash formats, honesty/backdate guards,
 * and top-level metadata binding (schema, spec, author, epistemic <-> pi).
 */
export async function verify4DMCard(card) {
  const fail = (error) => ({
    ok: false,
    expected_h: "",
    actual_h: String(card?.h || ""),
    canonical_bytes: 0,
    error,
  });
  try {
    if (!card || typeof card !== "object") return fail("4DM-CARD must be an object");
    if (card.schema !== SCHEMA) return fail(`schema must be ${SCHEMA}, got ${JSON.stringify(card.schema)}`);
    if (card.spec !== FOURDMAP_SPEC) return fail(`spec must be ${FOURDMAP_SPEC}, got ${JSON.stringify(card.spec)}`);
    if (card.author !== AUTHOR) return fail(`author must be ${AUTHOR}, got ${JSON.stringify(card.author)}`);
    if (!HASH_RE.test(String(card.h ?? ""))) return fail("h must be a 64-character lowercase hex SHA-256 digest");
    if (!HASH_RE.test(String(card.prev ?? ""))) return fail("prev must be a 64-character lowercase hex SHA-256 digest");

    const epistemic = validateEpistemic(card.epistemic);
    if (epistemic !== card.epistemic) return fail("epistemic must be a canonical uppercase ladder value");
    const piIsEmpty = card.pi === PI_EMPTY;
    if ((epistemic === "ABSENT") !== piIsEmpty) {
      return fail('epistemic === "ABSENT" if and only if pi === "Π-EMPTY"');
    }
    if (!piIsEmpty) {
      if (!card.pi || typeof card.pi !== "object" || Array.isArray(card.pi)) {
        return fail("non-gap card pi must be an epistemic object");
      }
      if (card.pi.epistemic !== epistemic) {
        return fail(`top-level epistemic (${epistemic}) does not match pi.epistemic (${JSON.stringify(card.pi.epistemic)})`);
      }
    }
    if (piIsEmpty && card.delta && typeof card.delta === "object" && card.delta.change_kind !== "gap") {
      return fail("Π-EMPTY card must carry delta.change_kind = gap");
    }

    validateHonestyFlags(card);
    checkBackdateRefusal(card);
    if (card.gamma && typeof card.gamma === "object" && card.gamma.declared_at && card.t && typeof card.t === "object" && card.t.ingested_at) {
      if (compareSignedIsoEpochs(card.gamma.declared_at, card.t.ingested_at) < 0) {
        return fail("4DM-BACKDATE-REFUSE: gamma.declared_at precedes t.ingested_at");
      }
    }
    const expected = await computeCardDigest(card);
    const actual = String(card.h || "");
    const ok = expected === actual;
    return {
      ok,
      expected_h: expected,
      actual_h: actual,
      canonical_bytes: new TextEncoder().encode(canonicalJson(canonicalCardPayload(card))).length,
      ...(ok ? {} : { error: "4DM-CARD digest mismatch (HASH_FAIL)" }),
    };
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }
}
