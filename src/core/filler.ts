import { isCollegeAccountEmail } from './formatters';
import { normalizeText } from './normalize';
import type { ParsedQuestion, Settings } from './types';

function dispatchInputEvents(el: HTMLElement, includeBlur = true): void {
  const Evt = el.ownerDocument.defaultView?.Event ?? Event;
  el.dispatchEvent(new Evt('input', { bubbles: true }));
  el.dispatchEvent(new Evt('change', { bubbles: true }));
  if (includeBlur) {
    el.dispatchEvent(new Evt('blur', { bubbles: true }));
  }
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function prefersReducedMotion(doc: Document): boolean {
  try {
    return Boolean(doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  } catch {
    return false;
  }
}

function dispatchSingleEvent(el: HTMLElement, name: string): void {
  const Evt = el.ownerDocument.defaultView?.Event ?? Event;
  el.dispatchEvent(new Evt(name, { bubbles: true }));
}

function writeRawValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const view = el.ownerDocument.defaultView;
  try {
    const proto =
      el.tagName === 'TEXTAREA'
        ? (view?.HTMLTextAreaElement.prototype ?? HTMLTextAreaElement.prototype)
        : (view?.HTMLInputElement.prototype ?? HTMLInputElement.prototype);
    const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
    if (descriptor?.set) {
      descriptor.set.call(el, value);
    } else {
      el.value = value;
    }
  } catch {
    el.value = value;
  }
}

function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  writeRawValue(el, value);
  dispatchInputEvents(el);
}

/**
 * Visible, crisp typewriter fill (~36ms per step, capped ~620ms per field) with active input focus
 * so Google Forms' underline glides field-to-field while keeping Wiz state cleanly synced.
 */
async function setNativeValueAnimated(
  el: HTMLInputElement | HTMLTextAreaElement,
  value: string,
  animate: boolean
): Promise<void> {
  if (!animate || value.length < 2 || el.type === 'date' || prefersReducedMotion(el.ownerDocument)) {
    setNativeValue(el, value);
    return;
  }
  try {
    el.focus?.({ preventScroll: true });
  } catch {
    el.focus?.();
  }
  // Keep short values (phone, roll no, short name) character-by-character; chunk longer values smoothly
  const stepMs = value.length <= 14 ? 36 : 30;
  const maxSteps = 20;
  const chunk = Math.max(1, Math.ceil(value.length / maxSteps));
  for (let len = chunk; len < value.length; len += chunk) {
    writeRawValue(el, value.slice(0, len));
    dispatchSingleEvent(el, 'input');
    await waitMs(stepMs);
  }
  writeRawValue(el, value);
  dispatchInputEvents(el);
}

/**
 * Simulate a realistic user click sequence for Google Forms Wiz controllers.
 * Omits `view` on MouseEvent to avoid Firefox/Zen Xray compartment errors.
 */
function simulateRealClick(el: HTMLElement): void {
  const ME = el.ownerDocument.defaultView?.MouseEvent ?? MouseEvent;
  const opts: MouseEventInit = { bubbles: true, cancelable: true };
  el.focus?.();
  try {
    el.dispatchEvent(new ME('mousedown', opts));
    el.dispatchEvent(new ME('mouseup', opts));
  } catch {
    // Fallback if synthetic MouseEvent fails in restricted contexts
  }
  el.click();
}

function findResetOptionNode(container: ParentNode): HTMLElement | null {
  for (const opt of container.querySelectorAll<HTMLElement>('[role="option"], [jsname="wQNmvb"]')) {
    if (opt.getAttribute('aria-disabled') === 'true') continue;
    const dv = opt.getAttribute('data-value');
    const txt = opt.textContent?.trim().toLowerCase() ?? '';
    if (dv === '' || txt === 'choose') {
      return opt;
    }
  }
  return null;
}

