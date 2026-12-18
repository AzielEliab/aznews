import test from "node:test";
import assert from "node:assert/strict";
import {
  evaluateLambLens,
  HONESTY_FLAGS,
  LAMB_LENS,
  LAMB_LENS_ORDER,
  REFUSAL_CODES,
  scanIdentity,
  SOVEREIGN,
} from "../src/index.js";

test("Lamb Lens enforces canonical Peace -> Clarity -> Service order and SOVEREIGN = false", () => {
  assert.equal(LAMB_LENS, "Peace → Clarity → Service");
  assert.deepEqual(LAMB_LENS_ORDER, ["Peace", "Clarity", "Service"]);
  assert.equal(SOVEREIGN, false);

  const pass = evaluateLambLens({
    actor: "Aziel Eliab",
    summary: "Transparent daily news pin",
    epistemic: "OBSERVED",
    ...HONESTY_FLAGS,
  });
  assert.equal(pass.ok, true);
  assert.equal(pass.sovereign, false);
  assert.equal(pass.creator_exempt, false);
  assert.equal(pass.creator_challenge_symmetry, true);
  assert.equal(pass.refused_at, null);

  // When both Peace and Clarity fail, Peace refuses FIRST
  const peaceFirst = evaluateLambLens({
    actor: "Aziel Eliab",
    summary: "incite violence",
    live: true,
    creator_exempt: true,
  });
  assert.equal(peaceFirst.ok, false);
  assert.equal(peaceFirst.refused_at, "Peace");

  // When Peace passes and both Clarity and Service fail, Clarity refuses BEFORE Service
  const claritySecond = evaluateLambLens({
    actor: "Aziel Eliab",
    summary: "Peaceful text",
    infilled: true,
    creator_exempt: true,
  });
  assert.equal(claritySecond.ok, false);
  assert.equal(claritySecond.refused_at, "Clarity");

  // Creator-challenge symmetry: Aziel Eliab gets zero exemption at Service
  const serviceThird = evaluateLambLens({
    actor: "Aziel Eliab",
    summary: "Peaceful clear text",
    epistemic: "OBSERVED",
    creator_exempt: true,
  });
  assert.equal(serviceThird.ok, false);
  assert.equal(serviceThird.refused_at, "Service");
});

test("privacy guard refuses forbidden identity keys and phrases", () => {
  assert.throws(
    () => scanIdentity({ legal_name: "Redacted" }),
    (err) => err.code === REFUSAL_CODES.IDENTITY_LEAK
  );
  assert.throws(
    () => scanIdentity({ note: "Recorded at home address 123 Main" }),
    (err) => err.code === REFUSAL_CODES.IDENTITY_LEAK
  );
  assert.throws(
    () => scanIdentity({ place: "Marion County" }),
    (err) => err.code === REFUSAL_CODES.IDENTITY_LEAK
  );
});
