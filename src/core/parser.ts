import {
  detectsNaIfNone,
  detectsUppercase,
  normalizeText,
  splitTitleSegments,
  stripHtml,
  stripOptionParentheticals,
} from './normalize';
import type { ParsedQuestion, QuestionType, ValidationRule } from './types';

function mapTypeCode(code: number): QuestionType {
  switch (code) {
    case 0:
      return 'shortText';
    case 1:
      return 'paragraph';
    case 2:
      return 'radio';
    case 3:
      return 'dropdown';
    case 4:
      return 'checkbox';
    case 9:
      return 'date';
    case 10:
      return 'time';
    case 13:
      return 'fileUpload';
    default:
      return 'unknown';
  }
}

function parseValidation(raw: unknown): ValidationRule | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const first = raw[0];
  if (!Array.isArray(first)) return undefined;
  const [category, subType, args, message] = first as [
    number | undefined,
    number | undefined,
    string[] | null | undefined,
    string | undefined,
  ];
  if (category === 2 && subType === 102) {
    return { kind: 'email', message };
  }
  if (category === 2 && subType === 101) {
    return { kind: 'url', message };
  }
  if (category === 4 && Array.isArray(args) && typeof args[0] === 'string') {
    return { kind: 'regex', pattern: args[0], message };
  }
  if (category === 1 && subType === 7 && Array.isArray(args) && args.length >= 2) {
    const min = Number(args[0]);
    const max = Number(args[1]);
    if (Number.isFinite(min) && Number.isFinite(max)) {
      return { kind: 'range', min, max, message };
    }
  }
  if (category === 1) {
    return { kind: 'number', message };
  }
  return undefined;
}

function findPrimaryControl(itemEl: HTMLElement, type: QuestionType): HTMLElement | null {
  switch (type) {
    case 'shortText':
      return itemEl.querySelector<HTMLElement>(
        'input[jsname="YPqjbf"], input[type="text"], input[type="email"], input[type="number"], input[type="url"]'
      );
    case 'paragraph':
      return itemEl.querySelector<HTMLElement>('textarea[jsname="YPqjbf"], textarea');
    case 'radio':
      return itemEl.querySelector<HTMLElement>('[role="radiogroup"]');
    case 'dropdown':
      return itemEl.querySelector<HTMLElement>('[role="listbox"]');
    case 'checkbox':
      return itemEl.querySelector<HTMLElement>('[role="list"], [role="checkbox"]');
    case 'date':
      return itemEl.querySelector<HTMLElement>('input[type="date"]');
    case 'time':
      return itemEl.querySelector<HTMLElement>('[role="group"]');
    case 'fileUpload':
      return itemEl.querySelector<HTMLElement>('[role="button"][jsname="mWZCyf"]');
    case 'emailCheckbox':
      return itemEl.querySelector<HTMLElement>('[role="checkbox"][jsname="MPu53c"]');
    case 'emailInput':
      return itemEl.querySelector<HTMLElement>(
        'input[type="email"][autocomplete="email"], input[type="email"]'
      );
    default:
      return null;
  }
}

function extractDomOptions(itemEl: HTMLElement, type: QuestionType): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (val: string | null | undefined) => {
    const trimmed = val?.trim();
    if (!trimmed || seen.has(trimmed)) return;
    seen.add(trimmed);
    out.push(trimmed);
  };

  if (type === 'radio') {
    for (const r of itemEl.querySelectorAll<HTMLElement>('[role="radio"]')) {
      add(r.getAttribute('data-value') ?? r.getAttribute('aria-label'));
    }
  } else if (type === 'dropdown') {
    for (const o of itemEl.querySelectorAll<HTMLElement>('[role="option"]')) {
      add(o.getAttribute('data-value'));
    }
  } else if (type === 'checkbox') {
    for (const c of itemEl.querySelectorAll<HTMLElement>('[role="checkbox"]')) {
      add(
        c.getAttribute('data-answer-value') ??
          c.getAttribute('data-value') ??
          c.getAttribute('aria-label')
      );
    }
  }
  return out;
}

export function extractActiveAccountEmail(root: ParentNode = document): string | null {
  const attrEl = root.querySelector<HTMLElement>('[data-user-email-address]');
  const attrEmail = attrEl?.getAttribute('data-user-email-address')?.trim();
  if (attrEmail && attrEmail.includes('@')) return attrEmail;

  const spanEl = root.querySelector<HTMLElement>('span.EbMsme');
  const spanEmail = spanEl?.textContent?.trim();
  if (spanEmail && spanEmail.includes('@')) return spanEmail;

  return null;
}

/**
 * Extract entryIds that already have non-empty drafted/restored values on Google Forms:
 * reads both `form#mG61Hd[data-draft-response]` and hidden `input[name^="entry."]` fields.
 */
