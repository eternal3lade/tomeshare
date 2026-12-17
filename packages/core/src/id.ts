/**
 * Stable content identity (DL-005).
 *
 * Content ids are deterministic: hash(book fingerprint + type + normalized name).
 * Repeated imports detect duplicates and never churn ids.
 *
 * Name normalization (documented so it is reproducible by any future profile):
 *  1. Unicode NFKC normalize
 *  2. lowercase
 *  3. strip combining marks (diacritic-insensitive identity)
 *  4. replace typographic punctuation (curly quotes, dashes, NBSP) with plain forms;
 *     apostrophes/quotes are then elided without a word break ("Stout's" == "Stouts")
 *  5. drop all characters outside [a-z0-9]+ whitespace
 *  6. collapse whitespace runs to a single space, trim
 */
import { createHash } from "node:crypto";

const ID_LENGTH = 16;

export function normalizeName(name: string): string {
  let s = name.normalize("NFKC").toLowerCase();
  s = s.normalize("NFD").replace(/\p{M}/gu, "");
  s = s
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[\u00A0\u2000-\u200B\u202F\u205F\u3000]/g, " ");
  // Apostrophes/quotes are elided without a word break: "Stout's" === "Stouts".
  s = s.replace(/['"]/g, "");
  s = s.replace(/[^a-z0-9\s]/g, " ");
  return s.replace(/\s+/g, " ").trim();
}

/** Deterministic 16-hex-char content id. */
export function stableId(
  bookFingerprint: string,
  kind: string,
  name: string,
): string {
  if (!/^[0-9a-f]{64}$/.test(bookFingerprint)) {
    throw new Error("bookFingerprint must be a SHA-256 hex digest");
  }
  const normalized = normalizeName(name);
  if (normalized.length === 0) {
    throw new Error("name normalizes to empty string");
  }
  return createHash("sha256")
    .update(`${bookFingerprint}\u0000${kind}\u0000${normalized}`)
    .digest("hex")
    .slice(0, ID_LENGTH);
}

/** Deterministic bundle id from a fingerprint and the sorted set of entry ids. */
export function bundleId(bookFingerprint: string, entryIds: string[]): string {
  const sorted = [...entryIds].sort().join("\n");
  return createHash("sha256")
    .update(`${bookFingerprint}\u0000bundle\u0000${sorted}`)
    .digest("hex")
    .slice(0, ID_LENGTH);
}
