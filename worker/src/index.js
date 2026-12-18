/**
 * AZNews Cloudflare Worker surface.
 * Author: Aziel Eliab only.
 */

import {
  AUTHOR,
  buildFixtureChain,
  buildGapCard,
  DOWNLOAD_URL,
  EPISTEMIC_LADDER,
  evaluateLambLens,
  FIXTURE_INGEST_TIME,
  FOURDMAP_REPO_URL,
  GITHUB_URL,
  HONESTY_FLAGS,
  LAMB_LENS,
  PI_EMPTY,
  PRODUCT,
  PRODUCT_NAME,
  REPO_SLUG,
  SCHEMA,
  SOVEREIGN,
  SPEC,
  verifyChain,
  VERSION,
} from "../../src/index.js";

const FORK_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}\/[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const BRANCH_RE = /^[A-Za-z0-9_./-]{1,80}$/;

export const EVERBLOOMING_SIGIL_SVG = `<svg class="everblooming-sigil" viewBox="0 0 64 64" width="44" height="44" role="img" aria-label="Everblooming sigil" xmlns="http://www.w3.org/2000/svg">
  <circle cx="32" cy="32" r="30" fill="none" stroke="currentColor" stroke-width="1.75" opacity="0.85"/>
  <path d="M32 6 L37 25 L56 32 L37 39 L32 58 L27 39 L8 32 L27 25 Z" fill="none" stroke="currentColor" stroke-width="1.75"/>
  <path d="M14 14 L30 27 L50 14 L37 30 L50 50 L34 37 L14 50 L27 34 Z" fill="none" stroke="currentColor" stroke-width="1.25" opacity="0.75"/>
  <circle cx="32" cy="32" r="5" fill="currentColor"/>
</svg>`;

const fallbackCounts = new Map();
export const DOWNLOAD_MAP_MAX_KEYS = 256;
export const CONTENT_SIGNAL = "search=yes, ai-input=yes, ai-train=yes";

/** Standard security + discovery headers applied to every Worker response. */
export const SECURITY_HEADERS = Object.freeze({
  "content-security-policy":
    "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "content-signal": CONTENT_SIGNAL,
});

function withSecurityHeaders(response) {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) headers.set(k, v);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...extraHeaders,
    },
  });
}

function sanitizeFork(raw) {
  const value = String(raw || REPO_SLUG).trim();
  return FORK_RE.test(value) && !value.includes("..") ? value : REPO_SLUG;
}

function sanitizeBranch(raw) {
  const value = String(raw || "main").trim();
  if (!BRANCH_RE.test(value) || value.includes("..")) return "main";
  return value;
}

async function recordDownload(env, fork, branch) {
  const key = `dl:${fork}@${branch}`;
  if (env && env.DOWNLOADS && typeof env.DOWNLOADS.get === "function") {
    const prev = Number.parseInt((await env.DOWNLOADS.get(key)) || "0", 10) || 0;
    const next = prev + 1;
    await env.DOWNLOADS.put(key, String(next));
    return { key, count: next, storage: "cloudflare-kv" };
  }
  const next = (fallbackCounts.get(key) || 0) + 1;
  if (!fallbackCounts.has(key) && fallbackCounts.size >= DOWNLOAD_MAP_MAX_KEYS) {
    // Bound the in-memory map: evict the oldest inserted key.
    const oldest = fallbackCounts.keys().next().value;
    fallbackCounts.delete(oldest);
  }
  fallbackCounts.set(key, next);
  return { key, count: next, storage: "memory-isolate-fallback" };
}

async function listDownloads(env) {
  const byForkBranch = {};
  let total = 0;
  let storage = "memory-isolate-fallback";

  if (env && env.DOWNLOADS && typeof env.DOWNLOADS.list === "function") {
    storage = "cloudflare-kv";
    const listed = await env.DOWNLOADS.list({ prefix: "dl:" });
    for (const k of listed.keys || []) {
      const val = Number.parseInt((await env.DOWNLOADS.get(k.name)) || "0", 10) || 0;
      const label = k.name.slice(3);
      byForkBranch[label] = val;
      total += val;
    }
  } else {
    for (const [k, val] of fallbackCounts.entries()) {
      const label = k.slice(3);
      byForkBranch[label] = val;
      total += val;
    }
  }

  return {
    product: PRODUCT,
    total_downloads: total,
    by_fork_branch: byForkBranch,
    storage,
    download_url: DOWNLOAD_URL,
    ...HONESTY_FLAGS,
  };
}

