# AZNews

Daily and historical news aggregation temporally pinning named events, locations, and entities for 4DMap (`4DM-CARD`), hash-chained through the lattice.

Author: **Aziel Eliab**  
License: Apache-2.0  
Download: <https://github.com/AzielEliab/aznews/archive/refs/heads/main.zip>

## Overview

**AZNews** is a standalone, zero-dependency news aggregation and temporal-pinning engine built to feed [AzielEliab/4dmap](https://github.com/AzielEliab/4dmap) (`4DM-CARD` Phase 0/1 schema). It ingests **daily** and **historical** news records (CE and signed ISO BCE years), extracts named events, locations, and entities, pins them onto the four 4DMap axes (`T`, `Δ`, `Γ`, `Π`), and appends every article, pin, `Π-EMPTY` gap, and dissenting review annotation to a SHA-256 lattice hash chain.

## Quick Start

```bash
# Run the full test suite (Node.js >= 20, zero external dependencies)
npm test

# Inspect the built-in daily + historical + BCE + Π-EMPTY + dissent fixture chain
npm run demo

# Verify the lattice hash chain
npm run verify

# Run a Peace -> Clarity -> Service Lamb Lens check
npm run lamb-check
```

## Architecture

- `src/constants.js` — Canonical 4DMap Phase 0/1 constants, 6-level epistemic ladder, `Peace → Clarity → Service` Lamb Lens, and explicit honesty flags.
- `src/crypto.js` — Portable Web Crypto SHA-256 and sorted-key compact UTF-8 canonical JSON (shared across Node.js and Cloudflare Workers).
- `src/time.js` — Signed ISO BCE/CE year parser and comparator (`-9999`, `-0490-09-12`, `1914-06-28`, `2026-12-18T06:00:00Z`).
- `src/guards.js` — Fail-closed identity/privacy, intent, honesty-flag, and `4DM-BACKDATE-REFUSE` guards.
- `src/lamb.js` — Canonical **`Peace → Clarity → Service`** Lamb Lens gate (`SOVEREIGN = false`, creator-challenge symmetry enforced with zero exemption for Aziel Eliab or any operator).
- `src/card.js` — `4DM-CARD` builder, `Π-EMPTY` gap builder (`infilled: false`), and canonical 8-field SHA-256 verifier.
- `src/ingest.js` — Deterministic daily & historical news normalizer and pluggable adapter registry (`supplied_item`, `daily_rss_xml`, `historical_archive_json`).
- `src/lattice.js` — Append-only lattice hash chain (`prev_hash`, `content_hash`, `source_hash`, `card_hash`, `chain_index`, `entry_hash`) with open dissenting review annotations (`published_rewritten: false`, `score_is_source: false`).
- `src/fixtures.js` — Explicitly labeled deterministic fixtures (daily CE, historical CE, historical BCE, `Π-EMPTY` gap, and dissenting review).
- `worker/src/index.js` & `worker/wrangler.toml` — Cloudflare Worker surface sharing `src/` directly for branch/fork download tracking (`/download`, `/v1/downloads`) and read/verify APIs (`/v1/health`, `/v1/cards`, `/v1/chain/verify`, `/v1/lamb-check`).

## 4DMap (`4DM-CARD`) Compatibility

| Axis | Glyph | Role in AZNews |
|---|---|---|
| Temporal | `T` | Signed ISO BCE/CE event date (`epoch`, `iso_year`, `era`, `granularity`) strictly separated from `ingested_at` |
| Spatial / Change | `Δ` | Geographic anchor (`place`, `lat`, `lon`) and temporal interval (`span_from`, `span_to`, `change_kind`) |
| Graph / Entities | `Γ` | Named event, extracted `entities`, `locations`, and ingest-time `declared_at` (`4DM-BACKDATE-REFUSE` enforced) |
| Pattern / Epistemic | `Π` | 6-level epistemic ladder (`OBSERVED`, `RECONSTRUCTED`, `MODELED`, `PROJECTED`, `POSSIBILITY`, `ABSENT`), source/content digests, or `Π-EMPTY` (`infilled: false`) |

## Honesty Flags

| Flag | Value | Meaning |
|---|---|---|
| `installed` | `false` | Local/library source only; no host-installed daemon claimed |
| `engine_installed` | `false` | No external engine installation claimed |
| `live` | `false` | No live production fabric claimed |
| `live_feeds_polling` | `false` | Adapters are deterministic/offline by default; no background polling |
| `worker_deployed` | `false` | Cloudflare Worker source is included but NOT deployed |
| `spend` | `false` | Zero paid APIs, zero paid bindings |
| `new_door` | `false` | Cites/pairs with 4DMap without creating a second door |
| `score_is_source` | `false` | Scores never substitute for primary source attribution |
| `published_rewritten` | `false` | Dissenting reviews append to the chain; published entries are never rewritten |
| `sovereign` | `false` | Instrument only; human reviewers retain independent judgment |

See `docs/AZNEWS-SPEC.md` for the full technical specification.

## About Aziel

Author: **Aziel Eliab** — independent researcher, software developer, engineer, designer, and digital rights activist. Forks are always allowed under the Apache-2.0 license.
