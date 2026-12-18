import test from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/src/index.js";
import {
  build4DMCard,
  buildFixtureChain,
  createAdapterRegistry,
  evaluateLambLens,
  FIXTURE_INGEST_TIME,
  LatticeChain,
  normalizeArticle,
  parseDailyRssXml,
  parseSignedIsoEpoch,
  REFUSAL_CODES,
  toIsoUtc,
  validateHonestyFlags,
  verify4DMCard,
  verifyChain,
} from "../src/index.js";

const clone = (v) => structuredClone(v);
async function postVerify(entries) {
  return worker.fetch(
    new Request("https://aznews.example/v1/chain/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ entries }),
    })
  );
}
async function assertChainRejects(entries) {
  const report = await verifyChain(entries);
  assert.equal(report.ok, false);
  const res = await postVerify(entries);
  assert.equal(res.status, 422);
  assert.equal((await res.json()).ok, false);
}

test("baseline fixture chain still verifies after fixes", async () => {
  const chain = await buildFixtureChain();
  assert.equal((await verifyChain(chain.entries)).ok, true);
  assert.equal((await postVerify(chain.entries)).status, 200);
});

// ---- P2-1 ----
for (const field of ["wording", "headline", "source_url", "content_hash", "source_hash"]) {
  test(`P2-1 verifyChain rejects silent article rewrite of ${field}`, async () => {
    const chain = await buildFixtureChain();
    const entries = clone(chain.entries);
    entries[0].article[field] = field.endsWith("_hash") ? "a".repeat(64) : "silently rewritten " + field;
    await assertChainRejects(entries);
  });
}

test("P2-1 rejects entry.content_hash/source_hash diverging from article", async () => {
  const chain = await buildFixtureChain();
  const a = clone(chain.entries);
  a[1].content_hash = "b".repeat(64);
  await assertChainRejects(a);
  const b = clone(chain.entries);
  b[1].source_hash = "c".repeat(64);
  await assertChainRejects(b);
});

test("P2-1 rejects unexpected article payloads on gap and dissent entries", async () => {
  const chain = await buildFixtureChain();
  const gap = clone(chain.entries);
  gap[3].article = clone(chain.entries[0].article);
  await assertChainRejects(gap);
  const dis = clone(chain.entries);
  dis[4].article = clone(chain.entries[0].article);
  await assertChainRejects(dis);
});

test("P2-1 rejects rewritten dissent payload", async () => {
  const chain = await buildFixtureChain();
  const entries = clone(chain.entries);
  entries[4].dissent.competing_explanation = "rewritten dissent";
  await assertChainRejects(entries);
});

test("AZBot-1 verifyChain re-validates honesty flags on entry.article", async () => {
  const chain = await buildFixtureChain();
  const entries = clone(chain.entries);
  entries[0].article.live = true;
  await assertChainRejects(entries);
  const nested = clone(chain.entries);
  nested[0].article.meta = { LIVE: true };
  await assertChainRejects(nested);
});

// ---- P2-2 ----
test("P2-2 verify4DMCard and verifyChain reject mutated card.epistemic", async () => {
  const chain = await buildFixtureChain();
  const base = chain.entries[1].card;
  assert.equal(base.epistemic, "RECONSTRUCTED");
  for (const next of ["PROJECTED", "ABSENT"]) {
    const card = { ...clone(base), epistemic: next };
    assert.equal((await verify4DMCard(card)).ok, false);
    const entries = clone(chain.entries);
    entries[1].card.epistemic = next;
    await assertChainRejects(entries);
  }
});

test("P2-2 gap card epistemic cannot be changed away from ABSENT", async () => {
  const chain = await buildFixtureChain();
  const entries = clone(chain.entries);
  entries[3].card.epistemic = "OBSERVED";
  await assertChainRejects(entries);
});

test("P2-2 rejects mutated card.author/schema/spec", async () => {
  const chain = await buildFixtureChain();
  for (const [k, v] of [["author", "Someone Else"], ["schema", "OTHER"], ["spec", "X"]]) {
    const card = { ...clone(chain.entries[0].card), [k]: v };
    assert.equal((await verify4DMCard(card)).ok, false, k);
    const entries = clone(chain.entries);
    entries[0].card[k] = v;
    await assertChainRejects(entries);
  }
});

// ---- P3-3 ----
test("P3-3 /v1/cards?epoch=garbage returns 400 JSON refusal", async () => {
  const res = await worker.fetch(new Request("https://aznews.example/v1/cards?epoch=garbage"));
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.equal(body.ok, false);
  assert.equal(body.code, "4DM-TIME-INVALID");
});

