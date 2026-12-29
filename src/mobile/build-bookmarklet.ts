import { normalizeText } from '../core/normalize';
import type { ProfileFieldKey, StoredConfig } from '../core/types';
import type { LitePayload } from './lite-bookmarklet-entry';

/** Map full ProfileFieldKey / MatchFieldKey names to 2-char compact keys for the Chrome-Sync-safe bookmarklet. */
export const LITE_KEY_MAP: Record<string, string> = {
  fullName: 'fn',
  firstName: 'fi',
  middleName: 'mi',
  lastName: 'la',
  shortName: 'sh',
  rollNo: 'rn',
  gender: 'ge',
  collegeEmail: 'ce',
  personalEmail: 'pe',
  defaultEmail: 'de',
  phone: 'ph',
  altPhone: 'ap',
  course: 'co',
  branch: 'br',
  yearOfStudy: 'yr',
  graduationYear: 'gy',
  collegeName: 'cn',
  hostel: 'ho',
  roomNo: 'rm',
  address: 'ad',
  currentLocation: 'lo',
  btechCgpa: 'cg',
  twelfthCgpa: 'c2',
  twelfthPercent: 'p2',
  twelfthScore: 's2',
  tenthCgpa: 'c0',
  tenthPercent: 'p0',
  tenthScore: 's0',
  certifications: 'ct',
  projects: 'pr',
  interests: 'in',
  publications: 'pu',
};

/** Safely escape JSON embedded inside inline JavaScript. */
function safeJsonForJs(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/#/g, '\\u0023')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/**
 * Minimal percent-encoding for `javascript:` bookmarklets:
 * keeps ASCII code chars raw (saving ~25% vs `encodeURI`!) while escaping
 * `%` -> `%25`, `#` -> `%23`, newlines -> space, and non-ASCII UTF-8 bytes
 * so Chrome's percent-decoding round-trip executes identically.
 */
function encodeBookmarkletJs(js: string): string {
  return js
    .replace(/[\r\n]+/g, ' ')
    .replace(/[^\x20-\x7e]|%|#/g, (ch) =>
      ch === '%' ? '%25' : ch === '#' ? '%23' : encodeURIComponent(ch)
    );
}

/** Core-only short keys kept inside the Chrome-Sync-safe mobile bookmarklet (omits long essays/scores). */
const CORE_LITE_KEYS = new Set([
  'fn', 'fi', 'mi', 'la', 'sh', 'rn', 'ge', 'ce', 'pe', 'de',
  'ph', 'ap', 'co', 'br', 'yr', 'gy', 'cn', 'ho', 'rm',
]);

export function buildLitePayload(config: StoredConfig): LitePayload {
  const p: Record<string, string> = {};
  for (const [key, val] of Object.entries(config.profile) as Array<[ProfileFieldKey, string | undefined]>) {
    const trimmed = val?.trim();
    const shortKey = LITE_KEY_MAP[key];
    if (trimmed && shortKey && CORE_LITE_KEYS.has(shortKey)) p[shortKey] = trimmed;
  }

  const out: LitePayload = { p };
  const domain = config.settings.collegeEmailDomain.trim().replace(/^@/, '').toLowerCase();
  if (domain && domain !== 'iiits.in') out.d = domain;
  if (config.settings.defaultEmailKey === 'personalEmail') out.e = 1;
  if (!config.settings.autoCheckIiitsEmailCheckbox) out.c = 0;

  const aliases: Array<[string, string]> = [];
  for (const rule of config.customAliases) {
    const nt = normalizeText(rule.normalizedTitle);
    const shortKey = LITE_KEY_MAP[rule.fieldKey];
    if (nt && shortKey && CORE_LITE_KEYS.has(shortKey)) aliases.push([nt, shortKey]);
  }
  if (aliases.length > 0) out.a = aliases;

  return out;
}

/**
 * Build a Chrome-Sync-safe & Android-5000-char-safe self-contained `javascript:` bookmarklet.
 * Strips esbuild's `"use strict";(()=>{window.__gfLite=...})()` wrapper to call directly `(...) (payload)`.
 */
export function buildLiteBookmarkletUri(liteCoreScript: string, config: StoredConfig): string {
  const payload = safeJsonForJs(buildLitePayload(config));
  const raw = liteCoreScript.trim().replace(/;$/, '');
  const unwrapped = raw
    .replace(/^"use strict";\s*\(\(\)=>\{window\.__gfLite=/, '')
    .replace(/;?\}\)\(\)$/, '');
  const js =
    unwrapped !== raw
      ? `(${unwrapped})(${payload})`
      : `(()=>{${raw};window.__gfLite&&window.__gfLite(${payload})})()`;
  return `javascript:${encodeBookmarkletJs(js)}`;
}

/**
 * Build a self-contained `javascript:` bookmarklet embedding the minified pure core
 * and the user's current profile, rules, and custom aliases (zero servers, 100% local).
 * Uses `encodeURI` (not `encodeURIComponent`) + `#` -> `%23` so `%`, `#`, quotes, and spaces
 * survive Chrome's percent-decoding round-trip while staying compact.
 */
export function buildBookmarkletUri(coreScript: string, config: StoredConfig): string {
  const payload = safeJsonForJs({
    profile: config.profile,
    settings: config.settings,
    customAliases: config.customAliases,
  });
  const js = `(()=>{${coreScript.trim().replace(/;$/, '')};window.__gfRun&&window.__gfRun(${payload})})()`;
  return `javascript:${encodeURI(js).replace(/#/g, '%23')}`;
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** Build a standard Netscape bookmarks HTML file importable into Chrome desktop (syncs to Chrome Android). */
export function buildBookmarkHtmlFile(bookmarkletUri: string, name = 'gf'): string {
  return [
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    '<TITLE>GForm Autofill Bookmarklet</TITLE>',
    '<H1>Bookmarks</H1>',
    '<DL><p>',
    `  <DT><A HREF="${escapeHtmlAttr(bookmarkletUri)}">${escapeHtmlAttr(name)}</A>`,
    '</DL><p>',
  ].join('\n');
}
