#!/usr/bin/env node
/**
 * AZNews zero-dependency CLI for local inspection, chain verification, and Lamb Lens checks.
 * Author: Aziel Eliab only.
 */

import {
  buildFixtureChain,
  evaluateLambLens,
  HONESTY_FLAGS,
  LAMB_LENS,
  PRODUCT_NAME,
  verifyChain,
  VERSION,
} from "./index.js";

const cmd = process.argv[2] || "demo";

async function main() {
  if (cmd === "demo") {
    const chain = await buildFixtureChain();
    const report = await verifyChain(chain.entries);
    console.log(
      JSON.stringify(
        {
          product: PRODUCT_NAME,
          version: VERSION,
          lamb_lens: LAMB_LENS,
          honesty: HONESTY_FLAGS,
          verification: report,
          cards: chain.getCards(),
          dissents: chain.getDissents(),
        },
        null,
        2
      )
    );
    return;
  }

  if (cmd === "verify") {
    const chain = await buildFixtureChain();
    const report = await verifyChain(chain.entries);
    console.log(JSON.stringify(report, null, 2));
    process.exit(report.ok ? 0 : 1);
  }

  if (cmd === "lamb-check") {
    const actor = process.argv[3] || "Aziel Eliab";
    const verdict = evaluateLambLens({
      actor,
      summary: "CLI Lamb Lens check",
      epistemic: "OBSERVED",
      ...HONESTY_FLAGS,
    });
    console.log(JSON.stringify(verdict, null, 2));
    process.exit(verdict.ok ? 0 : 1);
  }

  console.error(`Unknown command: ${cmd}. Use: demo | verify | lamb-check`);
  process.exit(2);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