export function extractDraftEntryIds(root: ParentNode = document): Set<string> {
  const ids = new Set<string>();

  const form = root.querySelector<HTMLElement>('#mG61Hd, form[data-draft-response]');
  const draftRaw = form?.getAttribute('data-draft-response') ?? '';
  if (draftRaw) {
    const jsonText = draftRaw.startsWith('%.@.') ? `[${draftRaw.slice(4)}` : draftRaw;
    try {
      const parsed = JSON.parse(jsonText) as unknown[];
      // Index 6 contains draft response tuples: [null, null, ["val"], false, filesOrNull, null, entryId]
      const entries = Array.isArray(parsed[6]) ? (parsed[6] as unknown[]) : [];
      for (const entry of entries) {
        if (!Array.isArray(entry)) continue;
        const entryId = entry[6];
        if (entryId === null || entryId === undefined) continue;
        const vals = entry[2];
        const files = entry[4];
        const hasVal =
          (Array.isArray(vals) && vals.some((v) => typeof v === 'string' && v.trim().length > 0)) ||
          (Array.isArray(files) && files.length > 0);
        if (hasVal) {
          ids.add(String(entryId));
        }
      }
    } catch {
      // Ignore malformed draft metadata
    }
  }

  for (const hidden of root.querySelectorAll<HTMLInputElement>('input[type="hidden"][name^="entry."]')) {
    if (!hidden.value || !hidden.value.trim()) continue;
    const match = hidden.name.match(/^entry\.(\d+)/);
    if (match) ids.add(match[1]);
  }

  return ids;
}

export function hasFormDraftResponse(root: ParentNode = document): boolean {
  const form = root.querySelector<HTMLElement>('#mG61Hd, form[data-draft-response]');
  const draftRaw = form?.getAttribute('data-draft-response') ?? '';
  return draftRaw.length > 10;
}

function detectDomInitialValue(control: HTMLElement | null, itemEl: HTMLElement, type: QuestionType): boolean {
  if (!control) return false;
  if (type === 'shortText' || type === 'paragraph' || type === 'emailInput' || type === 'date') {
    const input = control as HTMLInputElement | HTMLTextAreaElement;
    if (input.value?.trim()) return true;
    const initVal = input.getAttribute('data-initial-value')?.trim();
    if (initVal) return true;
    return false;
  }
  if (type === 'radio') {
    return Boolean(itemEl.querySelector('[role="radio"][aria-checked="true"]'));
  }
  if (type === 'dropdown') {
    const display = control.querySelector<HTMLElement>('[jsname="d9BH4c"]') ?? control;
    const sel = display.querySelector<HTMLElement>('[role="option"][aria-selected="true"]');
    return Boolean(sel?.getAttribute('data-value')?.trim());
  }
  if (type === 'checkbox') {
    return Boolean(itemEl.querySelector('[role="checkbox"][aria-checked="true"]'));
  }
  return false;
}

function parseDataParams(raw: string): {
  itemId: string;
  entryId?: string;
  title: string;
  description: string;
  type: QuestionType;
  required: boolean;
  options: string[];
  validation?: ValidationRule;
} | null {
  const jsonText = raw.startsWith('%.@.') ? `[${raw.slice(4)}` : raw;
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed) || !Array.isArray(parsed[0])) return null;
  const meta = parsed[0] as unknown[];
  const itemId = String(meta[0] ?? '');
  const title = typeof meta[1] === 'string' ? stripHtml(meta[1]) : '';
  const description = typeof meta[2] === 'string' ? stripHtml(meta[2]) : '';
  const type = typeof meta[3] === 'number' ? mapTypeCode(meta[3]) : 'unknown';

  const entries = Array.isArray(meta[4]) ? (meta[4] as unknown[]) : [];
  const firstEntry = Array.isArray(entries[0]) ? (entries[0] as unknown[]) : [];
  const entryId =
    firstEntry[0] !== undefined && firstEntry[0] !== null ? String(firstEntry[0]) : undefined;
  const rawOptions = Array.isArray(firstEntry[1]) ? (firstEntry[1] as unknown[]) : [];
  const options: string[] = [];
  for (const opt of rawOptions) {
    if (Array.isArray(opt) && typeof opt[0] === 'string' && opt[0].length > 0) {
      options.push(opt[0]);
    }
  }
  const required = Boolean(firstEntry[2]);
  const validation = parseValidation(firstEntry[4]);

  return { itemId, entryId, title, description, type, required, options, validation };
}

