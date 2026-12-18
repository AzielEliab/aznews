/**
 * AZNews canonical constants, 4DMap Phase 0/1 alignment, Lamb Lens, and honesty flags.
 * Author: Aziel Eliab only.
 */

export const VERSION = "0.1.0";
export const PRODUCT = "aznews";
export const PRODUCT_NAME = "AZNews";
export const AUTHOR = "Aziel Eliab";
export const LICENSE = "Apache-2.0";

export const SPEC = "AZNEWS-1.0";
export const FOURDMAP_SPEC = "4DM-WP-1.0";
export const SCHEMA = "4DM-CARD";
export const PIN_FRAME_KIND = "4DM-PIN-FRAME";

export const REPO_SLUG = "AzielEliab/aznews";
export const GITHUB_URL = "https://github.com/AzielEliab/aznews";
export const DOWNLOAD_URL = "https://github.com/AzielEliab/aznews/archive/refs/heads/main.zip";
export const FOURDMAP_REPO_URL = "https://github.com/AzielEliab/4dmap";

export const GENESIS_PREV = "0".repeat(64);
export const PI_EMPTY = "Π-EMPTY";

export const AXES = Object.freeze(["T", "DELTA", "GAMMA", "PI"]);
export const AXIS_GLYPH = Object.freeze({
  T: "T",
  DELTA: "Δ",
  GAMMA: "Γ",
  PI: "Π",
});

export const EPISTEMIC_LADDER = Object.freeze([
  "OBSERVED",
  "RECONSTRUCTED",
  "MODELED",
  "PROJECTED",
  "POSSIBILITY",
  "ABSENT",
]);

export const LAMB_LENS_ORDER = Object.freeze(["Peace", "Clarity", "Service"]);
export const LAMB_LENS = "Peace → Clarity → Service";
export const SOVEREIGN = false;

export const HONESTY_FLAGS = Object.freeze({
  installed: false,
  engine_installed: false,
  live: false,
  live_feeds_polling: false,
  worker_deployed: false,
  spend: false,
  new_door: false,
  score_is_source: false,
  published_rewritten: false,
  sovereign: false,
});

export const REFUSAL_CODES = Object.freeze({
  BACKDATE_REFUSE: "4DM-BACKDATE-REFUSE",
  EPISTEMIC_INVALID: "4DM-EPISTEMIC-INVALID",
  HONESTY_REFUSE: "4DM-HONESTY-REFUSE",
  TIME_INVALID: "4DM-TIME-INVALID",
  IDENTITY_LEAK: "IDENTITY_LEAK",
  INTENT_CLAIM_REFUSED: "INTENT_CLAIM_REFUSED",
  CLOCK_REQUIRED: "AZNEWS-CLOCK",
  EVENT_REQUIRED: "AZNEWS-EVENT",
  ANCHOR_REQUIRED: "AZNEWS-ANCHOR",
  ITEM_INCOMPLETE: "AZNEWS-ITEM-INCOMPLETE",
  FIXTURE_UNLABELED: "AZNEWS-FIXTURE-UNLABELED",
  SCORE_INVALID: "AZNEWS-SCORE",
  HASH_FAIL: "HASH_FAIL",
  LAMB_LENS_REFUSE: "LAMB-LENS-REFUSE",
  DISSENT_INVALID: "AZNEWS-DISSENT-INVALID",
});

export class AZNewsError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "AZNewsError";
    this.code = code;
    this.refused = true;
  }

  asDict() {
    return {
      ok: false,
      refused: true,
      code: this.code,
      message: this.message,
    };
  }
}
