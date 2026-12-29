import { readCurrentValue } from './filler';
import { resolveValueForMatch } from './formatters';
import { FIELD_LABELS, SCHEMA_BY_KEY } from './schema';
import type {
  FieldState,
  MatchResult,
  ParsedQuestion,
  Profile,
  ProfileFieldKey,
  Settings,
  SuggestionChip,
} from './types';

export interface QuestionTracker {
  question: ParsedQuestion;
  match: MatchResult;
  state: FieldState;
  lastFilledValue: string;
  lastFieldKey?: ProfileFieldKey;
  programmatic: boolean;
  uiHost?: HTMLElement;
  cleanup?: () => void;
}

const BAR_CSS = `
:host { display: block; margin-top: 10px; font-family: 'Segoe UI', system-ui, -apple-system, sans-serif; }
@keyframes gf-settle { from { opacity: 0; transform: translateY(3px); } to { opacity: 1; transform: translateY(0); } }
.bar { display: flex; flex-wrap: nowrap; align-items: center; gap: 8px; padding: 6px 10px; border-radius: 5px; font-size: 12px; line-height: 1.3; animation: gf-settle 180ms ease-out; }
.bar.suggest { align-items: flex-start; }
.content { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; flex: 1; min-width: 0; }
.bar.filled { background: #eaf4ee; border: 1px solid #b9dac7; color: #165235; }
.bar.suggest { background: #fdf5e6; border: 1px solid #d9b272; color: #5c3405; }
.bar.upload { background: #f4f3ef; border: 1px solid #d8d3c9; color: #4a5560; }
.dot { width: 7px; height: 7px; border-radius: 999px; background: #1b6b44; flex: none; }
.tag { font-weight: 600; white-space: nowrap; }
.chip-group { display: inline-flex; align-items: center; border-radius: 4px; overflow: hidden; border: 1px solid #c9923a; background: #ffffff; }
button { font: inherit; cursor: pointer; border: none; background: transparent; color: #1a1f24; padding: 3px 9px; line-height: 1.35; }
button:hover { background: #f8e8c8; }
button:focus-visible { outline: 2px solid #1b6b44; outline-offset: -2px; }
button.reset { margin-left: auto; border: 1px solid #a8cfb8; border-radius: 4px; background: #ffffff; color: #165235; font-weight: 600; font-size: 11.5px; padding: 2px 9px; }
button.reset:hover { background: #d9eee2; border-color: #1b6b44; }
button.pin { padding: 3px 8px; font-size: 11.5px; font-weight: 600; border-left: 1px solid #e4c896; color: #7a4405; background: #fbf1dc; }
button.pin:hover { background: #f4dca8; }
button.dismiss { margin-left: auto; border-radius: 4px; color: #6e410b; padding: 2px 6px; font-size: 15px; line-height: 1; }
button.dismiss:hover { background: #f4dca8; }
@media (prefers-reduced-motion: reduce) { .bar { animation: none; } }
`;

/** Set semantic state attribute on the question card (no left border band — inline status text replaces it). */
export function setCardState(question: ParsedQuestion, state: FieldState): void {
  question.element.setAttribute('data-gf-state', state);
}

/** Spotlight a question card only while actively filling it, then fade cleanly back to white. */
export function setCardActiveWash(question: ParsedQuestion, active: boolean): void {
  const card = question.element.querySelector<HTMLElement>('.geS5n') ?? question.element;
  card.style.transition = 'background-color 480ms ease, box-shadow 360ms ease';
  if (active) {
    card.style.backgroundColor = '#e6f4ec';
    card.style.boxShadow = 'inset 0 0 0 1px rgba(27, 107, 68, 0.28)';
  } else {
    card.style.backgroundColor = '';
    card.style.boxShadow = '';
  }
}

export function clearCardUI(tracker: QuestionTracker): void {
  tracker.uiHost?.remove();
  tracker.uiHost = undefined;
}

function mountShadowBar(tracker: QuestionTracker, className: string): {
  doc: Document;
  bar: HTMLDivElement;
} {
  clearCardUI(tracker);
  const doc = tracker.question.element.ownerDocument;
  const host = doc.createElement('div');
  host.setAttribute('data-gf-ui', '1');
  const mountTarget =
    tracker.question.element.querySelector<HTMLElement>('.geS5n') ?? tracker.question.element;
  mountTarget.appendChild(host);
  tracker.uiHost = host;

  const root = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;
  const style = doc.createElement('style');
  style.textContent = BAR_CSS;
  root.appendChild(style);

  const bar = doc.createElement('div');
  bar.className = `bar ${className}`;
  root.appendChild(bar);
  return { doc, bar };
}