function inferDomType(el: HTMLElement): QuestionType {
  if (el.querySelector('[role="button"][jsname="mWZCyf"]')) return 'fileUpload';
  if (el.querySelector('input[type="date"]')) return 'date';
  if (el.querySelector('input[aria-label="Hour"]')) return 'time';
  if (el.querySelector('[role="listbox"]')) return 'dropdown';
  if (el.querySelector('[role="radiogroup"]')) return 'radio';
  if (el.querySelector('[role="checkbox"]')) return 'checkbox';
  if (el.querySelector('textarea')) return 'paragraph';
  if (el.querySelector('input')) return 'shortText';
  return 'unknown';
}

function buildQuestionFields(title: string, description: string) {
  return {
    normalizedTitle: normalizeText(title),
    coreNormalizedTitle: normalizeText(stripOptionParentheticals(title)) || normalizeText(title),
    titleSegments: splitTitleSegments(title),
    asksNaIfNone: detectsNaIfNone(`${title} ${description}`),
    asksUppercase: detectsUppercase(`${title} ${description}`),
  };
}

export function parseQuestions(root: ParentNode = document): ParsedQuestion[] {
  const results: ParsedQuestion[] = [];
  const draftEntryIds = extractDraftEntryIds(root);
  let fallbackIdx = 0;

  // 1. Header "Record <email> as the email to be included with my response" checkbox
  const emailCheckboxEl = root.querySelector<HTMLElement>('[role="checkbox"][jsname="MPu53c"]');
  if (emailCheckboxEl) {
    const card = emailCheckboxEl.closest<HTMLElement>('.geS5n') ?? emailCheckboxEl.parentElement;
    if (card) {
      results.push({
        id: 'header-email-checkbox',
        element: card,
        type: 'emailCheckbox',
        title: 'Email Checkbox',
        description: '',
        ...buildQuestionFields('Email Checkbox', ''),
        required: true,
        options: [],
        hasSavedValue: emailCheckboxEl.getAttribute('aria-checked') === 'true',
        control: emailCheckboxEl,
      });
    }
  }

  // 2. Scan list items (both data-params questions AND un-parameterized built-in email input)
  const listItems = root.querySelectorAll<HTMLElement>('[role="listitem"]');
  for (const item of listItems) {
    const paramEl = item.querySelector<HTMLElement>('[data-params]');
    if (paramEl) {
      const raw = paramEl.getAttribute('data-params') ?? '';
      const meta = parseDataParams(raw);
      if (meta && meta.title) {
        const control = findPrimaryControl(item, meta.type);
        const options = meta.options.length > 0 ? meta.options : extractDomOptions(item, meta.type);
        const hasSavedValue =
          Boolean(meta.entryId && draftEntryIds.has(meta.entryId)) ||
          detectDomInitialValue(control, item, meta.type);
        results.push({
          id: meta.itemId || `q-${fallbackIdx++}`,
          entryId: meta.entryId,
          element: item,
          type: meta.type,
          title: meta.title,
          description: meta.description,
          ...buildQuestionFields(meta.title, meta.description),
          required: meta.required,
          options,
          validation: meta.validation,
          hasSavedValue,
          control,
        });
        continue;
      }
      // Fallback: DOM heading read if data-params format ever changes
      const heading = item.querySelector<HTMLElement>('[role="heading"]');
      const title = heading ? stripHtml(heading.textContent ?? '').replace(/\*$/, '').trim() : '';
      if (title) {
        const type = inferDomType(item);
        const control = findPrimaryControl(item, type);
        results.push({
          id: `dom-${fallbackIdx++}`,
          element: item,
          type,
          title,
          description: '',
          ...buildQuestionFields(title, ''),
          required: heading?.textContent?.includes('*') ?? false,
          options: extractDomOptions(item, type),
          hasSavedValue: detectDomInitialValue(control, item, type),
          control,
        });
      }
      continue;
    }

    // Built-in responder email input (e.g., gform4.html has no .Qr7Oae and no data-params)
    const emailInput = item.querySelector<HTMLInputElement>('input[type="email"][autocomplete="email"]');
    if (emailInput) {
      const heading = item.querySelector<HTMLElement>('[role="heading"]');
      const title = heading ? stripHtml(heading.textContent ?? '').replace(/\*$/, '').trim() : 'Email';
      const hasHiddenEmail = Boolean(
        root.querySelector<HTMLInputElement>('input[type="hidden"][name="emailAddress"]')?.value?.trim()
      );
      results.push({
        id: 'builtin-email-input',
        element: item,
        type: 'emailInput',
        title,
        description: '',
        ...buildQuestionFields(title, ''),
        required: emailInput.hasAttribute('required'),
        options: [],
        validation: { kind: 'email' },
        hasSavedValue: hasHiddenEmail || detectDomInitialValue(emailInput, item, 'emailInput'),
        control: emailInput,
      });
    }
  }

  return results;
}
