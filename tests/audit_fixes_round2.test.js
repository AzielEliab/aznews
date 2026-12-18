import test from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/src/index.js";
import {
  build4DMCard,
  buildFixtureChain,
  FIXTURE_INGEST_TIME,
  LatticeChain,
  REFUSAL_CODES,
  sha256Canonical,
  verifyChain,
} from "../src/index.js";

const clone = (v) => structuredClone(v);
async function postVerify(entries) {
  return worker.fetch(new Request("https://aznews.example/v1/chain/verify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ entries }),
  }));
}
async function assertRejects(entries) {
  assert.equal((await verifyChain(entries)).ok, false);
  const res = await postVerify(entries);
  assert.equal(res.status, 422);
}

test("P2 article_hash is the full canonical digest of entry.article and is bound into entry_hash", async () => {
  const chain = await buildFixtureChain();
  for (const e of chain.entries.filter((x) => x.kind === "event_pin")) {
    assert.equal(e.article_hash, await sha256Canonical(e.article));
  }
  assert.equal((await verifyChain(chain.entries)).ok, true);
  assert.equal((await postVerify(chain.entries)).status, 200);
});

const mutations = {
  entities: (a) => { a.entities = ["INJECTED"]; },
  locations: (a) => { a.locations = ["INJECTED PLACE"]; },
  lat: (a) => { a.lat = 0; },
  lon: (a) => { a.lon = 0; },
  epistemic_note: (a) => { a.epistemic_note = "rewritten note"; },
  id: (a) => { a.id = "azn-injected"; },
  ingested_at: (a) => { a.ingested_at = "2020-01-01T00:00:00Z"; },
  declared_at: (a) => { a.declared_at = "2020-01-01T00:00:00Z"; },
  iso_year: (a) => { a.iso_year = "1915"; },
  era: (a) => { a.era = "BCE"; },
  extra_field: (a) => { a.injected = true; },
};
for (const [name, mutate] of Object.entries(mutations)) {
  test("P2 verifyChain + POST /v1/chain/verify reject article mutation: " + name, async () => {
    const chain = await buildFixtureChain();
    const entries = clone(chain.entries);
    mutate(entries[1].article);
    await assertRejects(entries);
  });
}

test("P2 article_hash tampering is rejected", async () => {
  const chain = await buildFixtureChain();
  const entries = clone(chain.entries);
  entries[1].article_hash = "f".repeat(64);
  await assertRejects(entries);
});

test("P2 article/card cross-checks catch mismatches even if article_hash and entry_hash are recomputed", async () => {
  const { computeEntryHash } = await import("../src/index.js");
  const chain = await buildFixtureChain();
  for (const mutate of [mutations.entities, mutations.locations, mutations.lat, mutations.epistemic_note]) {
    const entries = clone(chain.entries);
    mutate(entries[1].article);
    entries[1].article_hash = await sha256Canonical(entries[1].article);
    entries[1].entry_hash = await computeEntryHash(entries[1]);
    // later entries link to the old hash, so also check the mismatch is reported on index 1
    const report = await verifyChain(entries);
    assert.equal(report.ok, false);
    assert.ok(report.errors.some((e) => e.chain_index === 1 && /does not match card\./.test(e.message)), JSON.stringify(report.errors));
  }
});

test("P3 caller source_hash/content_hash must be 64 lowercase hex when provided", async () => {
  const common = { epoch: "2026-12-18", ingested_at: FIXTURE_INGEST_TIME, place: "Geneva", named_event: "hash", epistemic: "OBSERVED" };
  for (const bad of ["zz", "123", "A".repeat(64)]) {
    await assert.rejects(() => build4DMCard({ ...common, source_hash: bad }), (e) => e.code === REFUSAL_CODES.HASH_FAIL);
    await assert.rejects(() => build4DMCard({ ...common, content_hash: bad }), (e) => e.code === REFUSAL_CODES.HASH_FAIL);
  }
  const ok = await build4DMCard({ ...common, source_hash: "a".repeat(64), content_hash: "b".repeat(64) });
  assert.equal(ok.pi.source_hash, "a".repeat(64));
});

test("P3 FORK_RE rejects dot-segment forks", async () => {
  for (const fork of ["../x", "./x", "x/..", "x/.", ".hidden/repo"]) {
    const res = await worker.fetch(new Request("https://aznews.example/download?fork=" + encodeURIComponent(fork)));
    assert.equal(res.headers.get("location"), "https://github.com/AzielEliab/aznews/archive/refs/heads/main.zip", fork);
  }
  const good = await worker.fetch(new Request("https://aznews.example/download?fork=some.user/az.news"));
  assert.equal(good.headers.get("location"), "https://github.com/some.user/az.news/archive/refs/heads/main.zip");
});

test("P3 appendDissent refuses caller-supplied honesty violations before building the record", async () => {
  const chain = new LatticeChain();
  const e = await chain.appendArticle({
    event_date: "2026-12-18", ingested_at: FIXTURE_INGEST_TIME, named_event: "n", wording: "w", place: "Geneva", epistemic: "OBSERVED",
  });
  for (const bad of [{ live: true }, { spend: true }, { nested: { LIVE: true } }]) {
    await assert.rejects(
      () => chain.appendDissent({ target_entry_hash: e.entry_hash, reviewer: "r", basis: "b", competing_explanation: "c", submitted_at: FIXTURE_INGEST_TIME, ...bad }),
      (err) => err.code === REFUSAL_CODES.HONESTY_REFUSE
    );
  }
  assert.equal(chain.length, 1);
});
