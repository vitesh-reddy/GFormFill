import { applyValueToQuestion, clearQuestionValue, readCurrentValue } from './filler';
import { isCollegeAccountEmail, resolveValueForMatch } from './formatters';
import { matchAllQuestions } from './matcher';
import { normalizeText } from './normalize';
import { extractActiveAccountEmail, hasFormDraftResponse, parseQuestions } from './parser';
import {
  buildClearChips,
  buildUncertainChips,
  clearCardUI,
  renderFilledBar,
  renderFillingBar,
  renderSuggestionBar,
  setCardActiveWash,
  setCardState,
  watchUserEdits,
  type QuestionTracker,
} from './suggestions';
import type {
  FillReport,
  ProfileFieldKey,
  StoredConfig,
  SuggestionChip,
} from './types';

export interface RunnerOptions {
  root?: Document | HTMLElement;
  config: StoredConfig;
  onSaveAlias?: (normalizedTitle: string, fieldKey: ProfileFieldKey) => void | Promise<void>;
  observe?: boolean;
  /** Smooth sequential fill pacing + live bottom-right status pill (enabled in browser, off in tests). */
  animate?: boolean;
}

export interface RunnerHandle {
  run: (options?: { force?: boolean }) => Promise<FillReport>;
  refill: () => Promise<FillReport>;
  resetPage: () => Promise<FillReport>;
  updateConfig: (config: StoredConfig) => void;
  getReport: () => FillReport;
  destroy: () => void;
}

const STATUS_CSS =
  '.pill{display:inline-flex;align-items:center;gap:8px;padding:7px 11px;border-radius:6px;' +
  'font:600 12px/1.2 "Segoe UI",system-ui,-apple-system,sans-serif;' +
  'background:#1a1f24;color:#f6f4ef;border:1px solid #343c44;' +
  'box-shadow:0 6px 18px rgba(0,0,0,0.18);pointer-events:auto;transition:opacity 220ms ease,transform 220ms ease;}' +
  '.dot{width:7px;height:7px;border-radius:999px;background:#4bb57f;flex:none;}' +
  '.pill.working .dot{animation:gf-p 700ms ease-in-out infinite alternate;}' +
  'button{font:inherit;font-size:11.5px;font-weight:600;cursor:pointer;border-radius:4px;padding:3px 8px;border:1px solid #4a5560;background:#262d34;color:#eceae4;}' +
  'button:hover{background:#343d47;border-color:#687482;}' +
  'button:focus-visible{outline:2px solid #4bb57f;outline-offset:1px;}' +
  'button.x{border:none;background:transparent;color:#a6a9b0;padding:1px 4px;font-size:14px;line-height:1;}' +
  'button.x:hover{color:#ffffff;background:#343d47;}' +
  '@keyframes gf-p{from{opacity:.45;transform:scale(.85);}to{opacity:1;transform:scale(1.1);}}' +
  '@media (prefers-reduced-motion:reduce){.pill,.pill.working .dot{animation:none;transition:none;}}';

