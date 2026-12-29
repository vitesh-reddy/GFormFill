# Implementation Plan & Progress

**Last Updated:** 2026-12-29

## Phase 1: Shared Pure Core + Zen Browser Extension *(In Progress)*

- [x] Discovery, 4-form analysis (`gform1.html`–`gform4.html`), requirements & architecture alignment
- [x] Update living `specs/` docs (`README.md`, `requirements.md`, `decisions.md`, `architecture.md`, `design.md`, `plan.md`)
- [x] Scaffold project (`package.json`, `tsconfig.json`, `esbuild.config.mjs`, `.gitignore`)
- [x] Implement `src/core/` (pure TS, zero extension APIs — **10.80 KB gzipped / 34.76 KB raw min**):
  - `types.ts`, `schema.ts`, `normalize.ts`, `parser.ts`, `matcher.ts`, `formatters.ts`, `filler.ts`, `suggestions.ts`, `runner.ts`
- [x] Implement `src/extension/` (Zen / Firefox MV3):
  - `manifest.json`, `storage.ts`, `content.ts`, `popup.*`, `options.*`, `icons/`
- [x] Write & run automated tests (`node --test` + dev-only `jsdom`) — **15/15 passing** against `assets/gform1.html`–`gform4.html`
- [x] Verify build, TypeScript strict check, and bundle sizes
- [ ] Manual verification in **Zen Browser (Windows)** via `about:debugging`
- [ ] *(When ready for daily use)* Package & sign free **unlisted Mozilla `.xpi`** for permanent Zen install

## Phase 2: Mobile Reuse — Chrome on Android *(In Progress — Reuses `src/core/` Unchanged)*

- [x] Build `src/mobile/bookmarklet-entry.ts` + `build-bookmarklet.ts` (`encodeURI` + `#` escaping + Netscape bookmark HTML export)
- [x] Add **Chrome on Android** generator section in Options → Backup (`Copy bookmarklet`, `Download bookmarks file`, size readout, plain 3-step guide)
- [ ] Smoke-test generated bookmarklet on real Chrome for Android (size limit, omnibox `gf` invocation, ARIA dropdown & reset behavior)
