const STOP_WORDS = new Set([
  'the',
  'of',
  'your',
  'a',
  'an',
  'in',
  'for',
  'to',
  'is',
  'are',
  'please',
  'enter',
  'provide',
  'select',
  'choose',
  'mention',
  'give',
  'if',
  'any',
  'what',
  'write',
  'type',
  'specify',
]);

/** Strip inline HTML tags (e.g. `<br>` inside Google Forms data-params titles) and normalize spaces. */
export function stripHtml(raw: string): string {
  return raw
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Remove choice-enumeration parentheticals such as `(B.Tech/M.Tech/MS)`, `(UG/PG)`,
 * `(Male/Female/Other)`, `(graduation, post graduation)` AND formatting hints such as
 * `(in BLOCK letters)`, `(as per 10th marksheet)`, `(optional)`, `(if any)` so they don't
 * pollute core title matching or accidentally trigger negative-token disqualifiers.
 */
export function stripOptionParentheticals(raw: string): string {
  return stripHtml(raw)
    .replace(/\([^)]*(?:\/|\s+or\s+|,\s*)[^)]*\)/gi, ' ')
    .replace(
      /\(\s*(?:in\s+)?(?:block|capital|uppercase|caps|optional|if\s+any|if\s+applicable|as\s+per\b[^)]*|max\b[^)]*|dd[-/]mm[-/]yyyy|mm[-/]dd[-/]yyyy|yyyy[-/]mm[-/]dd)[^)]*\)/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
}

/** Normalize free text into lowercase comparable phrase while preserving meaningful terms (10th, 12th, btech, percent). */
export function normalizeText(raw: string): string {
  return stripHtml(raw)
    .toLowerCase()
    .replace(/\bb\.?\s*tech\b/g, 'btech')
    .replace(/\bm\.?\s*tech\b/g, 'mtech')
    .replace(/\bb\.?\s*e\.?(?=\s|$|\/)/g, 'be')
    .replace(/\bph\.?\s*d\b/g, 'phd')
    .replace(/\be[-\s]?mail\b/g, 'email')
    .replace(/\bno\.(?=\s|$)/g, 'number')
    .replace(
      /\b(roll|room|mobile|phone|contact|reg|regd|registration|serial|sr|id|utr|ref|reference|pan|pin|house|flat|plot|door|card|account|acc|license|licence|aadhaar|aadhar|enrollment|enrolment|whatsapp|alt|alternate|alternative)\s+no(?=\s|$)/g,
      '$1 number'
    )
    .replace(/\bnum\b/g, 'number')
    .replace(/\balt\.?(?=\s|$)/g, 'alternative')
    .replace(/\balternate\b/g, 'alternative')
    .replace(/\bd\.?\s*o\.?\s*b\.?(?=\s|$)/g, 'dob')
    .replace(/\bsem\.?(?=\s|$)/g, 'semester')
    .replace(/\bdept\.?(?=\s|$)/g, 'department')
    .replace(/\bstd\.?(?=\s|$)/g, 'class')
    .replace(/\bpin\s*code\b/g, 'pincode')
    .replace(/\bzip\s*code\b/g, 'pincode')
    .replace(/\bwhats\s*app\b/g, 'whatsapp')
    .replace(/\blinked\s*in\b/g, 'linkedin')
    .replace(/\bgit\s*hub\b/g, 'github')
    .replace(/\bleet\s*code\b/g, 'leetcode')
    .replace(/\bcode\s*forces\b/g, 'codeforces')
    .replace(/\bcode\s*chef\b/g, 'codechef')
    .replace(/\bhacker\s*rank\b/g, 'hackerrank')
    .replace(/%/g, ' percent ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Split dual/composite labels like `"Discipline/Stream"` or `"Last Name / Surname"` into clean segments. */
export function splitTitleSegments(raw: string): string[] {
  const cleaned = stripOptionParentheticals(raw);
  const parts = cleaned.split(/\s*[\/|]\s*|\s+-\s+/);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of parts) {
    const n = normalizeText(p);
    if (n && !seen.has(n)) {
      seen.add(n);
      out.push(n);
    }
  }
  return out;
}

export function tokenize(normalized: string, keepStopWords = false): string[] {
  if (!normalized) return [];
  return normalized
    .split(' ')
    .filter((t) => t.length > 0 && (keepStopWords || !STOP_WORDS.has(t)));
}

/** Bounded Levenshtein distance (returns maxDist + 1 early when exceeded). */
export function editDistance(a: string, b: string, maxDist = 1): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > maxDist) return maxDist + 1;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      if (curr[j] < rowMin) rowMin = curr[j];
    }
    if (rowMin > maxDist) return maxDist + 1;
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

export function tokenMatches(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length >= 5 && b.length >= 5 && editDistance(a, b, 1) <= 1) return true;
  return false;
}

export function containsWholePhrase(haystack: string, phrase: string): boolean {
  if (!haystack || !phrase) return false;
  return (` ${haystack} `).includes(` ${phrase} `);
}

export function hasAnyToken(tokens: Set<string>, candidates: readonly string[]): boolean {
  for (const c of candidates) {
    if (tokens.has(c)) return true;
  }
  return false;
}

export function detectsNaIfNone(rawText: string): boolean {
  const n = stripHtml(rawText).toLowerCase();
  return /\b(write|enter|type|put|mention)\s+["']?(na|n\/a|none|nil)["']?\s+if\s+(none|not\s+applicable|no|nil|empty)/.test(
    n
  );
}

export function detectsUppercase(rawText: string): boolean {
  const n = stripHtml(rawText).toLowerCase();
  return /\b(block|capital|uppercase|all\s+caps)\s+(letters?|characters?|case)?\b|\bin\s+caps\b/.test(n);
}
