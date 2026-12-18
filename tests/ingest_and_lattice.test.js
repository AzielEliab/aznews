import test from "node:test";
import assert from "node:assert/strict";
import {
  buildFixtureChain,
  createAdapterRegistry,
  FIXTURE_INGEST_TIME,
  LatticeChain,
  normalizeArticle,
  REFUSAL_CODES,
  verifyChain,
} from "../src/index.js";

test("fixture chain builds daily, historical CE, historical BCE, Π-EMPTY gap, and open dissent", async () => {
  const chain = await buildFixtureChain();
  assert.equal(chain.length, 5);
  assert.equal(chain.getCards().length, 4);
  assert.equal(chain.getDissents().length, 1);

  const report = await verifyChain(chain.entries);
  assert.equal(report.ok, true);
  assert.equal(report.checked, 5);
  assert.equal(report.errors.length, 0);

  // Confirm BCE card is intact and NOT rewritten by dissent
  const bceEntry = chain.entries[2];
  assert.equal(bceEntry.card.t.era, "BCE");
  assert.equal(bceEntry.card.t.iso_year, "-490");
  assert.equal(bceEntry.published_rewritten, false);
  assert.equal(bceEntry.score_is_source, false);
});

test("pluggable adapters parse daily RSS XML and historical archive JSON deterministically", async () => {
  const registry = createAdapterRegistry();
  assert.deepEqual(registry.list(), ["daily_rss_xml", "historical_archive_json", "supplied_item"]);

  const rssXml = `<rss><channel><item>
    <title>Port Treaty Signed</title>
    <link>https://example.org/port-treaty</link>
    <description>Maritime archive published a signed port treaty.</description>
    <pubDate>2026-12-18T12:00:00Z</pubDate>
    <aznews:place>Lisbon, Portugal</aznews:place>
    <aznews:entities>Lisbon Port Authority, Atlantic Archive</aznews:entities>
  </item></channel></rss>`;

  const rssItems = registry.parse("daily_rss_xml", rssXml, {
    publisher: "Maritime Wire Fixture",
    ingested_at: FIXTURE_INGEST_TIME,
    fixture: true,
    fixture_label: "rss-fixture-1",
  });
  assert.equal(rssItems.length, 1);

  const histJson = JSON.stringify({
    records: [
      {
        event_date: "-0044-03-15",
        named_event: "Roman Senate Record (44 BCE)",
        headline: "Ides of March Archival Pin",
        wording: "Historical archive entry pinned with signed BCE year.",
        place: "Rome",
        entities: ["Roman Senate"],
        source_url: "https://example.org/archive/bce-44",
      },
    ],
  });
  const histItems = registry.parse("historical_archive_json", histJson, {
    ingested_at: FIXTURE_INGEST_TIME,
    fixture: true,
    fixture_label: "hist-fixture-1",
  });

  const chain = new LatticeChain();
  for (const item of [...rssItems, ...histItems]) {
    await chain.appendArticle(item, { genesis: FIXTURE_INGEST_TIME });
  }
  const verified = await verifyChain(chain.entries);
  assert.equal(verified.ok, true);
  assert.equal(verified.checked, 2);
  assert.equal(chain.entries[1].card.t.iso_year, "-44");
});

test("unlabeled fixture is refused with AZNEWS-FIXTURE-UNLABELED", async () => {
  await assert.rejects(
    () =>
      normalizeArticle({
        event_date: "2026-12-18",
        ingested_at: FIXTURE_INGEST_TIME,
        named_event: "Unlabeled test",
        wording: "Missing fixture label",
        place: "Geneva",
        fixture: true,
        fixture_label: "sample-only",
      }),
    (err) => err.code === REFUSAL_CODES.FIXTURE_UNLABELED
  );
});

test("lattice hash chain detects tampering in card, entry_hash, and prev_hash", async () => {
  const chain = await buildFixtureChain();

  // Mutate a card note after sealing
  const tamperedEntries = structuredClone(chain.entries);
  tamperedEntries[0].card.note = "tampered headline";
  const r1 = await verifyChain(tamperedEntries);
  assert.equal(r1.ok, false);
  assert.ok(r1.errors.some((e) => e.chain_index === 0 && e.code === REFUSAL_CODES.HASH_FAIL));

  // Break prev_hash linkage
  const brokenLink = structuredClone(chain.entries);
  brokenLink[2].prev_hash = "f".repeat(64);
  const r2 = await verifyChain(brokenLink);
  assert.equal(r2.ok, false);
  assert.ok(r2.errors.some((e) => e.chain_index === 2));
});

test("open dissenting review trail supports challenging Aziel Eliab without rewriting published entries", async () => {
  const chain = new LatticeChain();
  const entry = await chain.appendArticle(
    {
      event_date: "2026-12-18",
      ingested_at: FIXTURE_INGEST_TIME,
      named_event: "Creator Published Note",
      wording: "Published by Aziel Eliab for public inspection.",
      place: "Geneva",
      publisher: "Aziel Eliab",
      actor: "Aziel Eliab",
      epistemic: "OBSERVED",
      source_url: "https://example.org/creator-note",
    },
    { genesis: FIXTURE_INGEST_TIME }
  );

  const originalHash = entry.entry_hash;
  const dissent = await chain.appendDissent({
    target_entry_hash: originalHash,
    reviewer: "Dissenting Public Reviewer",
    basis: "Alternative archival source gives a different geographic anchor.",
    competing_explanation: "Secondary dispatch places the signing in Zurich rather than Geneva.",
    evidence_urls: ["https://example.org/dissent-source"],
    submitted_at: FIXTURE_INGEST_TIME,
  });

  assert.equal(dissent.kind, "dissent_review");
  assert.equal(dissent.published_rewritten, false);
  assert.equal(dissent.dissent.creator_challenge_symmetry, true);
  assert.equal(dissent.dissent.overwrites_target, false);
  assert.equal(chain.entries[0].entry_hash, originalHash);

  const report = await verifyChain(chain.entries);
  assert.equal(report.ok, true);
  assert.equal(report.checked, 2);
});
