import { createRunner } from '../core/runner';
import type { StoredConfig } from '../core/types';

declare global {
  interface Window {
    __gfRun?: (config: StoredConfig) => void;
    __gfRunner?: ReturnType<typeof createRunner>;
  }
}

window.__gfRun = (config: StoredConfig) => {
  if (!document.querySelector('#mG61Hd') && !location.pathname.includes('/forms/')) {
    return;
  }
  if (window.__gfRunner) {
    window.__gfRunner.updateConfig(config);
    void window.__gfRunner.run({ force: false });
    return;
  }
  const runner = createRunner({
    config,
    observe: true,
    animate: true,
  });
  window.__gfRunner = runner;
  void runner.run({ force: false });
};
