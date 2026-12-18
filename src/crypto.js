/**
 * Canonical JSON serialization and SHA-256 hex digest using Web Crypto.
 * Portable across Node.js (>=20) and Cloudflare Workers with zero dependencies.
 * Matches AzielEliab/4dmap canonical UTF-8 sorted-key compact JSON encoding.
 * Author: Aziel Eliab only.
 */

const encoder = new TextEncoder();

export function normalizeForCanonical(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    return Object.is(value, -0) ? 0 : value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => normalizeForCanonical(item));
  }
  if (typeof value === "object") {
    const out = {};
    const keys = Object.keys(value).sort();
    for (const key of keys) {
      const v = value[key];
      if (v !== undefined) {
        out[key] = normalizeForCanonical(v);
      }
    }
    return out;
  }
  return String(value);
}

export function canonicalJson(value) {
  return JSON.stringify(normalizeForCanonical(value));
}

export async function sha256Hex(text) {
  const bytes = encoder.encode(text);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  const arr = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < arr.length; i += 1) {
    hex += arr[i].toString(16).padStart(2, "0");
  }
  return hex;
}

export async function sha256Canonical(value) {
  return sha256Hex(canonicalJson(value));
}