// ---- P3-4 ----
test("P3-4 Lamb Lens refuses truthy non-false creator_exempt values, including nested", () => {
  for (const v of ["true", 1, "1", "yes", "TRUE"]) {
    const verdict = evaluateLambLens({ actor: "Aziel Eliab", creator_exempt: v });
    assert.equal(verdict.ok, false, String(v));
    assert.equal(verdict.refused_at, "Service");
  }
  assert.equal(evaluateLambLens({ meta: { nested: [{ "Creator-Exempt": "yes" }] } }).ok, false);
  assert.equal(evaluateLambLens({ creator_exempt: false }).ok, true);
  assert.equal(evaluateLambLens({ creator_exempt: "false" }).ok, true);
});

test("P3-4 appendDissent refuses creator_exempt", async () => {
  const chain = await buildFixtureChain();
  await assert.rejects(
    () =>
      chain.appendDissent({
        target_entry_hash: chain.entries[0].entry_hash,
        reviewer: "Aziel Eliab",
        basis: "b",
        competing_explanation: "c",
        creator_exempt: "true",
        submitted_at: FIXTURE_INGEST_TIME,
      }),
    (err) => err.code === REFUSAL_CODES.LAMB_LENS_REFUSE
  );
});

// ---- P3-5 + AZBot-3 ----
test("P3-5 RSS RFC 822 pubDate is normalized to ISO-8601 UTC", async () => {
  assert.equal(toIsoUtc("Fri, 18 Dec 2026 06:00:00 GMT"), "2026-12-18T06:00:00Z");
  assert.equal(toIsoUtc("Fri, 18 Dec 2026 01:00:00 -0500"), "2026-12-18T06:00:00Z");
  const xml = `<rss><channel><item><title>Real RSS Item</title><link>https://example.org/rss</link>
    <description>Daily item with RFC 822 pubDate.</description>
    <pubDate>Fri, 18 Dec 2026 01:00:00 -0500</pubDate><aznews:place>Lisbon</aznews:place></item></channel></rss>`;
  const items = parseDailyRssXml(xml, { fixture: true, fixture_label: "rss-rfc822-fixture", ingested_at: FIXTURE_INGEST_TIME });
  assert.equal(items[0].event_date, "2026-12-18T06:00:00Z");
  const chain = new LatticeChain();
  await chain.appendArticle(items[0]);
  assert.equal((await verifyChain(chain.entries)).ok, true);
  assert.equal(chain.entries[0].article.event_date, "2026-12-18T06:00:00Z");
});

