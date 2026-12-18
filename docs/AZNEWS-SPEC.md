# AZNews Technical Specification (AZNEWS-1.0)

Author: **Aziel Eliab**  
License: Apache-2.0  
4DMap Alignment: `4DM-WP-1.0` / `4DM-CARD` Phase 0/1

## 1. Purpose

AZNews aggregates daily and historical news records, temporally pins named events, locations, and entities into `4DM-CARD` objects compatible with `AzielEliab/4dmap`, and records every ingest, pin, `Π-EMPTY` gap, and dissenting review annotation in an append-only SHA-256 lattice hash chain.

## 2. Four Axes & Signed ISO BCE/CE Epochs

- **`T` (Temporal):** Supports signed ISO BCE/CE years (e.g., `-9999`, `-0490-09-12`, `1914-06-28`, `2026-12-18T06:00:00Z`). Event date is never replaced by upload or ingest time.
- **`Δ` (Spatial / Change):** Carries `place`, optional validated `lat`/`lon` pair, `span_from`, `span_to`, and `change_kind`.
- **`Γ` (Graph / Entities):** Carries `named_event`, sorted deduplicated `entities`, `locations`, and `declared_at`.
  - **`4DM-BACKDATE-REFUSE`:** Any `backdate_class: true` flag or `declared_at` earlier than `genesis` / `ingested_at` is refused fail-closed. Historic epochs belong on `T`; `Γ` is stamped at ingest time.
- **`Π` (Pattern / Epistemic):** Carries one of the 6 epistemic ladder levels:
  `OBSERVED`, `RECONSTRUCTED`, `MODELED`, `PROJECTED`, `POSSIBILITY`, `ABSENT`.
  - Missing eras or uncovered queries emit an explicit `ABSENT` / `Π-EMPTY` card with `infilled: false`.

## 3. Canonical `4DM-CARD` Digest

Matches `AzielEliab/4dmap/fourdmap/card.py`:
- Hashed fields (excluding `h`): `delta`, `gamma`, `id`, `note`, `pi`, `prev`, `src`, `t`.
- Encoding: UTF-8 JSON, recursively sorted keys, compact separators (`,` and `:`), lowercase hex SHA-256.
- Genesis `prev`: 64 zero hex characters (`0000...0000`).

## 4. Lattice Hash Chain & Open Dissenting Review Trail

Each chain entry records:
- `chain_index` (monotonic from `0`)
- `kind` (`event_pin`, `gap_record`, or `dissent_review`)
- `prev_hash` (genesis `0*64`, then prior `entry_hash`)
- `content_hash` (SHA-256 of normalized content)
- `source_hash` (SHA-256 of source attribution metadata)
- `card_hash` (`card.h` for pinned cards / target card hash for dissents)
- `entry_hash` (SHA-256 of canonical entry payload)
- `published_rewritten: false` and `score_is_source: false`

Dissenting reviewers append `dissent_review` entries referencing `target_entry_hash` with `reviewer`, `basis`, `competing_explanation`, and `evidence_urls`. Published entries are never overwritten or deleted.

## 5. Lamb Lens & Creator-Challenge Symmetry

All records and worker checks follow the canonical Lamb Lens order:

**`Peace → Clarity → Service`**

- `SOVEREIGN = false` (AZNews is an instrument, never a final authority).
- **Creator-challenge symmetry:** `Aziel Eliab` and every other operator or reviewer are evaluated under identical rules with zero exemptions (`creator_exempt: false`, `creator_challenge_symmetry: true`).

## 6. Honesty & Privacy Invariants

- Public identity is **Aziel Eliab** only. Private identity keys (`legal_name`, `home_address`, `county`, etc.) and phrases are refused with `IDENTITY_LEAK`.
- Zero false `LIVE` claims: `installed: false`, `engine_installed: false`, `live: false`, `live_feeds_polling: false`, `worker_deployed: false`, `spend: false`, `new_door: false`.