async function clearDropdown(question: ParsedQuestion): Promise<boolean> {
  const listbox = question.control;
  if (!listbox) return false;
  if (!readCurrentValue(question)) return true;

  const trigger = listbox.querySelector<HTMLElement>('[jsname="LgbsSe"]') ?? listbox;
  const popup = listbox.querySelector<HTMLElement>('[jsname="V68bde"]');
  simulateRealClick(trigger);

  let option: HTMLElement | null = null;
  if (popup) {
    for (let attempt = 0; attempt < 24; attempt++) {
      await waitMs(25);
      const isVisible =
        popup.style.display !== 'none' && popup.getAttribute('aria-hidden') !== 'true';
      if (isVisible) {
        option = findResetOptionNode(popup);
        if (option) break;
      }
      if (attempt === 10 && !isVisible && listbox.getAttribute('aria-expanded') !== 'true') {
        simulateRealClick(trigger);
      }
    }
  } else {
    await waitMs(25);
    option = findResetOptionNode(listbox);
  }

  if (!option) {
    if (listbox.getAttribute('aria-expanded') === 'true') closeOpenDropdown(listbox);
    return false;
  }

  simulateRealClick(option);
  for (let check = 0; check < 14; check++) {
    await waitMs(25);
    if (!readCurrentValue(question)) return true;
  }
  if (listbox.getAttribute('aria-expanded') === 'true') closeOpenDropdown(listbox);
  return false;
}

async function untoggleAriaChoice(el: HTMLElement): Promise<boolean> {
  if (el.getAttribute('aria-checked') !== 'true') return true;
  const win = el.ownerDocument.defaultView;
  simulateRealClick(el);
  await waitFrame(win);
  if (el.getAttribute('aria-checked') !== 'true') return true;
  const label = findEnclosingOrForLabel(el);
  if (label && label !== el) {
    simulateRealClick(label);
    await waitFrame(win);
  }
  return el.getAttribute('aria-checked') !== 'true';
}

/** Clear a Google Forms question value cleanly (shared by per-field Reset and global Reset page). */
export async function clearQuestionValue(question: ParsedQuestion): Promise<boolean> {
  const control = question.control;
  if (!control) return false;

  switch (question.type) {
    case 'emailInput':
    case 'shortText':
    case 'paragraph':
    case 'date': {
      const input = control as HTMLInputElement | HTMLTextAreaElement;
      if (!input.value) return true;
      // Clear hidden Wiz state via input+change, omitting blur so Google Forms doesn't immediately
      // pop "This is a required question" right after resetting.
      writeRawValue(input, '');
      dispatchInputEvents(input, false);
      return input.value === '';
    }
    case 'emailCheckbox':
      return untoggleAriaChoice(control);
    case 'radio': {
      const checked = question.element.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]');
      if (!checked) return true;
      // Prefer Google Forms' native "Clear selection" button so Wiz clears hidden entry state cleanly
      for (const btn of question.element.querySelectorAll<HTMLElement>('[role="button"], button')) {
        if (/clear\s+selection/i.test(btn.textContent ?? '')) {
          simulateRealClick(btn);
          await waitFrame(btn.ownerDocument.defaultView);
          if (!question.element.querySelector('[role="radio"][aria-checked="true"]')) return true;
        }
      }
      return untoggleAriaChoice(checked);
    }
    case 'checkbox': {
      const checkedBoxes = Array.from(
        question.element.querySelectorAll<HTMLElement>('[role="checkbox"][aria-checked="true"]')
      );
      let ok = true;
      for (const box of checkedBoxes) {
        if (!(await untoggleAriaChoice(box))) ok = false;
      }
      return ok;
    }
    case 'dropdown':
      return clearDropdown(question);
    default:
      return false;
  }
}

function waitFrame(win: Window | null): Promise<void> {
  return new Promise((resolve) => {
    if (win?.requestAnimationFrame) {
      win.requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 16);
    }
  });
}

function findEnclosingOrForLabel(control: HTMLElement): HTMLElement | null {
  const closest = control.closest<HTMLElement>('label');
  if (closest) return closest;
  if (control.id) {
    return control.ownerDocument.querySelector<HTMLElement>(`label[for="${control.id}"]`);
  }
  return null;
}

