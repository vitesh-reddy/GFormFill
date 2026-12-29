import { normalizeText } from '../core/normalize';
import { FIELD_LABELS } from '../core/schema';
import type { Profile, ProfileFieldKey, StoredConfig } from '../core/types';
import { buildBookmarkHtmlFile, buildLiteBookmarkletUri } from '../mobile/build-bookmarklet';
import { isStoredConfig, loadConfig, resetConfig, saveConfig } from './storage';

const toastEl = document.getElementById('toast')!;
const profileForm = document.getElementById('profileForm') as HTMLFormElement;
const rulesForm = document.getElementById('rulesForm') as HTMLFormElement;
const profileDirtyEl = document.getElementById('profileDirty')!;
const rulesDirtyEl = document.getElementById('rulesDirty')!;
const addAliasForm = document.getElementById('addAliasForm') as HTMLFormElement;
const aliasTitleInput = document.getElementById('aliasTitleInput') as HTMLInputElement;
const aliasFieldSelect = document.getElementById('aliasFieldSelect') as HTMLSelectElement;
const aliasTable = document.getElementById('aliasTable')!;
const aliasEmpty = document.getElementById('aliasEmpty')!;
const aliasTableBody = document.getElementById('aliasTableBody')!;
const exportBtn = document.getElementById('exportBtn')!;
const importInput = document.getElementById('importInput') as HTMLInputElement;
const bookmarkNameInput = document.getElementById('bookmarkNameInput') as HTMLInputElement;
const copyBookmarkletBtn = document.getElementById('copyBookmarkletBtn') as HTMLButtonElement;
const downloadBookmarkBtn = document.getElementById('downloadBookmarkBtn') as HTMLButtonElement;
const bookmarkletMeta = document.getElementById('bookmarkletMeta')!;
const resetBtn = document.getElementById('resetBtn') as HTMLButtonElement;
const resetConfirm = document.getElementById('resetConfirm')!;
const cancelResetBtn = document.getElementById('cancelResetBtn')!;
const confirmResetBtn = document.getElementById('confirmResetBtn')!;

let currentConfig: StoredConfig;
let cachedCoreScript: string | null = null;
let toastTimer: ReturnType<typeof setTimeout> | null = null;

async function getCoreScript(): Promise<string> {
  if (cachedCoreScript !== null) return cachedCoreScript;
  const res = await fetch('bookmarklet-lite.js');
  if (!res.ok) throw new Error('Could not load bookmarklet core');
  cachedCoreScript = await res.text();
  return cachedCoreScript;
}

async function refreshBookmarkletMeta(): Promise<void> {
  try {
    const core = await getCoreScript();
    const uri = buildLiteBookmarkletUri(core, currentConfig);
    const kb = (uri.length / 1024).toFixed(1);
    bookmarkletMeta.textContent =
      uri.length <= 5000
        ? `Current bookmarklet size: ${kb} KB (fits Chrome Android's 5,000-char bookmark limit).`
        : `Current bookmarklet size: ${kb} KB — exceeds Chrome Android's ~5,000-char bookmark URL limit (${uri.length} chars).`;
    copyBookmarkletBtn.disabled = false;
    downloadBookmarkBtn.disabled = false;
  } catch {
    bookmarkletMeta.textContent = 'Could not load mobile bookmarklet engine. Reload the extension and try again.';
    copyBookmarkletBtn.disabled = true;
    downloadBookmarkBtn.disabled = true;
  }
}

function showToast(msg: string, isError = false): void {
  toastEl.textContent = msg;
  toastEl.className = isError ? 'toast show error' : 'toast show';
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.className = 'toast';
  }, 2600);
}

// Left-rail navigation tabs
for (const btn of document.querySelectorAll<HTMLButtonElement>('.nav-item')) {
  btn.addEventListener('click', () => {
    for (const t of document.querySelectorAll('.nav-item')) {
      t.classList.remove('active');
      t.setAttribute('aria-selected', 'false');
    }
    for (const p of document.querySelectorAll('.panel')) p.classList.remove('active');
    btn.classList.add('active');
    btn.setAttribute('aria-selected', 'true');
    document.getElementById(`tab-${btn.dataset.tab}`)?.classList.add('active');
    resetConfirm.hidden = true;
    resetBtn.disabled = false;
  });
}