export function createRunner(options: RunnerOptions): RunnerHandle {
  const root = options.root ?? document;
  let config = options.config;
  const trackers = new WeakMap<HTMLElement, QuestionTracker>();
  const activeTrackers: QuestionTracker[] = [];
  let pageObserver: MutationObserver | null = null;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let statusHost: HTMLElement | null = null;
  let statusHideTimer: ReturnType<typeof setTimeout> | null = null;
  let isRunning = false;
  let pendingRescan = false;
  let didInitialDraftWait = false;
  const attemptedSkipIds = new WeakSet<HTMLElement>();

  const shouldAnimate = (): boolean => {
    if (!options.animate) return false;
    const isDoc = root.nodeType === 9;
    const win = isDoc ? (root as Document).defaultView : (root as HTMLElement).ownerDocument.defaultView;
    try {
      return !win?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    } catch {
      return true;
    }
  };

  function hideLiveStatus(): void {
    if (statusHideTimer) {
      clearTimeout(statusHideTimer);
      statusHideTimer = null;
    }
    statusHost?.remove();
    statusHost = null;
  }

  function showLiveStatus(
    text: string,
    opts: { working?: boolean; showReset?: boolean; autoHideMs?: number } = {}
  ): void {
    if (!options.animate) return;
    const doc = root.nodeType === 9 ? (root as Document) : (root as HTMLElement).ownerDocument;
    if (!doc.body) return;
    if (statusHideTimer) {
      clearTimeout(statusHideTimer);
      statusHideTimer = null;
    }
    if (!statusHost || !statusHost.isConnected) {
      statusHost = doc.createElement('div');
      statusHost.setAttribute('data-gf-ui', 'status');
      statusHost.style.cssText =
        'position:fixed;right:20px;bottom:20px;z-index:2147483647;pointer-events:none;';
      const sr = statusHost.attachShadow ? statusHost.attachShadow({ mode: 'open' }) : statusHost;
      const style = doc.createElement('style');
      style.textContent = STATUS_CSS;
      sr.appendChild(style);
      const pill = doc.createElement('div');
      pill.className = 'pill';
      sr.appendChild(pill);
      doc.body.appendChild(statusHost);
    }

    const sr = statusHost.shadowRoot ?? statusHost;
    const pill = sr.querySelector<HTMLElement>('.pill')!;
    pill.className = opts.working ? 'pill working' : 'pill';
    pill.innerHTML = '';

    const dot = doc.createElement('span');
    dot.className = 'dot';
    dot.setAttribute('aria-hidden', 'true');
    const msg = doc.createElement('span');
    msg.textContent = text;
    pill.append(dot, msg);

    if (opts.showReset) {
      const resetAll = doc.createElement('button');
      resetAll.type = 'button';
      resetAll.textContent = 'Reset page';
      resetAll.addEventListener('mousedown', (e) => e.preventDefault());
      resetAll.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        void resetPage();
      });
      pill.appendChild(resetAll);
    }

    if (!opts.working) {
      const closeBtn = doc.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'x';
      closeBtn.setAttribute('aria-label', 'Hide status');
      closeBtn.textContent = '×';
      closeBtn.addEventListener('mousedown', (e) => e.preventDefault());
      closeBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        hideLiveStatus();
      });
      pill.appendChild(closeBtn);
    }

    if (opts.autoHideMs) {
      statusHideTimer = setTimeout(hideLiveStatus, opts.autoHideMs);
    }
  }

  function isTrackerResettable(tracker: QuestionTracker): boolean {
    if (!tracker.question.element.isConnected) return false;
    if (tracker.state === 'auto-filled') return true;
    // Also include draft-restored/pre-existing fields whose live value matches the user's profile
    // (manual non-profile answers like "Query *" or custom overrides stay untouched).
    if (
      tracker.state === 'manual' &&
      tracker.match.action === 'auto-fill' &&
      tracker.match.top &&
      tracker.question.type !== 'emailCheckbox'
    ) {
      const current = readCurrentValue(tracker.question);
      if (!current) return false;
      const resolved = resolveValueForMatch(
        tracker.match.top.matchKey,
        tracker.question,
        config.profile,
        config.settings
      );
      if (!resolved) return false;
      return current === resolved.value || normalizeText(current) === normalizeText(resolved.value);
    }
    return false;
  }

  function refreshCornerBar(elapsedSecs?: string): void {
    if (!options.animate) return;
    const count = activeTrackers.filter(
      (t) => t.question.element.isConnected && t.state === 'auto-filled'
    ).length;
    const resettable = activeTrackers.filter(isTrackerResettable).length;
    if (count === 0 && resettable === 0) {
      hideLiveStatus();
      return;
    }
    const base =
      count > 0
        ? count === 1
          ? 'Filled 1 field'
          : `Filled ${count} fields`
        : resettable === 1
          ? '1 matching field on page'
          : `${resettable} matching fields on page`;
    const text = elapsedSecs && count > 0 ? `${base} in ${elapsedSecs}s` : base;
    showLiveStatus(text, { showReset: resettable > 0 });
  }

  function markAutoFilled(tracker: QuestionTracker): void {
    tracker.state = 'auto-filled';
    setCardState(tracker.question, 'auto-filled');
    renderFilledBar(tracker, () => {
      void resetSingleField(tracker);
    });
  }

  async function resetSingleField(tracker: QuestionTracker): Promise<void> {
    if (!tracker.lastFilledValue && tracker.match.top) {
      const cur = readCurrentValue(tracker.question);
      if (cur) tracker.lastFilledValue = cur;
      const resolved = resolveValueForMatch(
        tracker.match.top.matchKey,
        tracker.question,
        config.profile,
        config.settings
      );
      if (resolved?.fieldKey) tracker.lastFieldKey = resolved.fieldKey;
    }
    tracker.programmatic = true;
    let ok = false;
    try {
      ok = await clearQuestionValue(tracker.question);
    } finally {
      tracker.programmatic = false;
    }
    if (ok) {
      showClearedSuggestions(tracker);
    } else if (options.animate) {
      showLiveStatus(`Could not clear ${tracker.question.title}`, { autoHideMs: 2800 });
    }
    refreshCornerBar();
  }

  async function resetPage(): Promise<FillReport> {
    const targets = activeTrackers.filter(isTrackerResettable);
    let clearedCount = 0;
    let failedCount = 0;
    for (const tracker of targets) {
      if (!tracker.lastFilledValue && tracker.match.top) {
        const cur = readCurrentValue(tracker.question);
        if (cur) tracker.lastFilledValue = cur;
        const resolved = resolveValueForMatch(
          tracker.match.top.matchKey,
          tracker.question,
          config.profile,
          config.settings
        );
        if (resolved?.fieldKey) tracker.lastFieldKey = resolved.fieldKey;
      }
      tracker.programmatic = true;
      let ok = false;
      try {
        ok = await clearQuestionValue(tracker.question);
      } finally {
        tracker.programmatic = false;
      }
      if (ok) {
        showClearedSuggestions(tracker);
        clearedCount++;
      } else {
        failedCount++;
      }
    }
    const report = rebuildReport();
    if (options.animate) {
      if (clearedCount > 0 && failedCount === 0) {
        showLiveStatus(
          clearedCount === 1
            ? 'Reset 1 field'
            : `Reset ${clearedCount} fields`,
          { autoHideMs: 2600 }
        );
      } else if (failedCount > 0) {
        showLiveStatus(
          `Reset ${clearedCount}, could not clear ${failedCount}`,
          { autoHideMs: 3600 }
        );
      } else {
        hideLiveStatus();
      }
    }
    return report;
  }

  async function applyChip(tracker: QuestionTracker, chip: SuggestionChip, isPin: boolean): Promise<void> {
    const activeAccountEmail = extractActiveAccountEmail(root);
    const animate = shouldAnimate();
    // Keep the inline slot occupied with "Filling…" so there is zero layout jump during animation
    if (animate) {
      setCardActiveWash(tracker.question, true);
      renderFillingBar(tracker);
      await new Promise((r) => setTimeout(r, 150));
    } else {
      clearCardUI(tracker);
    }

    tracker.programmatic = true;
    let ok = false;
    try {
      ok = await applyValueToQuestion(tracker.question, chip.value, {
        activeAccountEmail,
        settings: config.settings,
        animate,
      });
    } finally {
      tracker.programmatic = false;
    }

    if (!ok) {
      if (animate) setCardActiveWash(tracker.question, false);
      showClearedSuggestions(tracker);
      rebuildReport();
      refreshCornerBar();
      return;
    }

    if (tracker.question.type !== 'emailCheckbox') {
      tracker.lastFilledValue = chip.value;
    }
    if (chip.fieldKey) tracker.lastFieldKey = chip.fieldKey;

    if (isPin && chip.fieldKey && chip.pinTitle) {
      const exists = config.customAliases.some((a) => a.normalizedTitle === chip.pinTitle);
      if (!exists) {
        config = {
          ...config,
          customAliases: [
            ...config.customAliases,
            { normalizedTitle: chip.pinTitle, fieldKey: chip.fieldKey },
          ],
        };
      }
      await options.onSaveAlias?.(chip.pinTitle, chip.fieldKey);
    }

    markAutoFilled(tracker);
    if (animate) {
      await new Promise((r) => setTimeout(r, 180));
      setCardActiveWash(tracker.question, false);
    }
    rebuildReport();
    refreshCornerBar();
  }

  function showClearedSuggestions(tracker: QuestionTracker): void {
    tracker.state = 'cleared-by-user';
    setCardState(tracker.question, 'cleared-by-user');
    if (!config.settings.showSuggestionsOnClear) {
      clearCardUI(tracker);
      rebuildReport();
      return;
    }
    // For uncertain fields that were manually entered and cleared, show ranked candidates with Always pin
    if (tracker.match.action === 'uncertain') {
      showUncertainSuggestions(tracker);
      tracker.state = 'cleared-by-user';
      setCardState(tracker.question, 'cleared-by-user');
      rebuildReport();
      return;
    }
    const chips = buildClearChips(tracker, config.profile, config.settings);
    if (chips.length === 0) {
      clearCardUI(tracker);
      rebuildReport();
      return;
    }
    renderSuggestionBar(tracker, {
      mode: 'cleared',
      chips,
      onPick: (chip) => void applyChip(tracker, chip, false),
      onDismiss: () => {
        tracker.state = 'dismissed';
        clearCardUI(tracker);
        setCardState(tracker.question, 'dismissed');
        rebuildReport();
      },
    });
    rebuildReport();
  }

  function showUncertainSuggestions(tracker: QuestionTracker): void {
    tracker.state = 'uncertain';
    if (!config.settings.showSuggestionsOnUncertain) {
      clearCardUI(tracker);
      setCardState(tracker.question, 'uncertain');
      rebuildReport();
      return;
    }
    const chips = buildUncertainChips(tracker.match, config.profile, config.settings);
    if (chips.length === 0) {
      clearCardUI(tracker);
      setCardState(tracker.question, 'skipped');
      tracker.state = 'skipped';
      rebuildReport();
      return;
    }
    setCardState(tracker.question, 'uncertain');
    renderSuggestionBar(tracker, {
      mode: 'uncertain',
      chips,
      onPick: (chip) => void applyChip(tracker, chip, false),
      onPin: options.onSaveAlias ? (chip) => void applyChip(tracker, chip, true) : undefined,
      onDismiss: () => {
        tracker.state = 'dismissed';
        clearCardUI(tracker);
        setCardState(tracker.question, 'dismissed');
        rebuildReport();
      },
    });
  }

  function rebuildReport(): FillReport {
    const activeAccountEmail = extractActiveAccountEmail(root);
    const isCollegeAccount = isCollegeAccountEmail(
      activeAccountEmail,
      config.settings.collegeEmailDomain
    );
    let autoFilled = 0;
    let resettable = 0;
    let suggestions = 0;
    let uploads = 0;
    let skipped = 0;
    const items: FillReport['items'] = [];

    for (const t of activeTrackers) {
      if (!t.question.element.isConnected) continue;
      if (t.state === 'auto-filled') autoFilled++;
      else if (t.state === 'uncertain' || t.state === 'cleared-by-user') suggestions++;
      else if (t.state === 'upload-reminder') uploads++;
      else if (t.state === 'skipped') skipped++;
      if (isTrackerResettable(t)) resettable++;
      items.push({
        title: t.question.title,
        state: t.state,
        matchKey: t.match.top?.matchKey,
        score: t.match.top?.score,
      });
    }

    lastReport = {
      activeAccountEmail,
      isCollegeAccount,
      autoFilled,
      resettable,
      suggestions,
      uploads,
      skipped,
      items,
    };
    return lastReport;
  }

  let lastReport: FillReport = {
    activeAccountEmail: null,
    isCollegeAccount: false,
    autoFilled: 0,
    resettable: 0,
    suggestions: 0,
    uploads: 0,
    skipped: 0,
    items: [],
  };

  async function run(opts?: { force?: boolean }): Promise<FillReport> {
    const force = Boolean(opts?.force);
    if (isRunning) {
      if (force) pendingRescan = true;
      return lastReport;
    }
    isRunning = true;
    try {
      if (!force && !didInitialDraftWait && options.observe && hasFormDraftResponse(root)) {
        didInitialDraftWait = true;
        await new Promise((r) => setTimeout(r, 450));
      }

      const activeAccountEmail = extractActiveAccountEmail(root);
      const isCollegeAccount = isCollegeAccountEmail(
        activeAccountEmail,
        config.settings.collegeEmailDomain
      );

      const questions = parseQuestions(root);
      const matches = matchAllQuestions(questions, config.customAliases);

      const animate = shouldAnimate();
      const totalToFill = matches.filter(
        (m) =>
          m.action === 'auto-fill' &&
          m.top &&
          m.question.type !== 'emailCheckbox' &&
          (force || (!m.question.hasSavedValue && !readCurrentValue(m.question))) &&
          Boolean(resolveValueForMatch(m.top.matchKey, m.question, config.profile, config.settings)) &&
          (config.settings.autoFillEnabled || force)
      ).length;
      let filledStep = 0;
      const runStartedAt = Date.now();

      for (const match of matches) {
        const el = match.question.element;
        let tracker = trackers.get(el);

        if (tracker && !force) {
          if (
            tracker.state === 'manual' ||
            tracker.state === 'cleared-by-user' ||
            tracker.state === 'dismissed' ||
            tracker.state === 'auto-filled' ||
            attemptedSkipIds.has(el)
          ) {
            continue;
          }
        }
        if (force) {
          attemptedSkipIds.delete(el);
        }

        if (!tracker) {
          tracker = {
            question: match.question,
            match,
            state: 'skipped',
            lastFilledValue: '',
            programmatic: false,
          };
          trackers.set(el, tracker);
          activeTrackers.push(tracker);
        } else {
          tracker.question = match.question;
          tracker.match = match;
          clearCardUI(tracker);
        }

        watchUserEdits(tracker, {
          onCleared: () => {
            showClearedSuggestions(tracker!);
            refreshCornerBar();
          },
          onManualEdit: () => {
            tracker!.state = 'manual';
            clearCardUI(tracker!);
            setCardState(tracker!.question, 'manual');
            rebuildReport();
            refreshCornerBar();
          },
        });

        if (match.action === 'upload-reminder') {
          tracker.state = 'upload-reminder';
          setCardState(tracker.question, 'upload-reminder');
          renderSuggestionBar(tracker, {
            mode: 'upload',
            chips: [],
            onPick: () => {},
            onDismiss: () => {},
          });
          continue;
        }

        if (match.action === 'skip' || !match.top) {
          tracker.state = 'skipped';
          setCardState(tracker.question, 'skipped');
          continue;
        }

        // Never override or nag on fields that already have a saved/drafted/existing value,
        // while remembering their draft value so if the user clears it later, Suggestions appear!
        if (
          match.question.type !== 'emailCheckbox' &&
          !force &&
          (match.question.hasSavedValue || readCurrentValue(match.question))
        ) {
          const curVal = readCurrentValue(match.question);
          if (curVal) tracker.lastFilledValue = curVal;
          if (match.top) {
            const resolved = resolveValueForMatch(
              match.top.matchKey,
              match.question,
              config.profile,
              config.settings
            );
            if (resolved?.fieldKey) tracker.lastFieldKey = resolved.fieldKey;
          }
          tracker.state = 'manual';
          setCardState(tracker.question, 'manual');
          continue;
        }

        if (match.action === 'uncertain') {
          showUncertainSuggestions(tracker);
          continue;
        }

        // Header email checkbox: ONLY check when active Google account matches college domain
        if (match.question.type === 'emailCheckbox') {
          if (!config.settings.autoFillEnabled && !force) continue;
          if (!config.settings.autoCheckIiitsEmailCheckbox || !isCollegeAccount) {
            tracker.state = 'skipped';
            setCardState(tracker.question, 'skipped');
            continue;
          }
          tracker.programmatic = true;
          let ok = false;
          try {
            ok = await applyValueToQuestion(match.question, 'checked', {
              activeAccountEmail,
              settings: config.settings,
            });
          } finally {
            tracker.programmatic = false;
          }
          if (ok) {
            tracker.lastFilledValue = activeAccountEmail ?? 'checked';
            markAutoFilled(tracker);
          } else {
            tracker.state = 'skipped';
            setCardState(tracker.question, 'skipped');
          }
          continue;
        }

        const resolved = resolveValueForMatch(
          match.top.matchKey,
          match.question,
          config.profile,
          config.settings
        );

        if (!resolved) {
          tracker.state = 'skipped';
          setCardState(tracker.question, 'skipped');
          continue;
        }

        if (!config.settings.autoFillEnabled && !force) {
          tracker.state = 'skipped';
          continue;
        }

        if (animate) {
          filledStep++;
          showLiveStatus(
            totalToFill > 0
              ? `Filling ${filledStep} of ${totalToFill}: ${match.question.title}`
              : `Filling ${match.question.title}`,
            { working: true }
          );
          try {
            match.question.element.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
          } catch {
            // Ignore scroll errors
          }
          setCardActiveWash(match.question, true);
          await new Promise((r) => setTimeout(r, 180));
        }

        tracker.programmatic = true;
        let ok = false;
        try {
          ok = await applyValueToQuestion(match.question, resolved.value, {
            activeAccountEmail,
            settings: config.settings,
            animate,
          });
        } finally {
          tracker.programmatic = false;
        }

        if (ok) {
          tracker.lastFilledValue = resolved.value;
          tracker.lastFieldKey = resolved.fieldKey;
          markAutoFilled(tracker);
          if (animate) {
            setTimeout(() => setCardActiveWash(tracker!.question, false), 340);
            await new Promise((r) => setTimeout(r, 220));
          }
        } else {
          if (animate) setCardActiveWash(tracker.question, false);
          attemptedSkipIds.add(el);
          tracker.state = 'skipped';
          setCardState(tracker.question, 'skipped');
        }
      }

      const finalReport = rebuildReport();
      if (filledStep > 0) {
        const secs = ((Date.now() - runStartedAt) / 1000).toFixed(1);
        refreshCornerBar(secs);
      } else if (finalReport.autoFilled > 0 && animate) {
        refreshCornerBar();
      }
      return finalReport;
    } finally {
      isRunning = false;
      if (pendingRescan) {
        pendingRescan = false;
        void run({ force: true });
      }
    }
  }

  function startObserver(): void {
    if (!options.observe) return;
    const isDoc = root.nodeType === 9;
    const win = isDoc ? (root as Document).defaultView : (root as HTMLElement).ownerDocument.defaultView;
    const MO = win?.MutationObserver ?? (typeof MutationObserver !== 'undefined' ? MutationObserver : null);
    if (!MO) return;

    const target = root.querySelector('#mG61Hd') ?? (isDoc ? (root as Document).body : root);
    if (!target) return;

    pageObserver = new MO((mutations) => {
      if (isRunning) return;
      const hasRelevant = mutations.some((m) => {
        if (m.type !== 'childList' || m.addedNodes.length === 0) return false;
        const t = m.target as HTMLElement | null;
        if (t?.closest?.('[jsname="V68bde"], [role="listbox"], [role="alert"], [data-gf-ui]')) {
          return false;
        }
        for (const n of m.addedNodes) {
          if (n.nodeType !== 1) continue;
          const el = n as HTMLElement;
          if (el.hasAttribute('data-gf-ui')) continue;
          if (el.matches?.('[role="listitem"], .Qr7Oae') || el.querySelector?.('[role="listitem"], [data-params]')) {
            return true;
          }
        }
        return false;
      });
      if (!hasRelevant) return;
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        void run({ force: false });
      }, 200);
    });
    pageObserver.observe(target, { childList: true, subtree: true });
  }

  startObserver();

  return {
    run,
    refill: () => run({ force: true }),
    resetPage,
    updateConfig(next: StoredConfig) {
      config = next;
    },
    getReport: () => lastReport,
    destroy() {
      pageObserver?.disconnect();
      pageObserver = null;
      if (debounceTimer) clearTimeout(debounceTimer);
      hideLiveStatus();
      for (const t of activeTrackers) {
        t.cleanup?.();
        clearCardUI(t);
        setCardActiveWash(t.question, false);
        setCardState(t.question, 'skipped');
      }
    },
  };
}
