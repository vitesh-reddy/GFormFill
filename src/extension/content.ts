import { createRunner } from '../core/runner';
import type { ProfileFieldKey } from '../core/types';
import { addCustomAlias, getExtApi, loadConfig, saveConfig } from './storage';

type PopupMessage =
  | { type: 'GET_REPORT' }
  | { type: 'REFILL' }
  | { type: 'RESET_PAGE' }
  | { type: 'SET_AUTOFILL'; enabled: boolean };

async function boot(): Promise<void> {
  // Only run on actual form view pages
  if (!document.querySelector('#mG61Hd') && !location.pathname.includes('/forms/')) {
    return;
  }

  let config = await loadConfig();
  const runner = createRunner({
    config,
    observe: true,
    animate: true,
    onSaveAlias: async (normalizedTitle: string, fieldKey: ProfileFieldKey) => {
      await addCustomAlias(normalizedTitle, fieldKey);
    },
  });

  await runner.run({ force: false });

  const api = getExtApi();
  api.storage.onChanged.addListener((_changes, areaName) => {
    if (areaName !== 'local') return;
    void loadConfig().then((next) => {
      config = next;
      runner.updateConfig(next);
    });
  });

  api.runtime.onMessage.addListener((rawMsg, _sender, sendResponse) => {
    const msg = rawMsg as PopupMessage | null;
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'GET_REPORT') {
      sendResponse({ report: runner.getReport(), autoFillEnabled: config.settings.autoFillEnabled });
      return;
    }

    if (msg.type === 'REFILL') {
      void runner.refill().then((report) => {
        sendResponse({ report, autoFillEnabled: config.settings.autoFillEnabled });
      });
      return true;
    }

    if (msg.type === 'RESET_PAGE') {
      void runner.resetPage().then((report) => {
        sendResponse({ report, autoFillEnabled: config.settings.autoFillEnabled });
      });
      return true;
    }

    if (msg.type === 'SET_AUTOFILL') {
      const next = {
        ...config,
        settings: { ...config.settings, autoFillEnabled: msg.enabled },
      };
      config = next;
      runner.updateConfig(next);
      void saveConfig(next).then(async () => {
        const report = msg.enabled ? await runner.run({ force: false }) : runner.getReport();
        sendResponse({ report, autoFillEnabled: config.settings.autoFillEnabled });
      });
      return true;
    }
    return undefined;
  });
}

void boot();
