# Architecture

**Status:** Confirmed (Phase 1 Implementation)  
**Last Updated:** 2026-12-29

## 1. Design Goals

- **Zero AI, 100% local, zero runtime dependencies.**
- **Ultra-lightweight:** shared `src/core/` measured at **10.80 KB gzipped / 34.76 KB raw minified** (zero runtime deps; runs with negligible RAM on an 8 GB HP Pavilion 14; in Phase 2 we can compact `schema.ts` further if needed for Chrome Android bookmarklet length limits).
- **Single source of truth:** `src/core/` contains zero `chrome.*`/`browser.*` APIs so Zen extension, future Chrome Android bookmarklet, and Firefox Android `.xpi` all share identical logic.
- **Disambiguation-first matching:** never guess silently; surface inline suggestions whenever uncertain or cleared by the user.

## 2. Module Layout

```text
src/
  core/                    # Pure TypeScript engine (zero extension APIs)
    types.ts               # Profile, Settings, CustomAliasRule, ParsedQuestion, MatchResult, FieldState, FillReport
    schema.ts              # Canonical keys, aliases, qualifiers, negativeTokens, relatedKeys, optionSynonyms
    normalize.ts           # HTML strip, entity decode, punctuation/whitespace fold, bounded Levenshtein
    parser.ts              # Header email checkbox, active account email, built-in email input, data-params + validators
    matcher.ts             # 5-stage deterministic scorer + one-to-one conflict guard + ranked candidates
    formatters.ts          # Validator-aware phone/score/NA/option formatting
    filler.ts              # Safe Wiz/Closure DOM interaction (text, textarea, radio, ARIA listbox, date, time, checkbox)
    suggestions.ts         # Per-question state machine + clear detection + Shadow DOM inline chip bar
    runner.ts              # Orchestrator + MutationObserver for multi-page transitions + manual refill()
  extension/               # Minimal vanilla HTML/CSS/TS WebExtension (Zen / Firefox MV3)
    manifest.json          # MV3, permissions: ["storage"], content script scoped to docs.google.com/forms/*
    storage.ts             # Tiny Promise wrapper over browser/chrome storage.local
    content.ts             # Boots runner with persisted config + handles popup messages
    popup.html/.css/.ts    # Compact toggle, @iiits.in account status, counts, Re-fill button
    options.html/.css/.ts  # Profile editor, rules/defaults, learned aliases CRUD, JSON export/import
    icons/                 # Minimal SVG/PNG icons
tests/
  matcher-and-fixtures.test.mjs  # node --test + dev-only jsdom tests against assets/gform1..4.html
```

## 3. Deterministic 5-Stage Matching Pipeline (`src/core/matcher.ts`)

1. **Custom Alias Lookup:** Exact normalized title match from user's saved `customAliases` (pinned via `Always`) → score `1.0`.
2. **Hard Disqualifiers:** Reject candidate key if `(title + description)` contains any `negativeToken` (e.g., `post`/`pg`/`mtech` excludes UG `branch` & `graduationYear`; `college`/`company`/`father`/`mother`/`school` excludes `fullName`; `alt`/`alternative`/`parent`/`emergency` excludes `phone`; `passing`/`passout`/`grad` excludes `yearOfStudy`; `personal` excludes `collegeEmail`; `college`/`official`/`iiit`/`edu` excludes `personalEmail`), or if the widget type is incompatible.
3. **Weighted Scoring:**
   - Exact normalized phrase alias match (`+0.95`)
   - Whole-word phrase containment scaled by coverage and alias word count (multi-word alias phrases `0.68 + 0.24 * coverage`; single-word generic aliases `0.50 + 0.32 * coverage` so a lone word like `"contact"` inside a 4-word unknown label stays `uncertain` instead of auto-filling!)
   - Token overlap with bounded Levenshtein typo tolerance (`distance <= 1` for tokens `>= 5` chars)
   - Qualifier boost tokens (`college`, `official`, `personal`, `btech`, `10th`, `12th`, `cgpa`, `percent`, `passing`, `residential`, `current`)
   - Validator/range compatibility (`0–10` → CGPA boost, `0–100` → score boost, `^[0-9]{10}$` → phone boost, email validator → email boost)
   - Option-list overlap (`UG4`/`4th year`, `CSE`/`ECE`/`AI&DS`, `Male`/`Female`, `BH1`–`BH5`)
4. **One-to-One Conflict Guard:** If two distinct questions on the same page both select the same canonical key as top auto-fill winner, only the higher-scoring question auto-fills; the weaker one downgrades to `uncertain` with suggestion chips.
5. **Confidence Classification:**
   - `auto-fill`: `top.score >= 0.78` **and** `top.score - second.score >= 0.15` **and** value available (or `"NA"` rule triggered for empty optional `"Write NA if none"` field).
   - `uncertain`: `0.40 <= top.score < 0.78` (or ambiguous margin `< 0.15`, or `top.score >= 0.78` when required value is empty? Wait: if profile value is empty for a matched key, show `skipped` or subtle empty-profile note only if configured—for `uncertain` we show top 1–3 candidates that have values!).
   - `skip`: below `0.40` or hard-disqualified.
   - `upload-reminder`: `fileUpload` (`type 13`).

## 4. Per-Question State Machine & Clear Detection (`src/core/suggestions.ts`)

- States: `auto-filled`, `cleared-by-user`, `uncertain`, `manual`, `dismissed`, `upload-reminder`, `skipped`.
- `isProgrammaticFill` flag suppresses clear-detection during extension fills and chip clicks.
- **Text / textarea / built-in email / date:** listens to `input` & `change`; emptying an `auto-filled` input switches to `cleared-by-user` and mounts the inline Shadow DOM suggestion strip (previous value + `relatedKeys` alternates, e.g., `collegeEmail` ↔ `personalEmail`, `fullName` ↔ `shortName`, `phone` ↔ `altPhone`, `cgpa` ↔ `percent`).
- **Radio / custom ARIA listbox:** observes `aria-checked` / `aria-selected` changes (and clicks on `"Clear selection"`); losing selection from an `auto-filled` item switches to `cleared-by-user` and displays option + alternate chips.
- **Uncertain state:** mounts amber border + top 1–3 candidate chips + **`Always`** pin button (saves `{ normalizedTitle, fieldKey }` via `onSaveAlias` into `storage.local` so future forms auto-fill automatically).
- **Dismiss (`✕`) / manual non-empty typing:** hides chip strip and transitions to `dismissed` / `manual` so the extension never fights the user.

## 5. Active-Account `@iiits.in` Email Gate

- Reads active signed-in Google account from `div[data-user-email-address]` (fallback: `span.EbMsme`).
- Header `"Record <email>..."` checkbox is auto-checked **only** when `settings.autoCheckIiitsEmailCheckbox` is `true` **and** `activeEmail.toLowerCase().endsWith('@' + settings.collegeEmailDomain.toLowerCase())` (default `iiits.in`).
- On personal Gmail sessions, the checkbox is explicitly skipped and surfaced in the popup status badge.

## 6. Cross-Browser & Future Mobile Readiness

- **Zen Browser (Windows / Gecko):** MV3 with `browser_specific_settings.gecko`. Dev via `about:debugging` temporary load; permanent daily install via free unlisted Mozilla AMO `.xpi` signing.
- **Phase 2 Mobile:**
  - `src/core/runner.ts` compiles standalone via `esbuild` into a compact IIFE suitable for a **Chrome Android bookmarklet** (Phase 2 adds generator button in Options UI).
  - `manifest.json` includes `gecko_android` so the same `.xpi` works natively on **Firefox for Android** too.
