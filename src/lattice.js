/**
 * Append-only lattice hash chain for AZNews articles, 4DM-CARD pins, Π-EMPTY gaps,
 * and open dissenting review annotations.
 * Author: Aziel Eliab only.
 */

import { AZNewsError, GENESIS_PREV, HONESTY_FLAGS, REFUSAL_CODES } from "./constants.js";
import { buildGapCard, verify4DMCard } from "./card.js";
import { sha256Canonical } from "./crypto.js";
import { scanIdentity, validateHonestyFlags } from "./guards.js";
import { ingestAndPinArticle } from "./ingest.js";
import { assertLambLens } from "./lamb.js";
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
  const seenHashes = new Set();
  let expectedPrev = GENESIS_PREV;

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    if (!entry || typeof entry !== "object") {
      errors.push({ chain_index: i, code: REFUSAL_CODES.HASH_FAIL, message: "entry must be an object" });
      continue;
    }

    if (entry.chain_index !== i) {
      errors.push({
        chain_index: i,
        code: REFUSAL_CODES.HASH_FAIL,
        message: `expected chain_index ${i}, got ${entry.chain_index}`,
      });
    }

    if (entry.prev_hash !== expectedPrev) {
      errors.push({
        chain_index: i,
        code: REFUSAL_CODES.HASH_FAIL,
        message: `prev_hash mismatch at index ${i}`,
      });
    }

    try {
      validateHonestyFlags(entry);
    } catch (err) {
      errors.push({
        chain_index: i,
        code: err instanceof AZNewsError ? err.code : REFUSAL_CODES.HONESTY_REFUSE,
        message: err instanceof Error ? err.message : String(err),
      });
    }

    if (entry.card) {
      const cardCheck = await verify4DMCard(entry.card);
      if (!cardCheck.ok) {
        errors.push({
          chain_index: i,
          code: REFUSAL_CODES.HASH_FAIL,
          message: cardCheck.error || "4DM-CARD verification failed",
        });
      }
      if (entry.card_hash !== entry.card.h) {
        errors.push({
          chain_index: i,
          code: REFUSAL_CODES.HASH_FAIL,
          message: "entry.card_hash does not match card.h",
        });
      }
    }

    if (entry.kind === "dissent_review") {
      const target = entry.dissent?.target_entry_hash;
      if (!target || !seenHashes.has(target)) {
        errors.push({
          chain_index: i,
          code: REFUSAL_CODES.DISSENT_INVALID,
          message: `dissent target_entry_hash ${JSON.stringify(target)} does not reference a prior entry`,
        });
      }
    }

    const expectedEntryHash = await computeEntryHash(entry);
    if (entry.entry_hash !== expectedEntryHash) {
      errors.push({
        chain_index: i,
        code: REFUSAL_CODES.HASH_FAIL,
        message: `entry_hash mismatch at index ${i}`,
      });
    }

    seenHashes.add(entry.entry_hash);
    expectedPrev = String(entry.entry_hash || "");
  }

  return {
    ok: errors.length === 0,
    checked: entries.length,
    head_hash: entries.length > 0 ? String(entries[entries.length - 1].entry_hash || GENESIS_PREV) : GENESIS_PREV,
    errors,
  };
}
