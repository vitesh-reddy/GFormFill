import { normalizeText, tokenize } from './normalize';
import { OPTION_SYNONYMS, type OptionGroupName } from './schema';
import type {
  MatchFieldKey,
  ParsedQuestion,
  Profile,
  ProfileFieldKey,
  Settings,
} from './types';

function nonEmpty(val: string | undefined): string | null {
  const trimmed = val?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : null;
}

/** Smart profile read with split/join name derivations only. */
function getDerivedProfileValue(key: ProfileFieldKey, profile: Profile): string | null {
  const direct = nonEmpty(profile[key]);
  if (direct) return direct;

  const first = nonEmpty(profile.firstName);
  const middle = nonEmpty(profile.middleName);
  const last = nonEmpty(profile.lastName);
  const full = nonEmpty(profile.fullName);

  switch (key) {
    case 'fullName': {
      const joined = [first, middle, last].filter(Boolean).join(' ');
      return joined || nonEmpty(profile.shortName);
    }
    case 'firstName': {
      if (!full) return null;
      const parts = full.split(/\s+/);
      return parts.length >= 1 ? parts[0] : null;
    }
    case 'lastName': {
      if (!full) return null;
      const parts = full.split(/\s+/);
      return parts.length >= 2 ? parts[parts.length - 1] : null;
    }
    case 'middleName': {
      if (!full) return null;
      const parts = full.split(/\s+/);
      return parts.length >= 3 ? parts.slice(1, -1).join(' ') : null;
    }
    case 'shortName': {
      if (first && last) return `${first} ${last}`;
      if (!full) return null;
      const parts = full.split(/\s+/);
      return parts.length >= 3 ? `${parts[0]} ${parts[parts.length - 1]}` : null;
    }
    default:
      return null;
  }
}

/** Find matching option text on a Google Forms radio/dropdown/checkbox question via canonical synonyms. */
export function matchOptionValue(
  optionGroup: OptionGroupName | undefined,
  canonicalValue: string,
  options: readonly string[]
): string | null {
  if (options.length === 0) return null;
  const targetNorm = normalizeText(canonicalValue);

  for (const opt of options) {
    if (normalizeText(opt) === targetNorm) return opt;
  }

  if (optionGroup) {
    const table = OPTION_SYNONYMS[optionGroup];
    let groupKey: string | null = null;
    for (const [k, syns] of Object.entries(table)) {
      if (normalizeText(k) === targetNorm || syns.includes(targetNorm)) {
        groupKey = k;
        break;
      }
    }
    if (groupKey) {
      const syns = table[groupKey];
      for (const opt of options) {
        const optNorm = normalizeText(opt);
        if (optNorm === normalizeText(groupKey) || syns.includes(optNorm)) {
          return opt;
        }
      }
    }
  }

  for (const opt of options) {
    const optTokens = tokenize(normalizeText(opt), true);
    if (targetNorm.length >= 2 && optTokens.includes(targetNorm)) {
      return opt;
    }
  }

  return null;
}

/** Sanitize phone number when Google Forms enforces 10-digit regex or numeric-only validation. */
export function formatPhone(raw: string, question: ParsedQuestion): string {
  const v = question.validation;
  const wants10Digits =
    (v?.kind === 'regex' && v.pattern && v.pattern.includes('10')) ||
    v?.kind === 'number' ||
    /\b10[-\s]?digit\b/i.test(`${question.title} ${question.description} ${v?.message ?? ''}`);

  if (wants10Digits) {
    const digits = raw.replace(/\D+/g, '');
    if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
    if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
    return digits;
  }
  return raw.trim();
}

function formatScore(raw: string, question: ParsedQuestion): string {
  const trimmed = raw.trim();
  const v = question.validation;
  if (v?.kind === 'number' || v?.kind === 'range') {
    return trimmed.replace(/%/g, '').trim();
  }
  return trimmed;
}