function preventBlurClick(btn: HTMLButtonElement, onClick: () => void): void {
  // Stops Google Forms from blurring an empty required input and shifting layout before click fires.
  btn.addEventListener('mousedown', (e) => e.preventDefault());
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    onClick();
  });
}

function truncateLabel(value: string): string {
  return value.length > 34 ? `${value.slice(0, 31)}...` : value;
}

export function buildClearChips(
  tracker: QuestionTracker,
  profile: Profile,
  settings: Settings
): SuggestionChip[] {
  // The header "Record <email>" checkbox only toggles checked/unchecked — never suggest text emails!
  if (tracker.question.type === 'emailCheckbox') {
    const label = tracker.lastFilledValue
      ? `Record ${truncateLabel(tracker.lastFilledValue)}`
      : 'Record college email';
    return [{ label, value: 'checked' }];
  }

  const chips: SuggestionChip[] = [];
  const seen = new Set<string>();
  const add = (chip: SuggestionChip) => {
    const val = chip.value.trim();
    if (!val || seen.has(val)) return;
    seen.add(val);
    chips.push({ ...chip, value: val });
  };

  if (tracker.lastFilledValue) {
    const lbl = tracker.lastFieldKey ? `${FIELD_LABELS[tracker.lastFieldKey]}: ` : '';
    add({
      label: `${lbl}${truncateLabel(tracker.lastFilledValue)}`,
      value: tracker.lastFilledValue,
      fieldKey: tracker.lastFieldKey,
    });
  }

  const topKey = tracker.match.top?.matchKey;
  const schema = topKey ? SCHEMA_BY_KEY.get(topKey) : undefined;
  const candidateKeys = new Set<ProfileFieldKey>([
    ...(schema?.profileKeys ?? []),
    ...(schema?.relatedProfileKeys ?? []),
  ]);
  for (const key of candidateKeys) {
    const resolved = resolveValueForMatch(key, tracker.question, profile, settings);
    if (resolved?.value) {
      add({
        label: `${FIELD_LABELS[key]}: ${truncateLabel(resolved.value)}`,
        value: resolved.value,
        fieldKey: key,
      });
    }
  }

  if (tracker.question.asksNaIfNone) {
    add({ label: 'NA', value: 'NA', fieldKey: tracker.lastFieldKey });
  }

  return chips.slice(0, 4);
}

export function buildUncertainChips(
  match: MatchResult,
  profile: Profile,
  settings: Settings
): SuggestionChip[] {
  const chips: SuggestionChip[] = [];
  const seen = new Set<string>();

  for (const cand of match.candidates) {
    const resolved = resolveValueForMatch(cand.matchKey, match.question, profile, settings);
    if (!resolved?.value || seen.has(resolved.value)) continue;
    seen.add(resolved.value);
    const fk = resolved.fieldKey;
    const prefix = fk ? `${FIELD_LABELS[fk]}: ` : '';
    chips.push({
      label: `${prefix}${truncateLabel(resolved.value)}`,
      value: resolved.value,
      fieldKey: fk,
      pinTitle: match.question.normalizedTitle,
    });
    if (chips.length >= 3) break;
  }

  return chips;
}

export function renderFillingBar(tracker: QuestionTracker): void {
  const { doc, bar } = mountShadowBar(tracker, 'filled');
  const dot = doc.createElement('span');
  dot.className = 'dot';
  dot.setAttribute('aria-hidden', 'true');
  const tag = doc.createElement('span');
  tag.className = 'tag';
  tag.textContent = 'Filling…';
  bar.append(dot, tag);
}

/** Render the subtle inline "Filled by GForm Autofill" stamp with a per-field Reset button. */
export function renderFilledBar(tracker: QuestionTracker, onReset: () => void): void {
  const { doc, bar } = mountShadowBar(tracker, 'filled');

  const dot = doc.createElement('span');
  dot.className = 'dot';
  dot.setAttribute('aria-hidden', 'true');

  const tag = doc.createElement('span');
  tag.className = 'tag';
  tag.textContent = 'Filled by GForm Autofill';

  const resetBtn = doc.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'reset';
  resetBtn.setAttribute('aria-label', `Reset ${tracker.question.title}`);
  resetBtn.textContent = 'Reset';
  preventBlurClick(resetBtn, onReset);

  bar.append(dot, tag, resetBtn);
}

export interface RenderSuggestionOptions {
  mode: 'cleared' | 'uncertain' | 'upload';
  chips: SuggestionChip[];
  onPick: (chip: SuggestionChip) => void;
  onPin?: (chip: SuggestionChip) => void;
  onDismiss: () => void;
}

