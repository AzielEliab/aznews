/**
 * Deterministic daily, historical (CE & BCE), Π-EMPTY gap, and dissenting-review fixtures.
 * Author: Aziel Eliab only.
 */

import { LatticeChain } from "./lattice.js";

export const FIXTURE_INGEST_TIME = "2026-12-18T00:00:00Z";

export const FIXTURE_ARTICLES = Object.freeze([
  {
    id: "azn-fixture-daily-2026",
    mode: "daily",
    event_date: "2026-12-18T06:00:00Z",
    published_at: "2026-12-18T06:00:00Z",
    ingested_at: FIXTURE_INGEST_TIME,
    declared_at: FIXTURE_INGEST_TIME,
    named_event: "Open Archive Temporal Pinning Release",
    headline: "Open Archive Temporal Pinning Release Published for 4DMap Review",
    wording:
      "Daily fixture record demonstrating temporal pinning of a named release event, geographic anchor, and entity graph onto a 4DM-CARD lattice.",
    place: "Geneva, Switzerland",
    lat: 46.2044,
    lon: 6.1432,
    entities: ["AZNews", "4DMap", "Open Archive Consortium"],
    locations: ["Geneva, Switzerland"],
    epistemic: "OBSERVED",
    epistemic_note: "Daily fixture modeled as a direct contemporary observation.",
    publisher: "AZNews Daily Fixture Desk",
    source_url: "https://example.org/aznews/fixtures/2026-12-18-open-archive",
    fixture: true,
    fixture_label: "aznews-fixture-daily-2026",
  },
  {
    id: "azn-fixture-hist-1914",
    mode: "historical",
    event_date: "1914-06-28",
    published_at: "1914-06-29",
    ingested_at: FIXTURE_INGEST_TIME,
    declared_at: FIXTURE_INGEST_TIME,
    named_event: "Sarajevo Dispatch Archive Record (1914)",
    headline: "Historical Press Dispatch from Sarajevo, June 1914",
    wording:
      "Historical fixture demonstrating separation of historic event epoch (T = 1914-06-28) from ingest-time graph declaration (Γ declared_at = 2026-12-18) under 4DM-BACKDATE-REFUSE.",
    place: "Sarajevo",
    lat: 43.8563,
    lon: 18.4131,
    entities: ["Sarajevo Municipal Archive", "European Wire Press"],
    locations: ["Sarajevo"],
    epistemic: "RECONSTRUCTED",
    epistemic_note: "Reconstructed from archived 1914 newspaper dispatches.",
    publisher: "Historical Press Archive Fixture",
    source_url: "https://example.org/aznews/fixtures/1914-06-28-sarajevo",
    fixture: true,
    fixture_label: "aznews-fixture-historical-1914",
  },
  {
    id: "azn-fixture-bce-0490",
    mode: "historical",
    event_date: "-0490-09-12",
    published_at: "-0440",
    ingested_at: FIXTURE_INGEST_TIME,
    declared_at: FIXTURE_INGEST_TIME,
    named_event: "Plain of Marathon Historical Record (490 BCE)",
    headline: "Classical Chronicle Pin for Marathon (-0490)",
    wording:
      "Ancient historical fixture demonstrating signed ISO BCE year handling (-0490-09-12) without backdating Γ.",
    place: "Marathon, Attica",
    lat: 38.1531,
    lon: 23.9628,
    entities: ["Attica", "Herodotus Chronicle"],
    locations: ["Marathon, Attica"],
    epistemic: "RECONSTRUCTED",
    epistemic_note: "Reconstructed from classical historiography; exact day remains debated by historians.",
    publisher: "Classical Chronicle Fixture",
    source_url: "https://example.org/aznews/fixtures/bce-0490-marathon",
    fixture: true,
    fixture_label: "aznews-fixture-bce-0490",
  },
]);

export async function buildFixtureChain() {
  const chain = new LatticeChain();
  for (const article of FIXTURE_ARTICLES) {
    await chain.appendArticle(article, { genesis: FIXTURE_INGEST_TIME });
  }

  await chain.appendGap({
    query_epoch: "-3200",
    layer: "aznews.historical",
    ingested_at: FIXTURE_INGEST_TIME,
    reason: "No contemporaneous news dispatch covers -3200; recorded as Π-EMPTY without infilling.",
    src: "aznews.fixture.gap",
  });

  const bceEntry = chain.entries[2];
  await chain.appendDissent({
    target_entry_hash: String(bceEntry.entry_hash),
    reviewer: "Independent Chronology Reviewer",
    basis: "Classical lunar calendar conversion yields either August or September 490 BCE.",
    competing_explanation:
      "Pinning to year granularity (-490) with a month-span interval may better reflect primary sources.",
    evidence_urls: ["https://example.org/aznews/fixtures/dissent-marathon-calendar"],
    submitted_at: FIXTURE_INGEST_TIME,
  });

  return chain;
}
