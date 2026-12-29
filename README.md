# GForm Autofill

A lightweight, zero-AI, local-first Google Forms autofill tool built for filling repetitive college forms without typing the same name, roll number, email, phone, branch, year, and hostel details hundreds of times a semester.

On desktop it runs as a Manifest V3 extension in **Zen Browser** (Firefox/Gecko), filling empty fields smoothly on load, showing inline suggestions when you clear a field or when a question is uncertain, and letting you reset any single field or the current page. On **Chrome for Android**, the Options page generates a self-contained bookmarklet trimmed under Android's 5,000-character bookmark URL limit, so your everyday core fields fill right inside the form tab with no servers and no accounts.

> [!NOTE]
> Everything stays on your device. No AI, no backend, no network requests, and no hardcoded personal data. Your profile, rules, and learned aliases live only in browser storage (`storage.local`) and ship empty until you enter them or import a backup JSON.

## What each part does

| Surface | Where it runs | What it does |
| --- | --- | --- |
| Content script (`content.js`) | `docs.google.com/forms/*` in Zen Browser | Parses questions and draft state, matches fields deterministically, fills empty answers with smooth pacing, mounts inline Shadow DOM status/suggestion bars, and shows the bottom-right status pill with **Reset page**. |
| Toolbar popup (`popup.html`) | Zen Browser toolbar | Shows the active Google account badge (`@iiits.in` vs personal), a toggle for auto-fill on load, tabular page counts (`Filled`, `Review`, `Uploads`, `Skipped`), **Refill all fields**, **Reset filled fields**, and a link to settings. |
| Profile and settings (`options.html`) | Extension tab in Zen Browser | Left-rail settings sheet with **Profile** (core college fields + collapsed optional address/scores/internship fields), **Rules**, **Learned aliases**, and **Backup** (JSON export/import, Chrome on Android bookmarklet generator, and inline-confirmed data erase). |
| Mobile bookmarklet (`bookmarklet-lite.js`) | Chrome on Android | Self-contained `javascript:` bookmarklet (`4.54 KB` raw / `~4.9 KB` URI with a core profile) that fills the 18 core college fields on tap from the address bar while keeping draft protection, the `@iiits.in` checkbox gate, and async dropdown handling. |

## Tech stack

| Part | Built with |
| --- | --- |
| Core engine | Pure TypeScript (`ES2022`), zero browser-extension APIs, zero runtime dependencies |
| Desktop UI | Vanilla HTML, CSS (paper-and-ink light & dark theme), and TypeScript with Shadow DOM overlays |
| Build & packaging | `esbuild` (`0.24.2`), `typescript` (`5.7.2`), Node zip helper for Mozilla `.xpi` submission |
| Mobile | Self-contained inline `javascript:` bookmarklet compiled from `src/mobile/` |
| Tests | Node's built-in test runner (`node --test`) + dev-only `jsdom` |

## How it works

Three docs go deeper than this README, and [specs/](specs/README.md) keeps the full living requirements and decision log (`D-001`–`D-037`).

### Architecture

A pure TypeScript core (`src/core/`) holds parsing, normalization, matching, formatting, DOM filling, inline suggestions, and orchestration with zero extension APIs. The Zen extension (`src/extension/`) wraps it with `storage.local`, popup messaging, and options UI. The Chrome Android bookmarklet (`src/mobile/`) compiles to a separate ultra-compact bundle so it fits inside Chrome Android's 5,000-character bookmark URL box. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

### Matching, drafts, and filling

- **No silent guesses.** A 5-stage deterministic scorer handles label variations, dual labels (`Discipline/Stream`), parentheticals (`Course (B.Tech/M.Tech/MS)`), negative guards (`father`, `post graduation`, `transaction ID`, `UTR`), validators, option overlap, typo tolerance, and a one-to-one conflict guard.
- **Never overwrites saved work.** On automatic load, the runner inspects `form[data-draft-response]`, hidden `entry.*` inputs, `data-initial-value`, and live DOM values, and skips anything already filled. Only clicking **Refill all fields** replaces existing values.
- **Inline feedback you control.** Auto-filled cards display `Filled by GForm Autofill` with a **Reset** button. Clearing any matched field (auto-filled or restored from a cloud draft) or hitting an uncertain question surfaces `Suggestions:` chips and, on uncertain labels, an **Always** button that saves a custom alias locally.
- **Never auto-submits.** File uploads are flagged with `Upload required` and skipped.

