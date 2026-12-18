/**
 * Deterministic daily & historical news article normalizer and pluggable adapter registry.
 * - Offline / deterministic by default (live_feeds_polling: false, spend: false).
 * - Extracts and pins named events, locations, and entities into 4DM-CARD records.
 * - Preserves source attribution, URLs, and SHA-256 content/source digests.
 * Author: Aziel Eliab only.
 */

import { AZNewsError, HONESTY_FLAGS, REFUSAL_CODES } from "./constants.js";
import { build4DMCard } from "./card.js";
import { sha256Canonical } from "./crypto.js";
import {
  checkBackdateRefusal,
  scanIdentity,
  scanIntent,
  validateEpistemic,
  validateHonestyFlags,
} from "./guards.js";
import { assertLambLens } from "./lamb.js";
import { parseSignedIsoEpoch, toIsoUtc } from "./time.js";

/**
 * Decode minimal XML entities for deterministic RSS/Atom parsing without external deps.
 * @param {string} s
 */
function decodeXml(s) {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

/**
 * Extract the text of the first matching XML tag.
 * @param {string} xml
 * @param {string} tag
 */
function xmlTag(xml, tag) {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, (ch) => "\\" + ch);
  const re = new RegExp("<" + escaped + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + escaped + ">", "i");
  const m = re.exec(xml);
  return m ? decodeXml(m[1]) : "";
}

/** Parse a coordinate; rejects booleans, arrays, objects, and non-finite numbers. */
function parseCoordinate(value, name) {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value === "boolean" || typeof value === "object") {
    throw new AZNewsError(REFUSAL_CODES.ANCHOR_REQUIRED, `${name} must be a finite number.`);
  }
  if (typeof value === "string" && !/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(value.trim())) {
    throw new AZNewsError(REFUSAL_CODES.ANCHOR_REQUIRED, `${name} must be a finite number.`);
  }
  const n = Number(value);
  if (!Number.isFinite(n)) {
    throw new AZNewsError(REFUSAL_CODES.ANCHOR_REQUIRED, `${name} must be a finite number.`);
  }
  return n;
}

/** Refuse script-bearing or non-http(s) source URLs. */
export function assertSafeSourceUrl(url) {
  const text = String(url || "").trim();
  if (!text) return;
  const compact = text.replace(/\s+/g, "").replace(/[\u0000-\u001f]/g, "").toLowerCase();
  if (/^(?:javascript|data|vbscript|file):/.test(compact)) {
    throw new AZNewsError(REFUSAL_CODES.ITEM_INCOMPLETE, "source_url must be an http(s) URL; script or data URLs are refused.");
  }
  if (/^[a-z][a-z0-9+.-]*:/.test(compact) && !/^https?:\/\//.test(compact)) {
    throw new AZNewsError(REFUSAL_CODES.ITEM_INCOMPLETE, "source_url must be an http(s) URL.");
  }
}

/**
 * Canonical content/source digest payloads, shared by ingest and lattice verification.
 */
export function articleContentPayload(article) {
  return {
    event_date: article.event_date,
    headline: article.headline,
    named_event: article.named_event,
    place: article.place ?? "",
    wording: article.wording,
  };
}

export function articleSourcePayload(article) {
  return {
    fixture: Boolean(article.fixture),
    fixture_label: article.fixture_label ?? "",
    mode: article.mode,
    published_at: article.published_at,
    publisher: article.publisher,
    source_url: article.source_url ?? "",
  };
}

export async function computeArticleContentHash(article) {
  return sha256Canonical(articleContentPayload(article));
}

export async function computeArticleSourceHash(article) {
  return sha256Canonical(articleSourcePayload(article));
}

/**
 * Normalize a raw news article payload into a deterministic, hashed article record.
 * @param {Record<string, unknown>} raw
 */
