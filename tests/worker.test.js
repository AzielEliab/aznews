import test from "node:test";
import assert from "node:assert/strict";
import worker, { EVERBLOOMING_SIGIL_SVG } from "../worker/src/index.js";
import { buildFixtureChain, DOWNLOAD_URL, LAMB_LENS, PI_EMPTY } from "../src/index.js";

test("GET / renders everblooming sigil, download link, distinct hashtag parts, and About Aziel", async () => {
  const res = await worker.fetch(new Request("https://aznews.example/"));
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.ok(html.includes('class="everblooming-sigil"'));
  assert.ok(EVERBLOOMING_SIGIL_SVG.includes("<svg"));
  assert.ok(html.includes(DOWNLOAD_URL));
  assert.ok(html.includes("#aznews-downloads"));
  assert.ok(html.includes("#aznews-4dmap"));
  assert.ok(html.includes("#aznews-epistemic"));
  assert.ok(html.includes("#aznews-lattice"));
  assert.ok(html.includes("#aznews-dissent"));
  assert.ok(html.includes("About Aziel"));
  assert.ok(html.includes("Aziel Eliab"));
});

test("GET /download tracks branch & fork downloads and prevents open redirects", async () => {
  const r1 = await worker.fetch(
    new Request("https://aznews.example/download?fork=AzielEliab/aznews&branch=main")
  );
  assert.equal(r1.status, 302);
  assert.equal(
    r1.headers.get("location"),
    "https://github.com/AzielEliab/aznews/archive/refs/heads/main.zip"
  );

  // Fork + custom branch
  const r2 = await worker.fetch(
    new Request("https://aznews.example/download?fork=community/aznews-fork&branch=v1-test")
  );
  assert.equal(r2.status, 302);
  assert.equal(
    r2.headers.get("location"),
    "https://github.com/community/aznews-fork/archive/refs/heads/v1-test.zip"
  );

  // Malicious fork falls back safely to AzielEliab/aznews
  const r3 = await worker.fetch(
    new Request("https://aznews.example/download?fork=https://evil.test/x&branch=..%2Fbad")
  );
  assert.equal(r3.status, 302);
  assert.equal(
    r3.headers.get("location"),
    "https://github.com/AzielEliab/aznews/archive/refs/heads/main.zip"
  );

  const statsRes = await worker.fetch(new Request("https://aznews.example/v1/downloads"));
  assert.equal(statsRes.status, 200);
  assert.equal(statsRes.headers.get("cache-control"), "no-store");
  const stats = await statsRes.json();
  assert.ok(stats.total_downloads >= 3);
  assert.equal(stats.by_fork_branch["community/aznews-fork@v1-test"], 1);
  assert.equal(stats.worker_deployed, false);
});

test("GET /v1/health and /v1/cards return accurate honesty flags and Π-EMPTY gap on unmatched epoch", async () => {
  const healthRes = await worker.fetch(new Request("https://aznews.example/v1/health"));
  assert.equal(healthRes.status, 200);
  const health = await healthRes.json();
  assert.equal(health.ok, true);
  assert.equal(health.lamb_lens, LAMB_LENS);
  assert.equal(health.live, false);
  assert.equal(health.live_feeds_polling, false);
  assert.equal(health.worker_deployed, false);
  assert.equal(health.spend, false);
  assert.equal(health.new_door, false);

  const bceRes = await worker.fetch(new Request("https://aznews.example/v1/cards?era=BCE"));
  const bceData = await bceRes.json();
  assert.equal(bceData.ok, true);
  assert.ok(bceData.cards.length >= 2);

  // Unmatched epoch returns explicit ABSENT / Π-EMPTY gap card with infilled: false
  const gapRes = await worker.fetch(new Request("https://aznews.example/v1/cards?epoch=-7500"));
  const gapData = await gapRes.json();
  assert.equal(gapData.ok, true);
  assert.equal(gapData.matched, 0);
  assert.equal(gapData.infilled, false);
  assert.equal(gapData.cards[0].epistemic, "ABSENT");
  assert.equal(gapData.cards[0].pi, PI_EMPTY);
  assert.equal(gapData.cards[0].infilled, false);
});

test("GET/POST /v1/chain/verify and /v1/lamb-check validate and reject tampered/refused payloads", async () => {
  const vGet = await worker.fetch(new Request("https://aznews.example/v1/chain/verify"));
  assert.equal(vGet.status, 200);
  const vGetJson = await vGet.json();
  assert.equal(vGetJson.ok, true);

  const chain = await buildFixtureChain();
  const badEntries = structuredClone(chain.entries);
  badEntries[0].entry_hash = "0".repeat(64);
  const vPost = await worker.fetch(
    new Request("https://aznews.example/v1/chain/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ entries: badEntries }),
    })
  );
  assert.equal(vPost.status, 422);
  const vPostJson = await vPost.json();
  assert.equal(vPostJson.ok, false);

  const lGet = await worker.fetch(new Request("https://aznews.example/v1/lamb-check"));
  assert.equal(lGet.status, 200);
  const lGetJson = await lGet.json();
  assert.equal(lGetJson.ok, true);
  assert.equal(lGetJson.lamb_lens, LAMB_LENS);

  const lPost = await worker.fetch(
    new Request("https://aznews.example/v1/lamb-check", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ actor: "Aziel Eliab", live: true }),
    })
  );
  assert.equal(lPost.status, 422);
  const lPostJson = await lPost.json();
  assert.equal(lPostJson.ok, false);
  assert.equal(lPostJson.refused_at, "Clarity");
});