export function renderSuggestionBar(tracker: QuestionTracker, opts: RenderSuggestionOptions): void {
  if (opts.mode === 'upload') {
    const { doc, bar } = mountShadowBar(tracker, 'upload');
    const tag = doc.createElement('span');
    tag.className = 'tag';
    tag.textContent = 'Upload required';
    bar.appendChild(tag);
    return;
  }

  const { doc, bar } = mountShadowBar(tracker, 'suggest');

  const content = doc.createElement('div');
  content.className = 'content';

  const tag = doc.createElement('span');
  tag.className = 'tag';
  tag.textContent = 'Suggestions:';
  content.appendChild(tag);

  for (const chip of opts.chips) {
    const group = doc.createElement('span');
    group.className = 'chip-group';

    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.textContent = chip.label;
    preventBlurClick(btn, () => opts.onPick(chip));
    group.appendChild(btn);

    if (opts.mode === 'uncertain' && opts.onPin && chip.fieldKey && chip.pinTitle) {
      const pin = doc.createElement('button');
      pin.type = 'button';
      pin.className = 'pin';
      pin.title = 'Always auto-fill this question with this field';
      pin.textContent = 'Always';
      preventBlurClick(pin, () => opts.onPin?.(chip));
      group.appendChild(pin);
    }

    content.appendChild(group);
  }

  const dismiss = doc.createElement('button');
  dismiss.type = 'button';
  dismiss.className = 'dismiss';
  dismiss.setAttribute('aria-label', 'Dismiss suggestions');
  dismiss.textContent = '×';
  preventBlurClick(dismiss, opts.onDismiss);
  bar.append(content, dismiss);
}

/**
 * Attach listeners so clearing ANY matched field (auto-filled OR restored from cloud draft)
 * shows Suggestions, and typing a custom non-empty value clears the bar cleanly.
 */
export function watchUserEdits(
  tracker: QuestionTracker,
  callbacks: {
    onCleared: () => void;
    onManualEdit: () => void;
  }
): void {
  tracker.cleanup?.();
  const { question } = tracker;
  const control = question.control;
  if (!control) return;

  const isMatched = () =>
    tracker.match.action === 'auto-fill' || tracker.match.action === 'uncertain';

  const cleanups: Array<() => void> = [];

  if (
    question.type === 'shortText' ||
    question.type === 'paragraph' ||
    question.type === 'emailInput' ||
    question.type === 'date'
  ) {
    const onInput = () => {
      if (tracker.programmatic) return;
      const val = readCurrentValue(question);
      if (
        val === '' &&
        isMatched() &&
        (tracker.state === 'auto-filled' || tracker.state === 'manual')
      ) {
        callbacks.onCleared();
      } else if (
        val !== '' &&
        (tracker.state === 'cleared-by-user' ||
          tracker.state === 'uncertain' ||
          tracker.state === 'auto-filled')
      ) {
        callbacks.onManualEdit();
      }
    };
    control.addEventListener('input', onInput);
    control.addEventListener('change', onInput);
    cleanups.push(() => {
      control.removeEventListener('input', onInput);
      control.removeEventListener('change', onInput);
    });
  } else if (
    question.type === 'radio' ||
    question.type === 'dropdown' ||
    question.type === 'checkbox' ||
    question.type === 'emailCheckbox'
  ) {
    const win = question.element.ownerDocument.defaultView;
    const MO =
      win?.MutationObserver ?? (typeof MutationObserver !== 'undefined' ? MutationObserver : null);
    if (MO) {
      const obs = new MO(() => {
        if (tracker.programmatic) return;
        const val = readCurrentValue(question);
        if (
          val === '' &&
          isMatched() &&
          (tracker.state === 'auto-filled' || tracker.state === 'manual')
        ) {
          callbacks.onCleared();
        } else if (
          val !== '' &&
          (tracker.state === 'cleared-by-user' ||
            tracker.state === 'uncertain' ||
            (tracker.state === 'auto-filled' &&
              question.type !== 'emailCheckbox' &&
              tracker.lastFilledValue &&
              val !== tracker.lastFilledValue))
        ) {
          callbacks.onManualEdit();
        }
      });
      obs.observe(question.element, {
        subtree: true,
        attributes: true,
        attributeFilter: ['aria-checked', 'aria-selected'],
      });
      cleanups.push(() => obs.disconnect());
    }
  }

  tracker.cleanup = () => {
    for (const fn of cleanups) fn();
  };
}
