# Matching and Filling

This document describes how the desktop engine (`src/core/`) interprets uncertain Google Forms questions, protects saved drafts, interacts with Google Forms' Wiz widgets, and handles resets and suggestions.

## Supported field scope

The schema stays focused on fields that actually repeat across college Google Forms (no irrelevant personal-form bloat):

- **Core fields (always visible in Profile and included on mobile):**
  `fullName`, `firstName`, `middleName`, `lastName`, `shortName`, `rollNo`, `gender`, `collegeEmail`, `personalEmail`, `phone`, `altPhone`, `course`, `branch`, `yearOfStudy`, `graduationYear`, `collegeName`, `hostel`, `roomNo`.
- **Optional fields (collapsed under `<details>` in Profile, desktop only):**
  `currentLocation`, `address`, `btechCgpa`, `twelfthCgpa`, `twelfthPercent`, `tenthCgpa`, `tenthPercent`, `certifications`, `projects`, `interests`, `publications`.

## Normalization (`src/core/normalize.ts`)

Before scoring, question titles and options pass through:

1. HTML stripping and entity decoding.
2. Parenthetical stripping for choice/instruction hints like `(B.Tech/M.Tech/MS)`, `(in BLOCK letters)`, or `(optional)` so words inside parentheses do not trigger negative-token disqualifiers.
3. Safe `"no"` expansion (`roll no`, `room no`, `phone no`, etc. → `number`) without turning a standalone `"No"` answer into `"number"`.
4. Dual-label splitting on `/`, `|`, `:`, or dashes (`Discipline/Stream` scores each segment separately).
5. Stopword folding and bounded Levenshtein edit distance (`<= 1` on tokens `>= 5` characters) for minor typos.

## 5-stage deterministic matcher (`src/core/matcher.ts`)

1. **Custom alias priority:** Exact normalized match against user-saved `customAliases` (created in Options or by clicking **Always** on an uncertain question) wins immediately at score `1.0`.
2. **Hard disqualifiers:** Rejects a candidate if the core title matches `negativeTokens`, fails `requiredAnyToken` (typo-tolerant), or uses an incompatible widget type. Examples:
   - `father`, `mother`, `parent`, `emergency` exclude student identity and phone.
   - `post`, `pg`, `mtech`, `masters`, `phd` exclude undergraduate `course`, `branch`, `yearOfStudy`, `graduationYear`, and scores.
   - `utr`, `transaction`, `payment`, `date of payment` never match phone, email, or roll number.
   - `alternative`, `secondary` route to `altPhone` / `personalEmail` rather than primary fields.
3. **Weighted scoring:** Combines exact phrase matches, scaled phrase containment (multi-word aliases score higher than lone generic words), token overlap with typo tolerance, qualifier boosts, validator hints (`email`, `range`, `regex`, `number`), and choice option overlap.
4. **One-to-one conflict guard:** If two questions on the same page claim the same unique key, only the higher-scoring one auto-fills; the other downgrades to `uncertain` with suggestion chips.
5. **Classification:**
   - `auto-fill`: `top.score >= 0.78`, margin `>= 0.15`, and a resolved value exists.
   - `uncertain`: `0.40 <= top.score < 0.78` or ambiguous margin (shows amber bar with top 1–3 candidate chips and **Always** pin).
   - `upload-reminder`: `fileUpload` questions (`type 13`).
   - `skip`: below threshold or disqualified.

## Formatting and derivations (`src/core/formatters.ts`)

- **Name split/join:** Filling only `fullName` derives `firstName`, `middleName`, and `lastName`; filling split names joins them into `fullName` and `shortName`.
- **Generic `"Email"`:** Defaults to `collegeEmail` (`iiits.in`), configurable in **Rules**. Explicit personal/gmail/private questions map to `personalEmail`.
- **Header `"Record <email>..."` checkbox:** Auto-checked only when the active Google account matches `collegeEmailDomain`.
- **Phone cleanup:** Strips `+91`, leading `0`, spaces, and dashes when the form asks for 10 digits or validates numerically.
- **Scores (10th/12th/B.Tech):** Strips `%` for numeric validators; checks `range.max <= 10` so percentages are never pasted into CGPA-only fields; defaults ambiguous school-score prompts to `defaultScoreScale` (`cgpa`).
- **Options:** Maps canonical values via `OPTION_SYNONYMS` (for example `4` → `UG4` or `4th year`, `AI&DS` → `AI & DS`, `B.Tech` → `BTech`).
- **Special instructions:** Uppercases short-text answers when the prompt asks for `BLOCK`/`CAPITAL` letters, and writes `"NA"` on empty optional fields asking `"Write NA if none"` when enabled.

## Draft protection

Google Forms restores previously typed answers asynchronously after reload. To avoid racing that restore:

- `extractDraftEntryIds()` reads both `form#mG61Hd[data-draft-response]` and hidden `input[name^="entry."]`.
- `detectDomInitialValue()` checks `data-initial-value`, live values, checked radios/checkboxes, and selected dropdown display nodes.
- When `data-draft-response` is present on page load, the runner waits `450ms` once before running automatic fill.
- Any field with `hasSavedValue` is strictly skipped on automatic load (no overwrite, no badge). Only an explicit **Refill all fields** from the popup overwrites existing values.

## Widget interaction (`src/core/filler.ts`)

- **Text, textarea, email, date:** Sets the value via the native `HTMLInputElement`/`HTMLTextAreaElement` prototype setter. Animated browser fills type short fields character-by-character (`36ms`) and chunk longer text up to `20` steps, respecting `prefers-reduced-motion`.
- **Radio, checkbox, emailCheckbox:** Dispatches `mousedown` → `mouseup` → `click` (with `<label>` fallback) and verifies `aria-checked="true"` before reporting success.
- **Dropdown (`role="listbox"`):** Opens `jsname="LgbsSe"` and waits strictly for the dynamically populated `jsname="V68bde"` popup (up to `600ms`). Never clicks inert static options inside `jsname="d9BH4c"`. Verifies selection by reading `d9BH4c` and sends `Escape` if stuck open.
- **Shared clear helper (`clearQuestionValue`):** Uses native `"Clear selection"` on radios, selects `"Choose"` inside `V68bde` on dropdowns, untoggles checkboxes, and omits `blur` on text resets so Google Forms does not immediately flash `"This is a required question"`.

## Inline badges, suggestions, and reset (`src/core/suggestions.ts`, `src/core/runner.ts`)

- **Auto-filled cards** show `● Filled by GForm Autofill` with a **Reset** button.
- **Cleared cards:** Clearing *any* matched field (auto-filled or restored from a cloud draft) shows `Suggestions:` chips (previous/draft value plus related profile alternates). Clearing the header `emailCheckbox` shows only a single `Record <email>` chip.
- **Chip interaction:** Every button calls `e.preventDefault()` on `mousedown` so clicking a chip after clearing a required field never blurs the input and shifts the layout before `click` fires. Applying a chip runs the same smooth fill transition with a zero-jump `● Filling…` bar.
- **Global reset (`Reset page`):** Available in the bottom-right corner status bar and the toolbar popup. Clears auto-filled fields plus draft-restored matched fields whose value equals your profile value on the current page only, leaving custom overrides and other sections untouched.
