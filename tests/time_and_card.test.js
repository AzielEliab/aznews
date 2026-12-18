import test from "node:test";
import assert from "node:assert/strict";
import {
  build4DMCard,
  buildGapCard,
  compareSignedIsoEpochs,
  EPISTEMIC_LADDER,
  formatSignedIsoYear,
  GENESIS_PREV,
  HONESTY_FLAGS,
  parseSignedIsoEpoch,
  PI_EMPTY,
  REFUSAL_CODES,
  verify4DMCard,
} from "../src/index.js";

test("signed ISO BCE/CE year parsing and chronological ordering", () => {
  const bce = parseSignedIsoEpoch("-0490-09-12");
  assert.equal(bce.year, -490);
  assert.equal(bce.era, "BCE");
  assert.equal(bce.iso_year, "-490");
  assert.equal(bce.granularity, "day");

  const ancient = parseSignedIsoEpoch("-9999");
  assert.equal(ancient.year, -9999);
  assert.equal(ancient.era, "BCE");
  assert.equal(formatSignedIsoYear(-9999), "-9999");

  const ce = parseSignedIsoEpoch("2026-12-18T06:00:00Z");
  assert.equal(ce.year, 2026);
  assert.equal(ce.era, "CE");
  assert.equal(ce.granularity, "timestamp");

  assert.equal(compareSignedIsoEpochs("-9999", "-0490-09-12"), -1);
  assert.equal(compareSignedIsoEpochs("-0490-09-12", "1914-06-28"), -1);
  assert.equal(compareSignedIsoEpochs("2026-12-18", "1914-06-28"), 1);

  assert.throws(
    () => parseSignedIsoEpoch("not-a-date"),
    (err) => err.code === REFUSAL_CODES.TIME_INVALID
  );
  assert.throws(
    () => parseSignedIsoEpoch("2026-13-01"),
    (err) => err.code === REFUSAL_CODES.TIME_INVALID
  );
});

test("4DM-CARD supports all 6 epistemic ladder levels and refuses invalid ones", async () => {
  assert.deepEqual(EPISTEMIC_LADDER, [
    "OBSERVED",
    "RECONSTRUCTED",
    "MODELED",
    "PROJECTED",
    "POSSIBILITY",
    "ABSENT",
  ]);

  for (const level of EPISTEMIC_LADDER) {
    const card = await build4DMCard({
      epoch: level === "ABSENT" ? "-3200" : "2026-12-18",
      ingested_at: "2026-12-18T00:00:00Z",
      place: level === "ABSENT" ? "" : "Geneva",
      named_event: `Epistemic test ${level}`,
      epistemic: level,
    });
    assert.equal(card.epistemic, level);
    assert.equal(card.infilled, false);
    assert.equal(card.new_door, false);
    assert.equal(card.spend, false);
    assert.equal(card.prev, GENESIS_PREV);
    if (level === "ABSENT") {
      assert.equal(card.pi, PI_EMPTY);
    }
    const check = await verify4DMCard(card);
    assert.equal(check.ok, true);
  }

  await assert.rejects(
    () =>
      build4DMCard({
        epoch: "2026-12-18",
        ingested_at: "2026-12-18T00:00:00Z",
        place: "Geneva",
        named_event: "Invalid epistemic test",
        epistemic: "SPECULATED",
      }),
    (err) => err.code === REFUSAL_CODES.EPISTEMIC_INVALID
  );
});

test("4DM-BACKDATE-REFUSE blocks backdate_class and Γ declared_at earlier than genesis", async () => {
  await assert.rejects(
    () =>
      build4DMCard({
        epoch: "1914-06-28",
        ingested_at: "2026-12-18T00:00:00Z",
        place: "Sarajevo",
        named_event: "Backdate flag test",
        epistemic: "RECONSTRUCTED",
        backdate_class: true,
      }),
    (err) => err.code === REFUSAL_CODES.BACKDATE_REFUSE
  );

  await assert.rejects(
    () =>
      build4DMCard({
        epoch: "1914-06-28",
        ingested_at: "2026-12-18T00:00:00Z",
        genesis: "2026-12-18T00:00:00Z",
        declared_at: "1914-06-28",
        place: "Sarajevo",
        named_event: "Backdated gamma declared_at test",
        epistemic: "RECONSTRUCTED",
      }),
    (err) => err.code === REFUSAL_CODES.BACKDATE_REFUSE
  );
});

test("Π-EMPTY gap card preserves infilled: false and honesty flags", async () => {
  const gap = await buildGapCard({
    query_epoch: "-5000",
    layer: "aznews.ancient",
    ingested_at: "2026-12-18T00:00:00Z",
  });
  assert.equal(gap.epistemic, "ABSENT");
  assert.equal(gap.pi, PI_EMPTY);
  assert.equal(gap.infilled, false);
  assert.equal(gap.new_door, false);
  for (const [k, v] of Object.entries(HONESTY_FLAGS)) {
    assert.equal(gap[k], v);
  }
  const verified = await verify4DMCard(gap);
  assert.equal(verified.ok, true);

  // Tampering with card note breaks digest verification
  const tampered = { ...gap, note: "secretly infilled" };
  const bad = await verify4DMCard(tampered);
  assert.equal(bad.ok, false);
});

test("4DM-HONESTY-REFUSE blocks false LIVE or infilled: true claims", async () => {
  await assert.rejects(
    () =>
      build4DMCard({
        epoch: "2026-12-18",
        ingested_at: "2026-12-18T00:00:00Z",
        place: "Geneva",
        named_event: "False live claim",
        epistemic: "OBSERVED",
        extra: { live: true },
      }),
    (err) => err.code === REFUSAL_CODES.HONESTY_REFUSE
  );

  await assert.rejects(
    () =>
      build4DMCard({
        epoch: "2026-12-18",
        ingested_at: "2026-12-18T00:00:00Z",
        place: "Geneva",
        named_event: "False infill claim",
        epistemic: "OBSERVED",
        extra: { infilled: true },
      }),
    (err) => err.code === REFUSAL_CODES.HONESTY_REFUSE
  );
});