export function readCurrentValue(question: ParsedQuestion): string {
  const el = question.control;
  if (!el) return '';
  if (
    question.type === 'shortText' ||
    question.type === 'paragraph' ||
    question.type === 'emailInput' ||
    question.type === 'date'
  ) {
    return (el as HTMLInputElement | HTMLTextAreaElement).value.trim();
  }
  if (question.type === 'emailCheckbox') {
    return el.getAttribute('aria-checked') === 'true' ? 'checked' : '';
  }
  if (question.type === 'radio') {
    const checked = question.element.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]');
    return checked?.getAttribute('data-value') ?? checked?.getAttribute('aria-label') ?? '';
  }
  if (question.type === 'dropdown') {
    // Read selected value from the listbox's closed display container (or listbox fallback)
    const display = el.querySelector<HTMLElement>('[jsname="d9BH4c"]') ?? el;
    const selected = display.querySelector<HTMLElement>('[role="option"][aria-selected="true"]');
    return selected?.getAttribute('data-value') ?? '';
  }
  if (question.type === 'checkbox') {
    const checked = question.element.querySelectorAll<HTMLElement>('[role="checkbox"][aria-checked="true"]');
    const vals: string[] = [];
    for (const c of checked) {
      const v = c.getAttribute('data-answer-value') ?? c.getAttribute('data-value') ?? c.getAttribute('aria-label');
      if (v) vals.push(v);
    }
    return vals.join(', ');
  }
  return '';
}

function findOptionNode(container: ParentNode, value: string): HTMLElement | null {
  const options = container.querySelectorAll<HTMLElement>('[role="option"][data-value], [jsname="wQNmvb"][data-value]');
  const targetNorm = normalizeText(value);
  for (const opt of options) {
    const dv = opt.getAttribute('data-value') ?? '';
    if (!dv) continue;
    if (dv === value || normalizeText(dv) === targetNorm) {
      return opt;
    }
  }
  return null;
}

