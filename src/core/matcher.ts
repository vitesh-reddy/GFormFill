import {
  containsWholePhrase,
  hasAnyToken,
  normalizeText,
  tokenMatches,
  tokenize,
} from './normalize';
import {
  FIELD_SCHEMAS,
  OPTION_SYNONYMS,
  type FieldSchema,
  type OptionGroupName,
} from './schema';
import type {
  CustomAliasRule,
  MatchCandidate,
  MatchFieldKey,
  MatchResult,
  ParsedQuestion,
} from './types';

export const AUTO_FILL_THRESHOLD = 0.78;
export const SUGGEST_THRESHOLD = 0.4;
export const AMBIGUITY_MARGIN = 0.14;

const GROUP_SYN_SETS = new Map<OptionGroupName, Set<string>>();
for (const [group, table] of Object.entries(OPTION_SYNONYMS) as Array<
  [OptionGroupName, Record<string, readonly string[]>]
>) {
  const set = new Set<string>();
  for (const [k, syns] of Object.entries(table)) {
    set.add(normalizeText(k));
    for (const s of syns) set.add(s);
  }
  GROUP_SYN_SETS.set(group, set);
}

function optionOverlapRatio(group: OptionGroupName, options: readonly string[]): number {
  if (options.length === 0) return 0;
  const set = GROUP_SYN_SETS.get(group);
  if (!set) return 0;
  let hits = 0;
  for (const opt of options) {
    if (set.has(normalizeText(opt))) hits++;
  }
  return hits / options.length;
}

function validatorBoost(schema: FieldSchema, question: ParsedQuestion): number {
  const v = question.validation;
  if (!v || !schema.validatorHint) return 0;
  switch (schema.validatorHint) {
    case 'email':
      return v.kind === 'email' ? 0.15 : v.kind === 'number' || v.kind === 'range' ? -0.3 : 0;
    case 'phone':
      if (v.kind === 'regex' && v.pattern?.includes('10')) return 0.15;
      if (v.kind === 'number' && /10|mobile|phone/i.test(v.message ?? '')) return 0.12;
      if (v.kind === 'email') return -0.3;
      return 0;
    case 'cgpa':
      if (v.kind === 'range' && v.max !== undefined && v.max <= 10) return 0.18;
      if (v.kind === 'range' && v.max !== undefined && v.max <= 100) return 0.08;
      if (v.kind === 'email') return -0.3;
      return 0;
    case 'score':
      if (v.kind === 'range' && v.max !== undefined && v.max <= 100) return 0.12;
      if (v.kind === 'email') return -0.3;
      return 0;
    case 'year':
      if (v.kind === 'number' || v.kind === 'range') return 0.08;
      if (v.kind === 'email') return -0.3;
      return 0;
    default:
      return 0;
  }
}

function scoreSegment(segment: string, schema: FieldSchema): { score: number; reason: string } {
  const contentTokens = tokenize(segment);
  const contentPhrase = contentTokens.join(' ');
  let best = 0;
  let reason = '';

  for (const alias of schema.aliases) {
    if (segment === alias || (contentPhrase && contentPhrase === alias)) {
      if (0.95 > best) {
        best = 0.95;
        reason = `exact:${alias}`;
      }
    } else if (alias.length >= 4 && containsWholePhrase(contentPhrase, alias)) {
      // Scale phrase containment by coverage AND alias specificity:
      // a single generic word inside a longer unknown title stays uncertain instead of auto-filling.
      const aliasWords = alias.split(' ').length;
      const coverage = aliasWords / Math.max(1, contentTokens.length);
      const s =
        aliasWords >= 2
          ? 0.68 + Math.min(0.24, coverage * 0.24)
          : 0.5 + Math.min(0.32, coverage * 0.32);
      if (s > best) {
        best = s;
        reason = `phrase:${alias}`;
      }
    } else {
      const aliasTokens = tokenize(alias, true);
      if (aliasTokens.length === 0 || contentTokens.length === 0) continue;
      let matched = 0;
      for (const at of aliasTokens) {
        if (contentTokens.some((ct) => tokenMatches(ct, at))) matched++;
      }
      if (matched === 0) continue;
      const recall = matched / aliasTokens.length;
      const precision = matched / contentTokens.length;
      const f1 = (2 * recall * precision) / (recall + precision);
      const s = f1 * 0.85;
      if (s > best) {
        best = s;
        reason = `fuzzy:${alias}`;
      }
    }
  }
  return { score: best, reason };
}