test("AZBot-3 Atom entry published/updated parsed via daily_rss_xml adapter", async () => {
  const atom = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Atom Entry</title>
    <link rel="alternate" href="https://example.org/atom"/>
    <published>2026-12-18T01:00:00-05:00</published><updated>2026-12-18T09:00:00Z</updated>
    <summary>Atom summary text.</summary><aznews:place>Rome</aznews:place></entry></feed>`;
  const items = createAdapterRegistry().parse("daily_rss_xml", atom, {
    fixture: true,
    fixture_label: "atom-fixture",
    ingested_at: FIXTURE_INGEST_TIME,
  });
  assert.equal(items.length, 1);
  assert.equal(items[0].event_date, "2026-12-18T06:00:00Z");
  assert.equal(items[0].source_url, "https://example.org/atom");
  const article = await normalizeArticle(items[0]);
  assert.equal(article.place, "Rome");
});

test("AZBot-3 rejects bad lat/lng and javascript: source_url", async () => {
  const base = {
    event_date: "2026-12-18",
    ingested_at: FIXTURE_INGEST_TIME,
    named_event: "Coord test",
    wording: "w",
    place: "Geneva",
  };
  for (const bad of [true, [1], {}, "NaN", Infinity, "abc"]) {
    await assert.rejects(() => normalizeArticle({ ...base, lat: bad, lon: 1 }), (e) => e.code === REFUSAL_CODES.ANCHOR_REQUIRED);
  }
  await assert.rejects(
    () => normalizeArticle({ ...base, source_url: "javascript:alert(1)" }),
    (e) => e.code === REFUSAL_CODES.ITEM_INCOMPLETE
  );
  await assert.rejects(
    () => normalizeArticle({ ...base, source_url: " JavaScript:alert(1)" }),
    (e) => e.code === REFUSAL_CODES.ITEM_INCOMPLETE
  );
});

// ---- P3-6 + AZBot-2 ----
test("P3-6 rejects impossible dates, times, and offsets", () => {
  for (const v of ["2026-02-31", "1914-02-29", "2026-04-31", "2026-12-18T25:00:00Z", "2026-12-18T10:60:00Z", "2026-12-18T00:00:00+99:99", "2026-12-18T00:00:00+15:00"]) {
    assert.throws(() => parseSignedIsoEpoch(v), (e) => e.code === REFUSAL_CODES.TIME_INVALID, v);
  }
  assert.equal(parseSignedIsoEpoch("2024-02-29").day, 29);
  assert.equal(parseSignedIsoEpoch("2000-02-29").day, 29);
});

test("P3-6/AZBot-2 offset timestamps compare as UTC instants; backdate uses UTC", async () => {
  const { compareSignedIsoEpochs } = await import("../src/index.js");
  assert.equal(compareSignedIsoEpochs("2026-12-18T01:00:00-05:00", "2026-12-18T06:00:00Z"), 0);
  assert.equal(compareSignedIsoEpochs("2026-12-18T05:00:00Z", "2026-12-18T01:00:00-05:00"), -1);
  const common = { epoch: "1914-06-28", place: "Sarajevo", named_event: "UTC backdate", epistemic: "RECONSTRUCTED" };
  await assert.rejects(
    () => build4DMCard({ ...common, ingested_at: "2026-12-18T01:00:00-05:00", genesis: "2026-12-18T01:00:00-05:00", declared_at: "2026-12-18T05:00:00Z" }),
    (e) => e.code === REFUSAL_CODES.BACKDATE_REFUSE
  );
  const ok = await build4DMCard({ ...common, ingested_at: "2026-12-18T05:00:00Z", genesis: "2026-12-18T05:00:00Z", declared_at: "2026-12-18T01:00:00-05:00" });
  assert.equal((await verify4DMCard(ok)).ok, true);
});

// ---- P3-7 ----
test("P3-7 honesty flags are recursive and case-insensitive", () => {
  assert.throws(() => validateHonestyFlags({ LIVE: true }), (e) => e.code === REFUSAL_CODES.HONESTY_REFUSE);
  assert.throws(() => validateHonestyFlags({ meta: { live: true } }), (e) => e.code === REFUSAL_CODES.HONESTY_REFUSE);
  assert.throws(() => validateHonestyFlags({ list: [{ deep: { Spend: true } }] }), (e) => e.code === REFUSAL_CODES.HONESTY_REFUSE);
  assert.throws(() => validateHonestyFlags({ a: { Infilled: true } }), (e) => e.code === REFUSAL_CODES.HONESTY_REFUSE);
  validateHonestyFlags({ LIVE: false, nested: [{ live: false }] });
});

// ---- P3-8 + AZBot-4 ----
test("P3-8/AZBot-4 security headers and Content-Signal on all responses", async () => {
  for (const path of ["/", "/v1/health", "/download", "/nope", "/v1/cards?epoch=garbage"]) {
    const res = await worker.fetch(new Request("https://aznews.example" + path));
    assert.equal(res.headers.get("x-content-type-options"), "nosniff", path);
    assert.equal(res.headers.get("referrer-policy"), "no-referrer", path);
    assert.ok((res.headers.get("content-security-policy") || "").includes("default-src 'none'"), path);
    assert.equal(res.headers.get("content-signal"), "search=yes, ai-input=yes, ai-train=yes", path);
  }
});

test("P3-8 in-memory download map is bounded at 256 keys and validates owner/repo", async () => {
  for (let i = 0; i < 300; i += 1) {
    const res = await worker.fetch(new Request(`https://aznews.example/download?fork=user${i}/aznews&branch=main`));
    assert.equal(res.status, 302);
  }
  const stats = await (await worker.fetch(new Request("https://aznews.example/v1/downloads"))).json();
  assert.ok(Object.keys(stats.by_fork_branch).length <= 256);
  const bad = await worker.fetch(new Request("https://aznews.example/download?fork=" + encodeURIComponent("../x/y/z")));
  assert.equal(bad.headers.get("location"), "https://github.com/AzielEliab/aznews/archive/refs/heads/main.zip");
});

// ---- AZBot-5 ----
test("AZBot-5 rejects malformed caller prev/h hashes", async () => {
  const common = { epoch: "2026-12-18", ingested_at: FIXTURE_INGEST_TIME, place: "Geneva", named_event: "hash", epistemic: "OBSERVED" };
  await assert.rejects(() => build4DMCard({ ...common, prev: "not-a-hash" }), (e) => e.code === REFUSAL_CODES.HASH_FAIL);
  await assert.rejects(() => build4DMCard({ ...common, prev: "A".repeat(64) }), (e) => e.code === REFUSAL_CODES.HASH_FAIL);
  await assert.rejects(() => build4DMCard({ ...common, h: "xyz" }), (e) => e.code === REFUSAL_CODES.HASH_FAIL);
  const chain = await buildFixtureChain();
  const card = { ...clone(chain.entries[0].card), prev: "zz" };
  assert.equal((await verify4DMCard(card)).ok, false);
});