// Unsaved-changes awareness
profileForm.addEventListener('input', () => {
  profileDirtyEl.hidden = false;
});
profileForm.addEventListener('change', () => {
  profileDirtyEl.hidden = false;
});
rulesForm.addEventListener('input', () => {
  rulesDirtyEl.hidden = false;
});
rulesForm.addEventListener('change', () => {
  rulesDirtyEl.hidden = false;
});

function populateAliasSelect(): void {
  aliasFieldSelect.innerHTML = '';
  for (const [key, label] of Object.entries(FIELD_LABELS) as Array<[ProfileFieldKey, string]>) {
    const opt = document.createElement('option');
    opt.value = key;
    opt.textContent = label;
    aliasFieldSelect.appendChild(opt);
  }
}

function fillForms(cfg: StoredConfig): void {
  for (const el of Array.from(profileForm.elements)) {
    const input = el as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
    if (!input.name) continue;
    input.value = cfg.profile[input.name as ProfileFieldKey] ?? '';
  }

  for (const el of Array.from(rulesForm.elements)) {
    const input = el as HTMLInputElement | HTMLSelectElement;
    if (!input.name) continue;
    const key = input.name as keyof StoredConfig['settings'];
    if (input instanceof HTMLInputElement && input.type === 'checkbox') {
      input.checked = Boolean(cfg.settings[key]);
    } else {
      input.value = String(cfg.settings[key] ?? '');
    }
  }

  profileDirtyEl.hidden = true;
  rulesDirtyEl.hidden = true;
  renderAliases(cfg);
}

function renderAliases(cfg: StoredConfig): void {
  aliasTableBody.innerHTML = '';
  if (cfg.customAliases.length === 0) {
    aliasTable.hidden = true;
    aliasEmpty.hidden = false;
    return;
  }
  aliasTable.hidden = false;
  aliasEmpty.hidden = true;

  for (const rule of cfg.customAliases) {
    const tr = document.createElement('tr');
    const tdTitle = document.createElement('td');
    tdTitle.textContent = rule.normalizedTitle;

    const tdKey = document.createElement('td');
    tdKey.textContent = FIELD_LABELS[rule.fieldKey] ?? rule.fieldKey;

    const tdAct = document.createElement('td');
    tdAct.className = 'col-action';
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'sm danger';
    del.textContent = 'Delete';
    del.setAttribute('aria-label', `Delete alias ${rule.normalizedTitle}`);
    del.addEventListener('click', async () => {
      currentConfig = {
        ...currentConfig,
        customAliases: currentConfig.customAliases.filter(
          (a) => a.normalizedTitle !== rule.normalizedTitle
        ),
      };
      await saveConfig(currentConfig);
      renderAliases(currentConfig);
      void refreshBookmarkletMeta();
      showToast('Alias deleted');
    });
    tdAct.appendChild(del);

    tr.append(tdTitle, tdKey, tdAct);
    aliasTableBody.appendChild(tr);
  }
}

profileForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const nextProfile: Profile = {};
  for (const el of Array.from(profileForm.elements)) {
    const input = el as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
    if (!input.name) continue;
    const val = input.value.trim();
    if (val) nextProfile[input.name as ProfileFieldKey] = val;
  }
  currentConfig = { ...currentConfig, profile: nextProfile };
  await saveConfig(currentConfig);
  profileDirtyEl.hidden = true;
  void refreshBookmarkletMeta();
  showToast('Profile saved');
});

rulesForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(rulesForm);
  const nextSettings: StoredConfig['settings'] = {
    autoFillEnabled: Boolean(fd.get('autoFillEnabled')),
    autoCheckIiitsEmailCheckbox: Boolean(fd.get('autoCheckIiitsEmailCheckbox')),
    collegeEmailDomain: String(fd.get('collegeEmailDomain') || 'iiits.in')
      .trim()
      .replace(/^@/, '')
      .toLowerCase(),
    defaultEmailKey:
      fd.get('defaultEmailKey') === 'personalEmail' ? 'personalEmail' : 'collegeEmail',
    defaultScoreScale: fd.get('defaultScoreScale') === 'percent' ? 'percent' : 'cgpa',
    fillNaWhenAsked: Boolean(fd.get('fillNaWhenAsked')),
    showSuggestionsOnClear: Boolean(fd.get('showSuggestionsOnClear')),
    showSuggestionsOnUncertain: Boolean(fd.get('showSuggestionsOnUncertain')),
  };
  currentConfig = { ...currentConfig, settings: nextSettings };
  await saveConfig(currentConfig);
  rulesDirtyEl.hidden = true;
  void refreshBookmarkletMeta();
  showToast('Rules saved');
});

addAliasForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const normalizedTitle = normalizeText(aliasTitleInput.value);
  const fieldKey = aliasFieldSelect.value as ProfileFieldKey;
  if (!normalizedTitle) {
    showToast('Enter a question title to add an alias.', true);
    return;
  }
  const filtered = currentConfig.customAliases.filter((a) => a.normalizedTitle !== normalizedTitle);
  filtered.push({ normalizedTitle, fieldKey });
  currentConfig = { ...currentConfig, customAliases: filtered };
  await saveConfig(currentConfig);
  aliasTitleInput.value = '';
  renderAliases(currentConfig);
  void refreshBookmarkletMeta();
  showToast('Alias added');
});

exportBtn.addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(currentConfig, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'gform-autofill-backup.json';
  a.click();
  URL.revokeObjectURL(url);
  showToast('Backup exported');
});

copyBookmarkletBtn.addEventListener('click', async () => {
  try {
    const core = await getCoreScript();
    const uri = buildLiteBookmarkletUri(core, currentConfig);
    try {
      await navigator.clipboard.writeText(uri);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = uri;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    showToast(`Copied compact bookmarklet (${(uri.length / 1024).toFixed(1)} KB)`);
  } catch {
    showToast('Could not generate bookmarklet.', true);
  }
});

downloadBookmarkBtn.addEventListener('click', async () => {
  try {
    const core = await getCoreScript();
    const uri = buildLiteBookmarkletUri(core, currentConfig);
    const name = bookmarkNameInput.value.trim() || 'gf';
    const html = buildBookmarkHtmlFile(uri, name);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'gform-autofill-chrome-bookmark.html';
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Downloaded bookmarks file for "${name}"`);
  } catch {
    showToast('Could not generate bookmarks file.', true);
  }
});

importInput.addEventListener('change', async () => {
  const file = importInput.files?.[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text()) as unknown;
    if (!isStoredConfig(parsed)) {
      showToast('This file is not a valid GForm Autofill backup JSON.', true);
      return;
    }
    await saveConfig({
      profile: parsed.profile ?? {},
      settings: { ...currentConfig.settings, ...(parsed.settings ?? {}) },
      customAliases: parsed.customAliases ?? [],
    });
    currentConfig = await loadConfig();
    fillForms(currentConfig);
    void refreshBookmarkletMeta();
    showToast('Backup imported');
  } catch {
    showToast('Could not read JSON file. Choose a backup exported by this extension.', true);
  } finally {
    importInput.value = '';
  }
});

// Inline confirmation for destructive erase (no browser confirm() popup)
resetBtn.addEventListener('click', () => {
  resetConfirm.hidden = false;
  resetBtn.disabled = true;
});

cancelResetBtn.addEventListener('click', () => {
  resetConfirm.hidden = true;
  resetBtn.disabled = false;
  resetBtn.focus();
});

confirmResetBtn.addEventListener('click', async () => {
  await resetConfig();
  currentConfig = await loadConfig();
  fillForms(currentConfig);
  resetConfirm.hidden = true;
  resetBtn.disabled = false;
  void refreshBookmarkletMeta();
  showToast('All saved data erased');
});

async function init(): Promise<void> {
  populateAliasSelect();
  currentConfig = await loadConfig();
  fillForms(currentConfig);
  void refreshBookmarkletMeta();
}

void init();