function closeOpenDropdown(listbox: HTMLElement): void {
  const KE = listbox.ownerDocument.defaultView?.KeyboardEvent ?? KeyboardEvent;
  try {
    listbox.dispatchEvent(new KE('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true }));
  } catch {
    // Ignore if KeyboardEvent fails
  }
}

async function fillDropdown(
  question: ParsedQuestion,
  value: string,
  animate = false
): Promise<boolean> {
  const listbox = question.control;
  if (!listbox) return false;

  const current = readCurrentValue(question);
  if (current === value || (current && normalizeText(current) === normalizeText(value))) {
    return true;
  }

  const trigger = listbox.querySelector<HTMLElement>('[jsname="LgbsSe"]') ?? listbox;
  const popup = listbox.querySelector<HTMLElement>('[jsname="V68bde"]');

  // Open the Google Forms ARIA listbox popup
  simulateRealClick(trigger);

  // IMPORTANT: On real Google Forms, `jsname="d9BH4c"` holds inert static options with NO click handler;
  // only the dynamically populated popup `jsname="V68bde"` handles `click:dPTK6c(wQNmvb)`.
  // Wait specifically for `V68bde` to populate and become visible — never click dead `d9BH4c` nodes!
  let option: HTMLElement | null = null;
  if (popup) {
    for (let attempt = 0; attempt < 24; attempt++) {
      await waitMs(25);
      const isVisible =
        popup.style.display !== 'none' && popup.getAttribute('aria-hidden') !== 'true';
      if (isVisible) {
        option = findOptionNode(popup, value);
        if (option) break;
      }
      // Re-try trigger once if Google Forms ignored the first click during restore
      if (attempt === 10 && !isVisible && listbox.getAttribute('aria-expanded') !== 'true') {
        simulateRealClick(trigger);
      }
    }
  } else {
    // Fallback only for simplified non-Google markup without V68bde
    await waitMs(25);
    option = findOptionNode(listbox, value);
  }

  if (!option) {
    if (listbox.getAttribute('aria-expanded') === 'true') {
      closeOpenDropdown(listbox);
    }
    return false;
  }

  // Brief visible spotlight on the target option when animating so the selection reads clearly
  if (animate && !prefersReducedMotion(listbox.ownerDocument)) {
    const prevBg = option.style.backgroundColor;
    option.style.transition = 'background-color 140ms ease';
    option.style.backgroundColor = '#dff2e7';
    await waitMs(240);
    option.style.backgroundColor = prevBg;
  }

  simulateRealClick(option);

  // Wait for Google Forms Wiz to apply the selection & close the popup
  for (let check = 0; check < 14; check++) {
    await waitMs(25);
    const updated = readCurrentValue(question);
    if (updated === value || (updated.length > 0 && normalizeText(updated) === normalizeText(value))) {
      return true;
    }
  }

  // Ensure popup isn't left dangling if click didn't take
  if (listbox.getAttribute('aria-expanded') === 'true') {
    closeOpenDropdown(listbox);
  }
  return false;
}

async function toggleAriaChoice(el: HTMLElement): Promise<boolean> {
  if (el.getAttribute('aria-checked') === 'true') return true;
  const win = el.ownerDocument.defaultView;

  simulateRealClick(el);
  await waitFrame(win);
  if (el.getAttribute('aria-checked') === 'true') return true;

  const label = findEnclosingOrForLabel(el);
  if (label && label !== el) {
    simulateRealClick(label);
    await waitFrame(win);
    if (el.getAttribute('aria-checked') === 'true') return true;
  }

  await waitFrame(win);
  return el.getAttribute('aria-checked') === 'true';
}

async function fillRadio(question: ParsedQuestion, value: string): Promise<boolean> {
  const radios = question.element.querySelectorAll<HTMLElement>('[role="radio"]');
  const targetNorm = normalizeText(value);
  for (const radio of radios) {
    const dv = radio.getAttribute('data-value') ?? radio.getAttribute('aria-label') ?? '';
    if (dv && (dv === value || normalizeText(dv) === targetNorm)) {
      return toggleAriaChoice(radio);
    }
  }
  return false;
}

async function fillCheckbox(question: ParsedQuestion, value: string): Promise<boolean> {
  const boxes = question.element.querySelectorAll<HTMLElement>('[role="checkbox"]');
  const targetNorm = normalizeText(value);
  for (const box of boxes) {
    const rawLabel =
      box.getAttribute('data-answer-value') ??
      box.getAttribute('data-value') ??
      box.getAttribute('aria-label') ??
      findEnclosingOrForLabel(box)?.textContent ??
      '';
    if (rawLabel && normalizeText(rawLabel) === targetNorm) {
      return toggleAriaChoice(box);
    }
  }
  return false;
}

export async function applyValueToQuestion(
  question: ParsedQuestion,
  value: string,
  context: { activeAccountEmail: string | null; settings: Settings; animate?: boolean }
): Promise<boolean> {
  const control = question.control;
  if (!control) return false;

  switch (question.type) {
    case 'emailCheckbox': {
      if (!context.settings.autoCheckIiitsEmailCheckbox) return false;
      if (!isCollegeAccountEmail(context.activeAccountEmail, context.settings.collegeEmailDomain)) {
        return false;
      }
      return toggleAriaChoice(control);
    }
    case 'emailInput':
    case 'shortText':
    case 'paragraph':
    case 'date': {
      const input = control as HTMLInputElement | HTMLTextAreaElement;
      if (input.value.trim() === value.trim()) return true;
      await setNativeValueAnimated(input, value, Boolean(context.animate));
      return input.value.trim() === value.trim();
    }
    case 'radio':
      return fillRadio(question, value);
    case 'dropdown':
      return fillDropdown(question, value, Boolean(context.animate));
    case 'checkbox':
      return fillCheckbox(question, value);
    default:
      return false;
  }
}