function resolveScorePair(
  level: 'tenth' | 'twelfth',
  profile: Profile,
  question: ParsedQuestion,
  settings: Settings
): { fieldKey: ProfileFieldKey; value: string } | null {
  const cgpaKey: ProfileFieldKey = level === 'tenth' ? 'tenthCgpa' : 'twelfthCgpa';
  const pctKey: ProfileFieldKey = level === 'tenth' ? 'tenthPercent' : 'twelfthPercent';
  const cgpa = nonEmpty(profile[cgpaKey]);
  const pct = nonEmpty(profile[pctKey]);

  const text = `${question.title} ${question.description}`.toLowerCase();
  const mentionsCgpa = /\bcgpa\b|\bgpa\b/.test(text);
  const mentionsPct = /%|\bpercent\b|\bpercentage\b/.test(text);
  const max = question.validation?.kind === 'range' ? question.validation.max : undefined;

  if (max !== undefined && max <= 10) {
    if (cgpa) return { fieldKey: cgpaKey, value: formatScore(cgpa, question) };
    if (pct && Number(pct.replace(/%/g, '')) <= 10) {
      return { fieldKey: pctKey, value: formatScore(pct, question) };
    }
    return null;
  }

  if (mentionsCgpa && !mentionsPct) {
    return cgpa ? { fieldKey: cgpaKey, value: formatScore(cgpa, question) } : null;
  }
  if (mentionsPct && !mentionsCgpa) {
    return pct ? { fieldKey: pctKey, value: formatScore(pct, question) } : null;
  }

  if (settings.defaultScoreScale === 'cgpa') {
    if (cgpa) return { fieldKey: cgpaKey, value: formatScore(cgpa, question) };
    if (pct) return { fieldKey: pctKey, value: formatScore(pct, question) };
  } else {
    if (pct) return { fieldKey: pctKey, value: formatScore(pct, question) };
    if (cgpa) return { fieldKey: cgpaKey, value: formatScore(cgpa, question) };
  }
  return null;
}

export interface ResolvedFillValue {
  fieldKey?: ProfileFieldKey;
  value: string;
  isNaFallback?: boolean;
}

function getOptionGroupForKey(key: ProfileFieldKey): OptionGroupName | undefined {
  if (key === 'course' || key === 'branch' || key === 'yearOfStudy' || key === 'gender') {
    return key;
  }
  return undefined;
}

export function resolveValueForMatch(
  matchKey: MatchFieldKey,
  question: ParsedQuestion,
  profile: Profile,
  settings: Settings
): ResolvedFillValue | null {
  if (matchKey === 'defaultEmail') {
    const primaryKey = settings.defaultEmailKey;
    const val = nonEmpty(profile[primaryKey]);
    return val ? { fieldKey: primaryKey, value: val } : null;
  }
  if (matchKey === 'tenthScore') return resolveScorePair('tenth', profile, question, settings);
  if (matchKey === 'twelfthScore') return resolveScorePair('twelfth', profile, question, settings);

  const raw = getDerivedProfileValue(matchKey, profile);
  if (!raw) {
    if (settings.fillNaWhenAsked && question.asksNaIfNone) {
      return { fieldKey: matchKey, value: 'NA', isNaFallback: true };
    }
    return null;
  }

  let formatted = raw;
  if (matchKey === 'phone' || matchKey === 'altPhone') {
    formatted = formatPhone(raw, question);
  } else if (
    matchKey === 'btechCgpa' ||
    matchKey === 'tenthCgpa' ||
    matchKey === 'twelfthCgpa' ||
    matchKey === 'tenthPercent' ||
    matchKey === 'twelfthPercent'
  ) {
    formatted = formatScore(raw, question);
  } else if (
    matchKey === 'graduationYear' &&
    (question.validation?.kind === 'number' || question.validation?.kind === 'range')
  ) {
    formatted = raw.replace(/\D+/g, '');
  }

  if (question.type === 'radio' || question.type === 'dropdown' || question.type === 'checkbox') {
    const matchedOpt = matchOptionValue(
      getOptionGroupForKey(matchKey),
      formatted,
      question.options
    );
    if (!matchedOpt) return null;
    return { fieldKey: matchKey, value: matchedOpt };
  }

  if (matchKey === 'yearOfStudy' && /^[1-4]$/.test(formatted)) {
    const labels: Record<string, string> = {
      '1': '1st year',
      '2': '2nd year',
      '3': '3rd year',
      '4': '4th year',
    };
    formatted = labels[formatted] ?? formatted;
  }

  if (question.asksUppercase && question.type === 'shortText') {
    formatted = formatted.toUpperCase();
  }

  return { fieldKey: matchKey, value: formatted };
}

export function isCollegeAccountEmail(email: string | null, collegeDomain: string): boolean {
  if (!email) return false;
  const domain = collegeDomain.trim().replace(/^@/, '').toLowerCase();
  if (!domain) return false;
  return email.trim().toLowerCase().endsWith(`@${domain}`);
}