function scoreSchema(schema: FieldSchema, question: ParsedQuestion): MatchCandidate | null {
  if (!schema.compatibleTypes.includes(question.type)) return null;

  const coreTitle = question.coreNormalizedTitle || question.normalizedTitle;
  const fullNorm = question.normalizedTitle;

  // Stage 2: Hard disqualifiers run on coreTitle (option parentheticals like `(B.Tech/M.Tech/MS)` stripped!)
  const exactOverride =
    schema.exactOverrides?.includes(fullNorm) ||
    schema.exactOverrides?.includes(coreTitle) ||
    false;

  const negTokens = new Set([
    ...tokenize(coreTitle, true),
    ...tokenize(normalizeText(question.description), true),
  ]);
  if (!exactOverride && schema.negativeTokens && hasAnyToken(negTokens, schema.negativeTokens)) {
    return null;
  }
  if (
    !exactOverride &&
    schema.requiredAnyToken &&
    !schema.requiredAnyToken.some((req) => {
      for (const tok of negTokens) {
        if (tokenMatches(tok, req)) return true;
      }
      return false;
    })
  ) {
    return null;
  }

  // Stage 3a: Score full normalized title, core title (parentheticals stripped), AND each slash/pipe segment
  // (handles `"Discipline/Stream"`, `"Course (B.Tech/M.Tech/MS)"`, `"First Name / Given Name"`, etc.)
  const candidatesToScore = new Set<string>([coreTitle, fullNorm, ...question.titleSegments]);
  let best = 0;
  let reason = '';
  let segmentHits = 0;

  for (const seg of candidatesToScore) {
    if (!seg) continue;
    const res = scoreSegment(seg, schema);
    if (res.score >= 0.78 && question.titleSegments.includes(seg)) segmentHits++;
    if (res.score > best) {
      best = res.score;
      reason = res.reason;
    }
  }

  // Dual-label synergy bonus (e.g., BOTH "discipline" and "stream" matched branch!)
  if (segmentHits >= 2 && best >= 0.78) {
    best = Math.min(1, best + 0.05);
  }

  // Stage 3b: Strong option-based inference fallback (catches novel labels like "Track", "Cohort", "Program Opted")
  const optRatio = schema.optionGroup ? optionOverlapRatio(schema.optionGroup, question.options) : 0;
  if (best < 0.25) {
    const enoughOpts =
      question.options.length >= 2 ||
      (question.options.length === 1 && schema.optionGroup === 'course');
    if (enoughOpts && optRatio >= 0.6) {
      // Pure option inference stays `uncertain` (~0.62) so user can confirm with 1 click / Always pin
      best = 0.62;
      reason = `options:${schema.optionGroup}`;
    } else {
      return null;
    }
  } else {
    // Stage 3c: Qualifier boost + validator + option overlap boost
    const allContextTokens = new Set([
      ...negTokens,
      ...tokenize(fullNorm, true),
    ]);
    if (schema.qualifiers) {
      let qHits = 0;
      for (const q of schema.qualifiers) {
        if (allContextTokens.has(q)) qHits++;
      }
      if (qHits > 0) best += Math.min(0.12, qHits * 0.06);
    }
    best += validatorBoost(schema, question);
    if (optRatio > 0) {
      best += Math.min(0.25, optRatio * 0.25);
    }
  }

  best = Math.max(0, Math.min(1, best));
  if (best < SUGGEST_THRESHOLD) return null;

  return { matchKey: schema.key, score: Number(best.toFixed(3)), reason };
}

export function matchQuestion(
  question: ParsedQuestion,
  customAliases: readonly CustomAliasRule[] = []
): MatchResult {
  if (question.type === 'fileUpload') {
    return { question, action: 'upload-reminder', candidates: [] };
  }
  if (question.type === 'emailCheckbox') {
    return {
      question,
      action: 'auto-fill',
      top: { matchKey: 'collegeEmail', score: 1, reason: 'email-checkbox' },
      candidates: [],
    };
  }
  if (question.type === 'emailInput') {
    return {
      question,
      action: 'auto-fill',
      top: { matchKey: 'defaultEmail', score: 0.98, reason: 'builtin-email' },
      candidates: [{ matchKey: 'defaultEmail', score: 0.98, reason: 'builtin-email' }],
    };
  }

  // Stage 1: User-pinned custom aliases win immediately
  const custom = customAliases.find((r) => r.normalizedTitle === question.normalizedTitle);
  if (custom) {
    const top: MatchCandidate = {
      matchKey: custom.fieldKey,
      score: 1,
      reason: 'custom-alias',
    };
    return { question, action: 'auto-fill', top, candidates: [top] };
  }

  // Conservatively skip consent/declaration statements
  const lowerTitle = question.title.toLowerCase();
  if (/\b(consent|declare|declaration|adhere|agree|undertake)\b/.test(lowerTitle)) {
    return { question, action: 'skip', candidates: [] };
  }

  // Stage 2 & 3: Score all compatible schemas
  const scored: MatchCandidate[] = [];
  for (const schema of FIELD_SCHEMAS) {
    const cand = scoreSchema(schema, question);
    if (cand) scored.push(cand);
  }
  scored.sort((a, b) => b.score - a.score);

  if (scored.length === 0) {
    return { question, action: 'skip', candidates: [] };
  }

  const top = scored[0];
  const second = scored[1];
  const margin = second ? top.score - second.score : 1;

  if (top.score >= AUTO_FILL_THRESHOLD && margin >= AMBIGUITY_MARGIN) {
    return {
      question,
      action: 'auto-fill',
      top,
      candidates: scored.slice(0, 3),
    };
  }

  return {
    question,
    action: 'uncertain',
    top,
    candidates: scored.slice(0, 3),
  };
}

/**
 * Match all questions on a page and apply Stage 4 (one-to-one conflict guard):
 * if two distinct questions claim the same unique canonical key as auto-fill,
 * only the stronger match keeps auto-fill; weaker duplicates downgrade to uncertain.
 */
export function matchAllQuestions(
  questions: readonly ParsedQuestion[],
  customAliases: readonly CustomAliasRule[] = []
): MatchResult[] {
  const results = questions.map((q) => matchQuestion(q, customAliases));

  const winners = new Map<MatchFieldKey, number>();
  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    if (r.action !== 'auto-fill' || !r.top || r.question.type === 'emailCheckbox') continue;
    const key = r.top.matchKey;
    const prevIdx = winners.get(key);
    if (prevIdx === undefined) {
      winners.set(key, i);
      continue;
    }
    const prev = results[prevIdx];
    const prevScore = prev.top?.score ?? 0;
    if (r.top.score > prevScore) {
      prev.action = 'uncertain';
      winners.set(key, i);
    } else {
      r.action = 'uncertain';
    }
  }

  return results;
}
