import {
  DEFAULT_CONFIG,
  DEFAULT_SETTINGS,
  type CustomAliasRule,
  type Profile,
  type ProfileFieldKey,
  type StoredConfig,
} from '../core/types';

export interface ExtensionApi {
  storage: {
    local: {
      get: (keys?: string | string[] | null) => Promise<Record<string, unknown>>;
      set: (items: Record<string, unknown>) => Promise<void>;
      clear: () => Promise<void>;
    };
    onChanged: {
      addListener: (cb: (changes: Record<string, unknown>, areaName: string) => void) => void;
    };
  };
  runtime: {
    onMessage: {
      addListener: (
        cb: (message: unknown, sender: unknown, sendResponse: (res: unknown) => void) => boolean | void
      ) => void;
    };
    openOptionsPage: () => Promise<void> | void;
  };
  tabs: {
    query: (queryInfo: { active: boolean; currentWindow: boolean }) => Promise<Array<{ id?: number; url?: string }>>;
    sendMessage: (tabId: number, message: unknown) => Promise<unknown>;
  };
}

export function getExtApi(): ExtensionApi {
  const g = globalThis as unknown as { browser?: ExtensionApi; chrome?: ExtensionApi };
  if (g.browser) return g.browser;
  if (g.chrome) return g.chrome;
  throw new Error('Browser extension API unavailable');
}

const STORAGE_KEY = 'gformAutofillConfig';

export async function loadConfig(): Promise<StoredConfig> {
  const api = getExtApi();
  const data = await api.storage.local.get(STORAGE_KEY);
  const raw = data[STORAGE_KEY] as Partial<StoredConfig> | undefined;
  if (!raw || typeof raw !== 'object') {
    return {
      profile: { ...DEFAULT_CONFIG.profile },
      settings: { ...DEFAULT_SETTINGS },
      customAliases: [],
    };
  }
  return {
    profile: raw.profile && typeof raw.profile === 'object' ? (raw.profile as Profile) : {},
    settings: {
      ...DEFAULT_SETTINGS,
      ...(raw.settings && typeof raw.settings === 'object' ? raw.settings : {}),
    },
    customAliases: Array.isArray(raw.customAliases)
      ? raw.customAliases.filter(
          (a): a is CustomAliasRule =>
            Boolean(a) &&
            typeof a.normalizedTitle === 'string' &&
            typeof a.fieldKey === 'string'
        )
      : [],
  };
}

export async function saveConfig(config: StoredConfig): Promise<void> {
  const api = getExtApi();
  await api.storage.local.set({ [STORAGE_KEY]: config });
}

export async function addCustomAlias(normalizedTitle: string, fieldKey: ProfileFieldKey): Promise<void> {
  const cfg = await loadConfig();
  const filtered = cfg.customAliases.filter((a) => a.normalizedTitle !== normalizedTitle);
  filtered.push({ normalizedTitle, fieldKey });
  await saveConfig({ ...cfg, customAliases: filtered });
}

export async function resetConfig(): Promise<void> {
  const api = getExtApi();
  await api.storage.local.clear();
}

export function isStoredConfig(value: unknown): value is StoredConfig {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    (v.profile === undefined || (typeof v.profile === 'object' && v.profile !== null)) &&
    (v.settings === undefined || (typeof v.settings === 'object' && v.settings !== null)) &&
    (v.customAliases === undefined || Array.isArray(v.customAliases))
  );
}
