import type { FillReport } from '../core/types';
import { getExtApi, loadConfig, saveConfig } from './storage';

const accountBadge = document.getElementById('accountBadge')!;
const autoFillToggle = document.getElementById('autoFillToggle') as HTMLInputElement;
const countFilled = document.getElementById('countFilled')!;
const countSuggest = document.getElementById('countSuggest')!;
const countUploads = document.getElementById('countUploads')!;
const countSkipped = document.getElementById('countSkipped')!;
const refillBtn = document.getElementById('refillBtn') as HTMLButtonElement;
const resetPageBtn = document.getElementById('resetPageBtn') as HTMLButtonElement;
const refillHint = document.getElementById('refillHint')!;
const optionsBtn = document.getElementById('optionsBtn') as HTMLButtonElement;
const statusNote = document.getElementById('statusNote')!;

let activeTabId: number | null = null;

function renderReport(report: FillReport): void {
  countFilled.textContent = String(report.autoFilled);
  countSuggest.textContent = String(report.suggestions);
  countUploads.textContent = String(report.uploads);
  countSkipped.textContent = String(report.skipped);

  accountBadge.className = 'status';
  if (report.isCollegeAccount) {
    accountBadge.classList.add('college');
    accountBadge.textContent = 'College account';
  } else if (report.activeAccountEmail) {
    accountBadge.classList.add('personal');
    accountBadge.textContent = 'Other account';
  } else {
    accountBadge.textContent = 'Form open';
  }

  const resetCount = report.resettable ?? report.autoFilled;
  resetPageBtn.disabled = resetCount === 0;
  resetPageBtn.textContent =
    resetCount > 0
      ? `Reset ${resetCount} filled field${resetCount === 1 ? '' : 's'}`
      : 'Reset filled fields';
}

async function init(): Promise<void> {
  const api = getExtApi();
  const cfg = await loadConfig();
  autoFillToggle.checked = cfg.settings.autoFillEnabled;

  const hasProfile = Object.values(cfg.profile).some((v) => v && v.trim().length > 0);
  if (!hasProfile) {
    statusNote.textContent = 'No profile details saved yet. Open Profile and settings to add them.';
  }

  const tabs = await api.tabs.query({ active: true, currentWindow: true });
  const tab = tabs[0];
  const isGForm = Boolean(tab?.id && tab.url?.includes('docs.google.com/forms/'));
  if (!isGForm || tab.id === undefined) {
    refillBtn.disabled = true;
    resetPageBtn.disabled = true;
    refillHint.textContent = 'Open a Google Form to use these buttons.';
    accountBadge.textContent = 'Not a Google Form';
    return;
  }

  activeTabId = tab.id;
  try {
    const res = (await api.tabs.sendMessage(activeTabId, { type: 'GET_REPORT' })) as {
      report: FillReport;
      autoFillEnabled: boolean;
    };
    if (res?.report) renderReport(res.report);
    if (typeof res?.autoFillEnabled === 'boolean') {
      autoFillToggle.checked = res.autoFillEnabled;
    }
    refillBtn.disabled = false;
  } catch {
    accountBadge.textContent = 'Reload needed';
    refillBtn.disabled = true;
    resetPageBtn.disabled = true;
    refillHint.textContent = 'Reload this Google Form tab to connect.';
  }
}

autoFillToggle.addEventListener('change', async () => {
  const enabled = autoFillToggle.checked;
  if (activeTabId !== null) {
    try {
      const res = (await getExtApi().tabs.sendMessage(activeTabId, {
        type: 'SET_AUTOFILL',
        enabled,
      })) as { report: FillReport };
      if (res?.report) renderReport(res.report);
      return;
    } catch {
      // Fallback to direct storage write
    }
  }
  const cfg = await loadConfig();
  await saveConfig({ ...cfg, settings: { ...cfg.settings, autoFillEnabled: enabled } });
});

refillBtn.addEventListener('click', async () => {
  if (activeTabId === null) return;
  refillBtn.disabled = true;
  const originalLabel = refillBtn.textContent;
  refillBtn.textContent = 'Filling…';
  statusNote.textContent = '';
  try {
    const res = (await getExtApi().tabs.sendMessage(activeTabId, { type: 'REFILL' })) as {
      report: FillReport;
    };
    if (res?.report) renderReport(res.report);
    statusNote.textContent = res?.report
      ? `Filled ${res.report.autoFilled} field${res.report.autoFilled === 1 ? '' : 's'}.`
      : 'Finished refilling.';
  } catch {
    statusNote.textContent = 'Could not reach the form tab. Reload it and try again.';
  } finally {
    refillBtn.textContent = originalLabel;
    refillBtn.disabled = false;
  }
});

resetPageBtn.addEventListener('click', async () => {
  if (activeTabId === null) return;
  resetPageBtn.disabled = true;
  refillBtn.disabled = true;
  resetPageBtn.textContent = 'Resetting…';
  statusNote.textContent = '';
  try {
    const res = (await getExtApi().tabs.sendMessage(activeTabId, { type: 'RESET_PAGE' })) as {
      report: FillReport;
    };
    if (res?.report) renderReport(res.report);
    statusNote.textContent = 'Cleared auto-filled fields on this page.';
  } catch {
    statusNote.textContent = 'Could not reach the form tab. Reload it and try again.';
    resetPageBtn.disabled = false;
  } finally {
    refillBtn.disabled = false;
  }
});

optionsBtn.addEventListener('click', () => {
  void getExtApi().runtime.openOptionsPage();
});

void init();
