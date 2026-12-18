/**
 * Append-only lattice hash chain for AZNews articles, 4DM-CARD pins, Π-EMPTY gaps,
 * and open dissenting review annotations.
 * Author: Aziel Eliab only.
 */

import { AZNewsError, GENESIS_PREV, HONESTY_FLAGS, REFUSAL_CODES } from "./constants.js";
import { buildGapCard, verify4DMCard } from "./card.js";
import { sha256Canonical } from "./crypto.js";
import { scanIdentity, validateHonestyFlags } from "./guards.js";
import { computeArticleContentHash, computeArticleSourceHash, ingestAndPinArticle } from "./ingest.js";
import { assertLambLens, findCreatorExemption } from "./lamb.js";
import { parseSignedIsoEpoch } from "./time.js";

export async function computeEntryHash(entry) {
  return sha256Canonical({
    card_hash: entry.card_hash ?? null,
    chain_index: entry.chain_index,
    content_hash: entry.content_hash ?? null,
    dissent: entry.dissent ?? null,
    kind: entry.kind,
    prev_hash: entry.prev_hash,
    published_rewritten: entry.published_rewritten,
    score_is_source: entry.score_is_source,
    source_hash: entry.source_hash ?? null,
    timestamp: entry.timestamp,
    // Full canonical digest of the stored article (event_pin only), so ANY article field mutation breaks entry_hash.
    article_hash: entry.kind === "event_pin" ? (entry.article_hash ?? null) : null,
    // Bind top-level card metadata that the 8-field 4DM-CARD h does not cover.
    card_meta: entry.card
      ? {
          author: entry.card.author ?? null,
          epistemic: entry.card.epistemic ?? null,
          schema: entry.card.schema ?? null,
          spec: entry.card.spec ?? null,
        }
      : null,
  });
}

export class LatticeChain {
  constructor(initialEntries = []) {
    this.entries = Array.isArray(initialEntries) ? [...initialEntries] : [];
  }

  get headHash() {
    if (this.entries.length === 0) return GENESIS_PREV;
    return String(this.entries[this.entries.length - 1].entry_hash);
  }

  get length() {
    return this.entries.length;
  }

  async appendArticle(rawArticle, opts = {}) {
    const prevHash = this.headHash;
    const { article, card } = await ingestAndPinArticle(rawArticle, {
      prev: prevHash,
      genesis: opts.genesis,
    });

    const entry = {
      chain_index: this.entries.length,
      kind: "event_pin",
      timestamp: article.ingested_at,
      prev_hash: prevHash,
      content_hash: article.content_hash,
      source_hash: article.source_hash,
      card_hash: card.h,
      article,
      article_hash: await sha256Canonical(article),
      card,
      dissent: null,
      ...HONESTY_FLAGS,
      entry_hash: "",
    };

    entry.entry_hash = await computeEntryHash(entry);
    this.entries.push(entry);
    return entry;
  }

  async appendGap(params) {
    const prevHash = this.headHash;
    const card = await buildGapCard({ ...params, prev: prevHash });
    const content_hash = await sha256Canonical({
      kind: "gap_record",
      query_epoch: card.t.epoch,
      note: card.note,
    });
    const source_hash = await sha256Canonical({ src: card.src, epistemic: "ABSENT" });

    const entry = {
      chain_index: this.entries.length,
      kind: "gap_record",
      timestamp: card.t.ingested_at,
      prev_hash: prevHash,
      content_hash,
      source_hash,
      card_hash: card.h,
      article: null,
      card,
      dissent: null,
      infilled: false,
      ...HONESTY_FLAGS,
      entry_hash: "",
    };

    entry.entry_hash = await computeEntryHash(entry);
    this.entries.push(entry);
    return entry;
  }