export async function normalizeArticle(raw) {
  if (!raw || typeof raw !== "object") {
    throw new AZNewsError(REFUSAL_CODES.ITEM_INCOMPLETE, "A news article must be an object.");
  }

  scanIdentity(raw);
  scanIntent(raw);
  validateHonestyFlags(raw);
  checkBackdateRefusal(raw);

  const fixture = Boolean(raw.fixture);
  let fixtureLabel = "";
  if (fixture) {
    fixtureLabel = String(raw.fixture_label || "").trim();
    if (!fixtureLabel.toLowerCase().includes("fixture") || fixtureLabel.length > 80) {
      throw new AZNewsError(
        REFUSAL_CODES.FIXTURE_UNLABELED,
        "A test fixture must carry a short fixture_label containing the word 'fixture'."
      );
    }
  }

  const eventDateRaw = raw.event_date ?? raw.date ?? raw.paper_date;
  if (!eventDateRaw) {
    throw new AZNewsError(
      REFUSAL_CODES.CLOCK_REQUIRED,
      "A news article needs an event_date or paper_date. Upload/ingest time is not the event date."
    );
  }
  const eventEpoch = parseSignedIsoEpoch(eventDateRaw);

  const ingestedAtRaw = raw.ingested_at || new Date().toISOString();
  const ingestedEpoch = parseSignedIsoEpoch(ingestedAtRaw);

  const namedEvent = String(raw.named_event || raw.event || "").trim();
  if (!namedEvent) {
    throw new AZNewsError(REFUSAL_CODES.EVENT_REQUIRED, "A news article needs a named_event.");
  }

  const wording = String(raw.wording || raw.body || raw.summary || "").trim();
  const headline = String(raw.headline || raw.title || "").trim() || wording.slice(0, 240);
  if (!wording) {
    throw new AZNewsError(
      REFUSAL_CODES.ITEM_INCOMPLETE,
      "A news article needs wording/body so it can be examined in plain language."
    );
  }
  if (namedEvent.length > 240 || headline.length > 240 || wording.length > 8000) {
    throw new AZNewsError(
      REFUSAL_CODES.ITEM_INCOMPLETE,
      "named_event, headline, or wording exceeds allowed length."
    );
  }

  const epistemic = validateEpistemic(
    raw.epistemic || (eventEpoch.year < 1900 ? "RECONSTRUCTED" : "OBSERVED")
  );
  const place = String(raw.place || raw.location || "").trim();
  const lat = parseCoordinate(raw.lat, "lat");
  const lon = parseCoordinate(raw.lon, "lon");
  if ((lat === null) !== (lon === null)) {
    throw new AZNewsError(REFUSAL_CODES.ANCHOR_REQUIRED, "Latitude and longitude must be supplied together.");
  }
  if (lat !== null && (lat < -90 || lat > 90 || lon < -180 || lon > 180)) {
    throw new AZNewsError(REFUSAL_CODES.ANCHOR_REQUIRED, "Latitude must be between -90 and 90, and longitude between -180 and 180.");
  }
  if (epistemic !== "ABSENT" && !place && (lat === null || lon === null)) {
    throw new AZNewsError(
      REFUSAL_CODES.ANCHOR_REQUIRED,
      "A news article needs a place or latitude/longitude anchor."
    );
  }

  const entities = Array.from(
    new Set((Array.isArray(raw.entities) ? raw.entities : []).map((e) => String(e).trim()).filter(Boolean))
  ).sort();
  const locations = Array.from(
    new Set(
      [place, ...(Array.isArray(raw.locations) ? raw.locations : [])]
        .map((l) => String(l).trim())
        .filter(Boolean)
    )
  ).sort();

  const sourceUrl = String(raw.source_url || raw.url || "").trim();
  assertSafeSourceUrl(sourceUrl);
  const publisher = String(raw.publisher || raw.source || "supplied").trim();
  const publishedAt = raw.published_at ? parseSignedIsoEpoch(raw.published_at).normalized : eventEpoch.normalized;
  const mode = String(raw.mode || (eventEpoch.year < 2000 ? "historical" : "daily")).trim();

  const digestFields = {
    event_date: eventEpoch.normalized,
    headline,
    named_event: namedEvent,
    place,
    wording,
    fixture,
    fixture_label: fixtureLabel,
    mode,
    published_at: publishedAt,
    publisher,
    source_url: sourceUrl,
  };
  const content_hash = await computeArticleContentHash(digestFields);
  const source_hash = await computeArticleSourceHash(digestFields);
  const articleId = String(raw.id || "").trim() || `azn-${content_hash.slice(0, 12)}`;

  const article = {
    id: articleId,
    mode,
    event_date: eventEpoch.normalized,
    iso_year: eventEpoch.iso_year,
    era: eventEpoch.era,
    ingested_at: ingestedEpoch.normalized,
    declared_at: raw.declared_at ? parseSignedIsoEpoch(raw.declared_at).normalized : ingestedEpoch.normalized,
    named_event: namedEvent,
    headline,
    wording,
    place: place || null,
    lat,
    lon,
    entities,
    locations,
    epistemic,
    epistemic_note: String(raw.epistemic_note || "").trim() || null,
    publisher,
    source_url: sourceUrl || null,
    published_at: publishedAt,
    fixture,
    fixture_label: fixtureLabel,
    content_hash,
    source_hash,
    ...HONESTY_FLAGS,
  };

  // Evaluate canonical Peace -> Clarity -> Service Lamb Lens gate
  assertLambLens({
    actor: raw.actor || publisher,
    headline: article.headline,
    wording: article.wording,
    epistemic: article.epistemic,
    ...HONESTY_FLAGS,
  });

  return article;
}

/**
 * Normalize an article and temporally pin it into a 4DM-CARD.
 * @param {Record<string, unknown>} raw
 * @param {{ prev?: string, genesis?: string }} [opts]
 */