See [docs/MATCHING_AND_FILLING.md](docs/MATCHING_AND_FILLING.md).

### Chrome on Android bookmarklet

Standard Chrome on Android does not support extensions or userscripts, Chrome Sync skips long bookmarklets, and Chrome Android's **Edit bookmark → URL** box hard-truncates pastes at **5,000 characters**. The compact mobile build brings the bundle down from `68.9 KB` to **`4.54 KB` raw (`~4.9 KB` total URI)** while keeping all 18 core college fields and Google Forms safety rules. See [docs/MOBILE_BOOKMARKLET.md](docs/MOBILE_BOOKMARKLET.md).

## Running it

### What you need

- **Node.js 20+** (tests run on Node's built-in `node --test`).
- **Zen Browser** (or Firefox 109+) on desktop.
- **Chrome for Android** (optional, for the mobile bookmarklet).

### 1. Install and build

```bash
npm install
npm run typecheck
npm run build
```

This outputs the unpacked extension to `dist/extension/` and prints the bundle sizes.

### 2. Load in Zen Browser (development)

1. Open `about:debugging#/runtime/this-firefox` in Zen Browser.
2. Click **Load Temporary Add-on…** and pick `dist/extension/manifest.json`.
3. Open the extension popup → **Profile and settings**, fill in your details (leave any field blank to skip it), and save.

For a **permanent daily install** in Zen Browser without publishing publicly, run `npm run package` to build `dist/gform-autofill-v0.1.0.zip`, submit it as **Unlisted** on the Mozilla Add-on Developer Hub, and install the returned signed `.xpi`.

### 3. Set up Chrome on Android

1. In Zen Browser, open **Profile and settings → Backup** and check the **Chrome on Android** section.
2. Click **Copy bookmarklet** (plain `javascript:...` URL — do **not** copy raw text out of the downloaded `.html` file, because HTML escapes `>` and `"` into `&gt;` and `&quot;`).
3. Transfer that text privately to your phone (Quick Share, Drive `.txt`, or self-chat).
4. In Chrome on Android, bookmark any page → **Edit**, name it `GForm` (or `gf`), clear the URL, and paste the bookmarklet. Confirm it starts with `javascript:` once and ends with `})`
5. On any Google Form (`docs.google.com/forms/*`), tap the **address bar** (not the Bookmarks menu), type `GForm`, and tap the starred suggestion.

For the full Chrome Sync vs direct-paste walkthrough and limits, see [docs/MOBILE_BOOKMARKLET.md](docs/MOBILE_BOOKMARKLET.md).

### When something is wrong

| What you see | What to do |
| --- | --- |
| Popup says tab needs reload | Reload the open Google Form tab once after loading or reloading the extension in Zen. |
| Bookmarklet does nothing on Android | Run it from the **address bar** suggestion with the star icon, not from the Bookmarks menu. Check that the URL starts with `javascript:` once and has `=>` (not `&gt;`). |
| Bookmarklet URL cut off on Android | Check the size shown in **Options → Backup**; Chrome Android's URL field truncates at 5,000 characters. Shorten long custom aliases mapped to core fields if needed. |
| Header email checkbox stays unchecked | By design, it auto-checks only when the active Google account matches your configured college email domain (default `iiits.in`). |
| Saved field was skipped on reload | By design, existing values and cloud drafts are never overwritten on automatic load. Use **Refill all fields** in the popup if you want to overwrite them. |
| Google Forms dropdown stays on `Choose` | Wait for the form to finish loading; dropdowns populate asynchronously inside `V68bde`. Use **Refill all fields** to retry. |

## Scripts

| Script | What it runs |
| --- | --- |
| `npm run typecheck` | Runs `tsc --noEmit` with strict TypeScript settings. |
| `npm run build` | Bundles `content.js`, `popup.js`, `options.js`, `bookmarklet-lite.js`, `bookmarklet-core.js`, and `dist/core-only.min.js`, and copies static extension files. |
| `npm test` | Compiles `tests/matcher-and-fixtures.test.ts` and runs it with `node --test`. |
| `npm run package` | Builds and zips `dist/extension/` into `dist/gform-autofill-v<version>.zip` for unlisted Mozilla signing. |

## Tests

`npm test` runs **30 tests** across 4 suites covering parsing, normalization, negative/required guards, name split/join, phone and score formatting, `@iiits.in` email gating, `V68bde` async dropdown selection, cloud-draft protection, animated fills, per-field and global reset, `Suggestions:` chips, `Always` alias pinning, and both mobile bookmarklet builders.

All 13 synthetic tests run anywhere on a fresh clone. The 17 fixture tests that read real saved forms from `assets/gform1.html`–`gform4.html` skip cleanly when `assets/` is absent (those HTML files are gitignored because they contain personal data).

## Project structure

```text
GForm Automation/
├── src/
│   ├── core/                Pure matching, formatting, filling, UI overlay, and runner (zero extension APIs)
│   │   ├── types.ts         Profile schema, question types, state & report types
│   │   ├── normalize.ts     HTML strip, parenthetical strip, dual-label split, safe "no" expansion, Levenshtein
│   │   ├── schema.ts        Core + optional college field definitions, option synonyms, negative/required guards
│   │   ├── parser.ts        data-params, validation rules, built-in email, draft entryIds, active account
│   │   ├── matcher.ts       5-stage deterministic scorer and one-to-one conflict guard
│   │   ├── formatters.ts    Name derivations, phone/score cleanup, option mapping, BLOCK/NA formatting
│   │   ├── filler.ts        Wiz-safe clicks, V68bde async dropdowns, typewriter fill, shared clearQuestionValue
│   │   ├── suggestions.ts   Shadow DOM inline bars, Suggestions chips, Always pin, edit watcher
│   │   └── runner.ts        Mutexed runner, draft-restore wait, animated sequence, status bar, resetPage
│   ├── extension/           Zen / Firefox MV3 extension
│   │   ├── manifest.json    MV3 manifest (storage permission only, docs.google.com/forms/*)
│   │   ├── storage.ts       storage.local wrapper and backup validation
│   │   ├── content.ts       Boots runner and answers popup messages
│   │   ├── popup.*          Toolbar popup UI
│   │   ├── options.*        Profile, Rules, Learned aliases, Backup & bookmarklet generator
│   │   └── icons/           SVG extension icon
│   └── mobile/              Chrome on Android bookmarklet targets
│       ├── lite-bookmarklet-entry.ts   Ultra-compact core-only runner (< 5,000 chars total URI)
│       ├── bookmarklet-entry.ts        Full-core runner (for non-limited environments)
│       └── build-bookmarklet.ts        Payload filter, minimal escaping, Netscape HTML export
├── tests/
│   └── matcher-and-fixtures.test.ts    Synthetic + local-fixture Node/jsdom tests
├── docs/
│   ├── ARCHITECTURE.md
│   ├── MATCHING_AND_FILLING.md
│   └── MOBILE_BOOKMARKLET.md
├── specs/                   Living requirements, design notes, sample analysis, and decisions log (D-001..D-037)
└── esbuild.config.mjs       Build, size reporting, test bundling, and zip packaging
```

## Limits

- **Depends on Google Forms' DOM.** Selectors like `data-params`, `jsname="LgbsSe"`, `jsname="V68bde"`, `jsname="d9BH4c"`, and `jsname="MPu53c"` match Google Forms' current Wiz markup. If Google changes them, [parser.ts](src/core/parser.ts) and [filler.ts](src/core/filler.ts) may need an update.
- **No auto-submit and no file uploads.** Uploads always require picking the file yourself, and submitting stays manual.
- **Mobile bookmarklet is core-only.** To fit Chrome Android's 5,000-character bookmark limit, optional essays/scores, inline chips, reset UI, and animations exist only in the desktop Zen extension.
- **Single-page reset.** **Reset page** clears only the current form section and leaves manual/custom answers untouched.
- **No personal screenshots committed.** Screenshots taken during development contained personal profile data, so none are checked into `docs/images/`.

## Credit

Built by [vitesh-reddy](https://github.com/vitesh-reddy).