  async appendDissent(params) {
    scanIdentity(params);
    // Refuse caller-supplied honesty violations before anything is overwritten by HONESTY_FLAGS.
    validateHonestyFlags(params);
    if (findCreatorExemption(params)) {
      throw new AZNewsError(
        REFUSAL_CODES.LAMB_LENS_REFUSE,
        "creator_exempt / bypass_for_creator is refused: creator-challenge symmetry forbids exemptions."
      );
    }
    const targetHash = String(params.target_entry_hash || "").trim();
    const target = this.entries.find((e) => e.entry_hash === targetHash);
    if (!target) {
      throw new AZNewsError(
        REFUSAL_CODES.DISSENT_INVALID,
        `Cannot attach dissent: target_entry_hash ${JSON.stringify(targetHash)} not found in chain.`
      );
    }

    const reviewer = String(params.reviewer || "").trim();
    const basis = String(params.basis || "").trim();
    const competingExplanation = String(params.competing_explanation || "").trim();
    if (!reviewer || !basis || !competingExplanation) {
      throw new AZNewsError(
        REFUSAL_CODES.DISSENT_INVALID,
        "Dissent record requires reviewer, basis, and competing_explanation."
      );
    }

    const submittedAt = parseSignedIsoEpoch(params.submitted_at || new Date().toISOString()).normalized;
    const evidenceUrls = Array.from(
      new Set((params.evidence_urls || []).map((u) => String(u).trim()).filter(Boolean))
    ).sort();

    assertLambLens({
      ...params,
      actor: reviewer,
      summary: basis,
      note: competingExplanation,
      ...HONESTY_FLAGS,
    });

    const dissentRecord = {
      target_entry_hash: targetHash,
      target_card_hash: target.card_hash || null,
      reviewer,
      basis,
      competing_explanation: competingExplanation,
      evidence_urls: evidenceUrls,
      submitted_at: submittedAt,
      creator_challenge_symmetry: true,
      overwrites_target: false,
    };

    const content_hash = await sha256Canonical(dissentRecord);
    const source_hash = await sha256Canonical({ reviewer, evidence_urls: evidenceUrls, submitted_at: submittedAt });
    const prevHash = this.headHash;

    const entry = {
      chain_index: this.entries.length,
      kind: "dissent_review",
      timestamp: submittedAt,
      prev_hash: prevHash,
      content_hash,
      source_hash,
      card_hash: target.card_hash || null,
      article: null,
      card: null,
      dissent: dissentRecord,
      ...HONESTY_FLAGS,
      entry_hash: "",
    };

    entry.entry_hash = await computeEntryHash(entry);
    this.entries.push(entry);
    return entry;
  }

  getCards() {
    return this.entries.filter((e) => e.card).map((e) => e.card);
  }

  getDissents() {
    return this.entries.filter((e) => e.kind === "dissent_review").map((e) => e.dissent);
  }

  toJSON() {
    return {
      length: this.entries.length,
      head_hash: this.headHash,
      entries: this.entries,
      ...HONESTY_FLAGS,
    };
  }
}

const ENTRY_KINDS = new Set(["event_pin", "gap_record", "dissent_review"]);