export async function ingestAndPinArticle(raw, opts = {}) {
  const article = await normalizeArticle(raw);
  const card = await build4DMCard({
    epoch: article.event_date,
    ingested_at: article.ingested_at,
    genesis: opts.genesis || article.ingested_at,
    declared_at: article.declared_at,
    place: article.place || undefined,
    lat: article.lat,
    lon: article.lon,
    span_from: raw.span_from ? String(raw.span_from) : null,
    span_to: raw.span_to ? String(raw.span_to) : null,
    named_event: article.named_event,
    entities: article.entities,
    locations: article.locations,
    epistemic: article.epistemic,
    epistemic_note: article.epistemic_note || undefined,
    source_url: article.source_url || undefined,
    source_hash: article.source_hash,
    content_hash: article.content_hash,
    src: `aznews:${article.mode}:${article.publisher}`,
    note: article.headline,
    prev: opts.prev,
  });

  return { article, card };
}

/**
 * Built-in deterministic RSS/Atom XML feed adapter (no live network calls; parses supplied XML).
 * @param {string} xml
 * @param {{ publisher?: string, ingested_at?: string, fixture?: boolean, fixture_label?: string }} [defaults]
 */
export function parseDailyRssXml(xml, defaults = {}) {
  const items = [];
  const text = String(xml || "");
  const itemRe = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let match;
  while ((match = itemRe.exec(text)) !== null) {
    const block = match[1];
    const title = xmlTag(block, "title");
    const link = xmlTag(block, "link");
    const description = xmlTag(block, "description") || title;
    const rawDate = xmlTag(block, "pubDate") || xmlTag(block, "dc:date");
    const pubDate = rawDate ? toIsoUtc(rawDate) : "";
    const place = xmlTag(block, "aznews:place") || xmlTag(block, "geo:place") || "";
    const entitiesRaw = xmlTag(block, "aznews:entities");
    const entities = entitiesRaw
      ? entitiesRaw.split(",").map((s) => s.trim()).filter(Boolean)
      : [];

    items.push({
      mode: "daily",
      event_date: pubDate,
      published_at: pubDate,
      ingested_at: defaults.ingested_at || new Date().toISOString(),
      named_event: title,
      headline: title,
      wording: description,
      place,
      entities,
      source_url: link,
      publisher: defaults.publisher || "rss-adapter",
      epistemic: "OBSERVED",
      fixture: Boolean(defaults.fixture),
      fixture_label: defaults.fixture_label || "",
    });
  }

  // Atom <entry> support: <published> preferred, else <updated>; link href attribute.
  const entryRe = /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi;
  while ((match = entryRe.exec(text)) !== null) {
    const block = match[1];
    const title = xmlTag(block, "title");
    const hrefMatch = /<link\b[^>]*\bhref\s*=\s*["']([^"']+)["']/i.exec(block);
    const link = hrefMatch ? decodeXml(hrefMatch[1]) : xmlTag(block, "link");
    const description = xmlTag(block, "summary") || xmlTag(block, "content") || title;
    const rawDate = xmlTag(block, "published") || xmlTag(block, "updated");
    const pubDate = rawDate ? toIsoUtc(rawDate) : "";
    const place = xmlTag(block, "aznews:place") || xmlTag(block, "geo:place") || "";
    const entitiesRaw = xmlTag(block, "aznews:entities");
    const entities = entitiesRaw
      ? entitiesRaw.split(",").map((s) => s.trim()).filter(Boolean)
      : [];
    items.push({
      mode: "daily",
      event_date: pubDate,
      published_at: pubDate,
      ingested_at: defaults.ingested_at || new Date().toISOString(),
      named_event: title,
      headline: title,
      wording: description,
      place,
      entities,
      source_url: link,
      publisher: defaults.publisher || "atom-adapter",
      epistemic: "OBSERVED",
      fixture: Boolean(defaults.fixture),
      fixture_label: defaults.fixture_label || "",
    });
  }
  return items;
}

/**
 * Create a pluggable feed/archive adapter registry.
 * Adapters remain deterministic and offline unless explicitly supplied data (live_feeds_polling: false).
 */
export function createAdapterRegistry() {
  /** @type {Map<string, (input: unknown, opts?: Record<string, unknown>) => unknown[]>} */
  const adapters = new Map();

  adapters.set("supplied_item", (input) => (Array.isArray(input) ? input : [input]));
  adapters.set("daily_rss_xml", (input, opts) => parseDailyRssXml(String(input || ""), opts));
  adapters.set("historical_archive_json", (input, opts = {}) => {
    const parsed = typeof input === "string" ? JSON.parse(input) : input;
    const rows = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.records) ? parsed.records : [];
    return rows.map((row) => ({
      mode: "historical",
      epistemic: "RECONSTRUCTED",
      ...opts,
      ...row,
    }));
  });

  return {
    register(name, fn) {
      if (!name || typeof fn !== "function") {
        throw new AZNewsError(REFUSAL_CODES.ITEM_INCOMPLETE, "Adapter requires a name and function.");
      }
      adapters.set(String(name), fn);
    },
    list() {
      return Array.from(adapters.keys()).sort();
    },
    parse(name, input, opts = {}) {
      const fn = adapters.get(String(name));
      if (!fn) {
        throw new AZNewsError(REFUSAL_CODES.ITEM_INCOMPLETE, `Unknown adapter: ${name}`);
      }
      return fn(input, opts);
    },
  };
}
