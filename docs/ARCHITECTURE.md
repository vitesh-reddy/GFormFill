# Architecture

This document explains how the codebase is split between the shared matching engine, the Zen Browser extension, and the Chrome on Android bookmarklet, plus the privacy boundaries and storage shape.

## Goals

- **Zero AI, 100% local.** Every match is deterministic and runs offline inside the browser tab.
- **Zero runtime dependencies.** `esbuild`, `typescript`, and `jsdom` are dev-only tools and never ship in the built bundles.
- **Lightweight enough for an 8 GB laptop and a phone.** No UI framework, no background service worker polling, and content scripts scoped only to `https://docs.google.com/forms/*`.
- **Single source of truth for desktop.** `src/core/` uses zero `chrome.*` or `browser.*` APIs.

## Three targets in one repository

```text
src/core/       Pure TypeScript engine (zero extension APIs)
   ▲
   ├── src/extension/   Zen / Firefox MV3 extension (storage.local, popup, options, animations, Shadow DOM bars)
   └── src/mobile/      Chrome on Android bookmarklet targets:
                          - bookmarklet-entry.ts (full core, 54.34 KB raw)
                          - lite-bookmarklet-entry.ts (core-only sync/paste target, 4.54 KB raw)
```

| Build artifact | Size (raw) | Purpose |
| --- | --- | --- |
| `dist/extension/content.js` | `56.11 KB` | Injected into `docs.google.com/forms/*` by Zen Browser. |
| `dist/extension/popup.js` | `3.73 KB` | Toolbar popup logic. |
| `dist/extension/options.js` | `24.08 KB` | Profile, rules, alias CRUD, JSON backup, and bookmarklet generator. |
| `dist/extension/bookmarklet-lite.js` | `4.54 KB` | Embedded in Options → Backup to build the `< 5,000`-char Chrome Android bookmarklet. |
| `dist/extension/bookmarklet-core.js` | `54.34 KB` | Full-core mobile entry kept for environments without a 5,000-char URL cap. |
| `dist/core-only.min.js` | `54.54 KB` (`16.36 KB` gz) | Standalone core bundle budget check. |

## Data flow in Zen Browser

1. **Startup (`src/extension/content.ts`).** Loads `StoredConfig` from `storage.local` under key `gformAutofillConfig` and creates a runner (`createRunner({ config, animate: true, observe: true })`).
2. **Draft-restore grace wait (`src/core/runner.ts`).** If `form[data-draft-response]` is present on load, waits once (`450ms`) so Google Forms finishes restoring saved answers before the automatic fill runs.
3. **Parse (`src/core/parser.ts`).** Extracts the header email checkbox, active Google account email, `data-params` metadata (title, description, type, `entryId`, options, validation rules), un-parameterized built-in email inputs, and `hasSavedValue` flags.
4. **Match (`src/core/matcher.ts`).** Runs the 5-stage deterministic scorer and one-to-one conflict guard against `src/core/schema.ts` and the user's `customAliases`.
5. **Format (`src/core/formatters.ts`).** Applies name split/join derivations, 10-digit phone cleanup, `%` stripping, CGPA vs `%` range checks, option synonyms, `BLOCK` uppercase, and optional `"NA"` fallback.
6. **Fill (`src/core/filler.ts`).** Writes text using the native prototype setter, checks radios/checkboxes with `mousedown`→`mouseup`→`click` (omitting `view` for Gecko Xray safety) and `<label>` fallback, and selects dropdowns strictly from the async `jsname="V68bde"` popup.
7. **Inline UI & edit watching (`src/core/suggestions.ts`).** Mounts isolated Shadow DOM status bars (`Filled by GForm Autofill` + **Reset**, `Suggestions:` + chips + **Always** pin, `Upload required`) and watches both auto-filled and matched draft-restored fields for user clears.
8. **Messaging (`content.ts` ↔ `popup.ts`).** Popup sends `GET_REPORT`, `REFILL`, `RESET_PAGE`, and `SET_AUTOFILL` directly to the active tab.

## Storage schema

Everything lives under one `storage.local` key (`gformAutofillConfig`):

```ts
interface StoredConfig {
  profile: Partial<Record<ProfileFieldKey, string>>; // 29 keys; empty by default
  settings: {
    autoFillEnabled: boolean;              // true
    autoCheckIiitsEmailCheckbox: boolean;  // true
    collegeEmailDomain: string;            // "iiits.in"
    defaultEmailKey: 'collegeEmail' | 'personalEmail'; // "collegeEmail"
    defaultScoreScale: 'cgpa' | 'percent'; // "cgpa"
    fillNaWhenAsked: boolean;              // true
    showSuggestionsOnClear: boolean;       // true
    showSuggestionsOnUncertain: boolean;   // true
  };
  customAliases: Array<{
    normalizedTitle: string;
    fieldKey: ProfileFieldKey;
  }>;
}
```

Exporting a backup downloads this object as JSON (`gform-autofill-backup*.json`, gitignored). Importing validates the shape before replacing `storage.local`.

## Privacy and security boundaries

- **Permissions:** Only `"storage"` plus a content script match on `https://docs.google.com/forms/*`. No `tabs`, `cookies`, `history`, or wildcard host permissions.
- **No external calls:** Zero `fetch` or `XMLHttpRequest` calls to outside servers. Options fetches only its own bundled `bookmarklet-lite.js`.
- **Shadow DOM isolation:** Inline bars live inside Shadow roots so Google Forms styles cannot break them and extension CSS never leaks into Google Forms.
- **Gecko Xray safety:** Synthetic `MouseEvent` calls omit `view` to avoid compartment errors in Firefox/Zen.
- **Git hygiene:** Real saved form fixtures (`assets/`), exported JSON backups, and downloaded bookmarklet HTML files are excluded in `.gitignore`.