export async function verifyChain(entries) {
  if (!Array.isArray(entries)) {
    return {
      ok: false,
      checked: 0,
      head_hash: GENESIS_PREV,
      errors: [{ chain_index: -1, code: REFUSAL_CODES.HASH_FAIL, message: "entries must be an array" }],
    };
  }

  const errors = [];
  const seen = new Map();
  let expectedPrev = GENESIS_PREV;

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    const push = (code, message) => errors.push({ chain_index: i, code, message });
    if (!entry || typeof entry !== "object") {
      push(REFUSAL_CODES.HASH_FAIL, "entry must be an object");
      continue;
    }

    if (entry.chain_index !== i) push(REFUSAL_CODES.HASH_FAIL, `expected chain_index ${i}, got ${entry.chain_index}`);
    if (entry.prev_hash !== expectedPrev) push(REFUSAL_CODES.HASH_FAIL, `prev_hash mismatch at index ${i}`);
    if (!ENTRY_KINDS.has(entry.kind)) push(REFUSAL_CODES.HASH_FAIL, `unknown entry kind ${JSON.stringify(entry.kind)}`);

    // Honesty flags on the entry, its article, its card, and its dissent (recursive, case-insensitive).
    for (const [label, payload] of [["entry", entry], ["article", entry.article], ["card", entry.card], ["dissent", entry.dissent]]) {
      if (!payload) continue;
      try {
        validateHonestyFlags(payload);
      } catch (err) {
        push(err instanceof AZNewsError ? err.code : REFUSAL_CODES.HONESTY_REFUSE, `${label}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    if (entry.kind === "event_pin") {
      if (!entry.article || typeof entry.article !== "object") {
        push(REFUSAL_CODES.HASH_FAIL, "event_pin entry must carry its article");
      } else {
        const a = entry.article;
        const rc = await computeArticleContentHash(a);
        const rs = await computeArticleSourceHash(a);
        if (!(rc === a.content_hash && a.content_hash === entry.content_hash)) {
          push(REFUSAL_CODES.HASH_FAIL, "article content_hash does not match recomputed article content (silent rewrite)");
        }
        if (!(rs === a.source_hash && a.source_hash === entry.source_hash)) {
          push(REFUSAL_CODES.HASH_FAIL, "article source_hash does not match recomputed article source (silent rewrite)");
        }
      }
      if (entry.article && typeof entry.article === "object") {
        const articleHash = await sha256Canonical(entry.article);
        if (entry.article_hash !== articleHash) {
          push(REFUSAL_CODES.HASH_FAIL, "article_hash does not match the full canonical digest of entry.article (article field mutation)");
        }
      }
      if (!entry.card) push(REFUSAL_CODES.HASH_FAIL, "event_pin entry must carry its 4DM-CARD");
      if (entry.dissent) push(REFUSAL_CODES.HASH_FAIL, "unexpected dissent payload on event_pin entry");
      if (entry.article && entry.card && typeof entry.card.pi === "object" && entry.card.pi) {
        if (entry.card.pi.content_hash && entry.card.pi.content_hash !== entry.article.content_hash) {
          push(REFUSAL_CODES.HASH_FAIL, "card pi.content_hash does not match article.content_hash");
        }
        if (entry.card.pi.source_hash && entry.card.pi.source_hash !== entry.article.source_hash) {
          push(REFUSAL_CODES.HASH_FAIL, "card pi.source_hash does not match article.source_hash");
        }
        if (entry.card.epistemic !== entry.article.epistemic) {
          push(REFUSAL_CODES.HASH_FAIL, "card.epistemic does not match article.epistemic");
        }
        const a = entry.article;
        const c = entry.card;
        const same = (x, y) => JSON.stringify(x ?? null) === JSON.stringify(y ?? null);
        if (!same(a.entities, c.gamma?.entities)) push(REFUSAL_CODES.HASH_FAIL, "article.entities does not match card.gamma.entities");
        if (!same(a.locations, c.gamma?.locations)) push(REFUSAL_CODES.HASH_FAIL, "article.locations does not match card.gamma.locations");
        if (!same(a.lat, c.delta?.lat)) push(REFUSAL_CODES.HASH_FAIL, "article.lat does not match card.delta.lat");
        if (!same(a.lon, c.delta?.lon)) push(REFUSAL_CODES.HASH_FAIL, "article.lon does not match card.delta.lon");
        if (!same(a.epistemic_note, c.pi.epistemic_note)) push(REFUSAL_CODES.HASH_FAIL, "article.epistemic_note does not match card.pi.epistemic_note");
      }
    } else if (entry.kind === "gap_record") {
      if (entry.article !== null && entry.article !== undefined) push(REFUSAL_CODES.HASH_FAIL, "unexpected article payload on gap_record entry");
      if (entry.dissent !== null && entry.dissent !== undefined) push(REFUSAL_CODES.HASH_FAIL, "unexpected dissent payload on gap_record entry");
      if (!entry.card) {
        push(REFUSAL_CODES.HASH_FAIL, "gap_record entry must carry its gap card");
      } else {
        if (entry.card.epistemic !== "ABSENT") push(REFUSAL_CODES.HASH_FAIL, "gap_record card must be ABSENT");
        const ec = await sha256Canonical({ kind: "gap_record", query_epoch: entry.card.t?.epoch, note: entry.card.note });
        const es = await sha256Canonical({ src: entry.card.src, epistemic: "ABSENT" });
        if (ec !== entry.content_hash) push(REFUSAL_CODES.HASH_FAIL, "gap_record content_hash mismatch");
        if (es !== entry.source_hash) push(REFUSAL_CODES.HASH_FAIL, "gap_record source_hash mismatch");
      }
    } else if (entry.kind === "dissent_review") {
      if (entry.article !== null && entry.article !== undefined) push(REFUSAL_CODES.HASH_FAIL, "unexpected article payload on dissent_review entry");
      if (entry.card !== null && entry.card !== undefined) push(REFUSAL_CODES.HASH_FAIL, "unexpected card payload on dissent_review entry");
      const d = entry.dissent;
      if (!d || typeof d !== "object") {
        push(REFUSAL_CODES.DISSENT_INVALID, "dissent_review entry must carry its dissent payload");
      } else {
        const target = d.target_entry_hash;
        const targetEntry = target ? seen.get(target) : undefined;
        if (!targetEntry) {
          push(REFUSAL_CODES.DISSENT_INVALID, `dissent target_entry_hash ${JSON.stringify(target)} does not reference a prior entry`);
        } else if ((d.target_card_hash ?? null) !== (targetEntry.card_hash ?? null)) {
          push(REFUSAL_CODES.DISSENT_INVALID, "dissent target_card_hash does not match target entry card_hash");
        }
        if ((entry.card_hash ?? null) !== (d.target_card_hash ?? null)) {
          push(REFUSAL_CODES.DISSENT_INVALID, "dissent entry card_hash does not match dissent.target_card_hash");
        }
        const ec = await sha256Canonical(d);
        const es = await sha256Canonical({ reviewer: d.reviewer, evidence_urls: d.evidence_urls, submitted_at: d.submitted_at });
        if (ec !== entry.content_hash) push(REFUSAL_CODES.HASH_FAIL, "dissent content_hash does not match stored dissent payload");
        if (es !== entry.source_hash) push(REFUSAL_CODES.HASH_FAIL, "dissent source_hash does not match stored dissent payload");
        if (d.overwrites_target !== false || d.creator_challenge_symmetry !== true) {
          push(REFUSAL_CODES.DISSENT_INVALID, "dissent must keep overwrites_target=false and creator_challenge_symmetry=true");
        }
      }
    }

    if (entry.card) {
      const cardCheck = await verify4DMCard(entry.card);
      if (!cardCheck.ok) push(REFUSAL_CODES.HASH_FAIL, cardCheck.error || "4DM-CARD verification failed");
      if (entry.card_hash !== entry.card.h) push(REFUSAL_CODES.HASH_FAIL, "entry.card_hash does not match card.h");
      if (entry.card.prev !== entry.prev_hash) push(REFUSAL_CODES.HASH_FAIL, "card.prev does not match entry.prev_hash");
    }

    const expectedEntryHash = await computeEntryHash(entry);
    if (entry.entry_hash !== expectedEntryHash) push(REFUSAL_CODES.HASH_FAIL, `entry_hash mismatch at index ${i}`);

    seen.set(entry.entry_hash, entry);
    expectedPrev = String(entry.entry_hash || "");
  }

  return {
    ok: errors.length === 0,
    checked: entries.length,
    head_hash: entries.length > 0 ? String(entries[entries.length - 1].entry_hash || GENESIS_PREV) : GENESIS_PREV,
    errors,
  };
}