function renderHomeHtml() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${PRODUCT_NAME} — 4DMap Temporal News Lattice</title>
  <style>
    :root { color-scheme: dark; --bg: #0b0d12; --panel: #121621; --ink: #eef2ff; --muted: #9aa4bf; --accent: #c7a96b; --border: #252c3f; }
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--ink); line-height: 1.55; }
    main { max-width: 860px; margin: 0 auto; padding: 2rem 1.25rem 4rem; }
    header { display: flex; align-items: center; gap: 1rem; border-bottom: 1px solid var(--border); padding-bottom: 1.25rem; }
    .everblooming-sigil { color: var(--accent); flex-shrink: 0; }
    h1 { margin: 0; font-size: 1.75rem; }
    .sub { color: var(--muted); margin: 0.25rem 0 0; }
    section { background: var(--panel); border: 1px solid var(--border); border-radius: 10px; padding: 1.25rem; margin-top: 1.25rem; }
    .tag { display: inline-block; font-family: ui-monospace, monospace; font-size: 0.8rem; color: var(--accent); margin-bottom: 0.35rem; }
    .btn { display: inline-block; background: var(--accent); color: #0b0d12; font-weight: 700; text-decoration: none; padding: 0.6rem 1rem; border-radius: 6px; margin-right: 0.75rem; }
    .btn-outline { display: inline-block; border: 1px solid var(--accent); color: var(--accent); text-decoration: none; padding: 0.55rem 0.95rem; border-radius: 6px; }
    code { font-family: ui-monospace, monospace; background: #1a2030; padding: 0.1rem 0.35rem; border-radius: 4px; }
    ul { padding-left: 1.25rem; }
  </style>
</head>
<body>
  <main>
    <header>
      ${EVERBLOOMING_SIGIL_SVG}
      <div>
        <h1>${PRODUCT_NAME}</h1>
        <p class="sub">Daily &amp; historical news aggregation temporally pinning named events, locations, and entities for 4DMap (<code>${SCHEMA}</code>), hash-chained through the lattice.</p>
      </div>
    </header>

    <section id="aznews-downloads">
      <div class="tag">#aznews-downloads</div>
      <h2>Download &amp; Fork Tracking</h2>
      <p>Forks are always allowed under Apache-2.0. Tracked downloads redirect to the GitHub archive zip for the requested branch and fork.</p>
      <p>
        <a class="btn" href="/download?fork=${REPO_SLUG}&amp;branch=main">Download AZNews (main.zip)</a>
        <a class="btn-outline" href="${DOWNLOAD_URL}">Direct GitHub Archive</a>
      </p>
      <p class="sub">Endpoints: <code>/download</code> · <code>/v1/downloads</code> · <code>/v1/health</code> · <code>/v1/cards</code> · <code>/v1/chain/verify</code> · <code>/v1/lamb-check</code></p>
    </section>

    <section id="aznews-4dmap">
      <div class="tag">#aznews-4dmap</div>
      <h2>4DMap Phase 0/1 Alignment</h2>
      <ul>
        <li>Four axes: <code>T</code> (signed ISO BCE/CE event date), <code>Δ</code> (spatial &amp; interval), <code>Γ</code> (named events, locations, entities stamped at ingest time), <code>Π</code> (epistemic ladder or <code>${PI_EMPTY}</code>).</li>
        <li><code>4DM-BACKDATE-REFUSE</code>: historic epochs stay on <code>T</code>; <code>Γ</code> is stamped at ingest time.</li>
        <li><code>infilled: false</code> on every <code>${PI_EMPTY}</code> gap; <code>new_door: false</code>; compatible with <a href="${FOURDMAP_REPO_URL}">AzielEliab/4dmap</a>.</li>
      </ul>
    </section>

    <section id="aznews-epistemic">
      <div class="tag">#aznews-epistemic</div>
      <h2>6-Level Epistemic Ladder &amp; Honesty Flags</h2>
      <p>Ladder: <code>${EPISTEMIC_LADDER.join(" → ")}</code></p>
      <p>Lamb Lens: <strong>${LAMB_LENS}</strong> · <code>sovereign: ${SOVEREIGN}</code> · <code>live_feeds_polling: ${HONESTY_FLAGS.live_feeds_polling}</code> · <code>worker_deployed: ${HONESTY_FLAGS.worker_deployed}</code> · <code>spend: ${HONESTY_FLAGS.spend}</code></p>
    </section>

    <section id="aznews-lattice">
      <div class="tag">#aznews-lattice</div>
      <h2>Lattice Hash-Chaining &amp; Open Dissent</h2>
      <p>Every ingested article, extracted event pin, <code>${PI_EMPTY}</code> gap, and dissenting review annotation is SHA-256 hash-chained (<code>prev_hash</code>, <code>content_hash</code>, <code>source_hash</code>, <code>card_hash</code>, <code>chain_index</code>). Published records are never rewritten (<code>published_rewritten: false</code>), and scores are never sources (<code>score_is_source: false</code>).</p>
    </section>

    <section id="aznews-dissent">
      <div class="tag">#aznews-dissent</div>
      <h2>Creator-Challenge Symmetry</h2>
      <p>Every conclusion stays examinable and open to dissenting reviewers. The Lamb Lens gate applies identically to <strong>${AUTHOR}</strong> and every other operator with zero exemption.</p>
    </section>

    <section id="about-aziel">
      <div class="tag">#about-aziel</div>
      <h2>About Aziel</h2>
      <p><strong>${AUTHOR}</strong> is an independent researcher, software developer, designer, and digital rights activist building transparent, verifiable, hash-chained public tools under open licenses. Explore the repository at <a href="${GITHUB_URL}">${GITHUB_URL}</a>.</p>
    </section>
  </main>
</body>
</html>`;
}

async function handleRequest(request, env = {}) {
    const url = new URL(request.url);
    const { pathname, searchParams } = url;

    if (pathname === "/" && (request.method === "GET" || request.method === "HEAD")) {
      return new Response(request.method === "HEAD" ? null : renderHomeHtml(), {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "public, max-age=60",
        },
      });
    }

    if (pathname === "/download" && request.method === "GET") {
      const fork = sanitizeFork(searchParams.get("fork"));
      const branch = sanitizeBranch(searchParams.get("branch"));
      const rec = await recordDownload(env, fork, branch);
      const target = `https://github.com/${fork}/archive/refs/heads/${branch}.zip`;
      return new Response(null, {
        status: 302,
        headers: {
          location: target,
          "cache-control": "no-store",
          "x-aznews-download-count": String(rec.count),
          "x-aznews-download-storage": rec.storage,
        },
      });
    }

    if (pathname === "/v1/downloads" && request.method === "GET") {
      return jsonResponse(await listDownloads(env));
    }

    if (pathname === "/v1/health" && request.method === "GET") {
      return jsonResponse({
        ok: true,
        product: PRODUCT,
        name: PRODUCT_NAME,
        version: VERSION,
        spec: SPEC,
        schema: SCHEMA,
        author: AUTHOR,
        lamb_lens: LAMB_LENS,
        epistemic_ladder: EPISTEMIC_LADDER,
        download_url: DOWNLOAD_URL,
        ...HONESTY_FLAGS,
      });
    }

    if (pathname === "/v1/cards" && request.method === "GET") {
      const chain = await buildFixtureChain();
      let cards = chain.getCards();
      const era = searchParams.get("era");
      const epistemic = searchParams.get("epistemic");
      const epoch = searchParams.get("epoch");

      if (era) {
        cards = cards.filter((c) => c.t?.era === era.toUpperCase());
      }
      if (epistemic) {
        cards = cards.filter((c) => c.epistemic === epistemic.toUpperCase());
      }
      if (epoch) {
        const matched = cards.filter((c) => c.t?.epoch === epoch || c.t?.iso_year === epoch);
        if (matched.length === 0) {
          const gapCard = await buildGapCard({
            query_epoch: epoch,
            layer: "aznews.worker.cards",
            ingested_at: FIXTURE_INGEST_TIME,
          });
          return jsonResponse({
            ok: true,
            schema: SCHEMA,
            query_epoch: epoch,
            matched: 0,
            infilled: false,
            cards: [gapCard],
            ...HONESTY_FLAGS,
          });
        }
        cards = matched;
      }

      return jsonResponse({
        ok: true,
        schema: SCHEMA,
        count: cards.length,
        infilled: false,
        cards,
        dissents: chain.getDissents(),
        ...HONESTY_FLAGS,
      });
    }

    if (pathname === "/v1/chain/verify") {
      if (request.method === "GET") {
        const chain = await buildFixtureChain();
        const report = await verifyChain(chain.entries);
        return jsonResponse({ ...report, source: "fixture-chain", ...HONESTY_FLAGS });
      }
      if (request.method === "POST") {
        try {
          const body = await request.json();
          const entries = Array.isArray(body) ? body : body?.entries;
          const report = await verifyChain(entries);
          return jsonResponse({ ...report, ...HONESTY_FLAGS }, report.ok ? 200 : 422);
        } catch {
          return jsonResponse({ ok: false, error: "Invalid JSON body" }, 400);
        }
      }
    }

    if (pathname === "/v1/lamb-check") {
      if (request.method === "GET") {
        const verdict = evaluateLambLens({
          actor: searchParams.get("actor") || AUTHOR,
          summary: searchParams.get("summary") || "Worker GET /v1/lamb-check",
          epistemic: searchParams.get("epistemic") || "OBSERVED",
          ...HONESTY_FLAGS,
        });
        return jsonResponse(verdict, verdict.ok ? 200 : 422);
      }
      if (request.method === "POST") {
        try {
          const body = await request.json();
          const verdict = evaluateLambLens(body && typeof body === "object" ? body : {});
          return jsonResponse(verdict, verdict.ok ? 200 : 422);
        } catch {
          return jsonResponse({ ok: false, error: "Invalid JSON body" }, 400);
        }
      }
    }

    return jsonResponse({ ok: false, error: "Not found", path: pathname }, 404);
}

export default {
  async fetch(request, env = {}) {
    try {
      return withSecurityHeaders(await handleRequest(request, env));
    } catch (err) {
      const code = err && typeof err === "object" && "code" in err ? String(err.code) : "INTERNAL";
      const status = code === "4DM-TIME-INVALID" ? 400 : 500;
      return withSecurityHeaders(
        jsonResponse(
          { ok: false, refused: status === 400, code, error: err instanceof Error ? err.message : String(err) },
          status
        )
      );
    }
  },
};
