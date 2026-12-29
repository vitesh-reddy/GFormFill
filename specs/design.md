# Design Specification

**Status:** Redesigned per `UI_Design_SKILL.md` (Stationery / Ink theme + smooth progressive fill)  
**Last Updated:** 2026-12-29

## 1. Visual Direction & Palette

Grounded in the subject (**college paper forms & fountain-pen ink** — warm off-white paper, hairline dividers, zero generic rounded-card soup, zero gradients, zero decorative shadows). Both light and dark themes are designed intentionally (`prefers-color-scheme: dark` matches Zen Browser's dark chrome).

| Token | Meaning | Light | Dark |
| --- | --- | --- | --- |
| `--paper` | Page background / recessed control fill | `#F6F4EF` | `#17181B` |
| `--surface` | Active sheet / popup surface | `#FFFFFF` | `#202226` |
| `--ink` | Primary readable text (> 14:1 contrast) | `#1A1F24` | `#ECEAE4` |
| `--muted` | Secondary captions & labels (> 6:1 contrast) | `#525E69` | `#A6A9B0` |
| `--rule` | Structural hairline dividers | `#D8D3C9` | `#34373D` |
| `--filled` | Auto-filled, saved, primary action | `#1B6B44` | `#4BB57F` |
| `--review` | Needs review, uncertain/cleared chips, unsaved state | `#9A5506` | `#E8A64B` |
| `--danger` | Destructive delete/erase actions only | `#B42318` | `#F07A70` |

## 2. Smooth Progressive Filling Feel

- **Enabled in browser (`animate: true`), automatically disabled when `prefers-reduced-motion: reduce` is set (and off in unit tests).**
- Sequential top-to-bottom showcase pacing (~180ms lead-in + ~220ms settle per field, ~3–4s on a typical 6-field form):
  - Soft forest-ink card wash (`#E6F4EC`) + crisp inner ring that fades smoothly back to white after filling.
  - Visible typewriter entry (`36ms` per char on short fields, chunked smoothly up to `20` steps on long fields) with active `<input>` focus so Google Forms' underline glides field-to-field.
  - Dropdowns pause `240ms` with the target option highlighted (`#DFF2E7`) before selecting so every choice reads clearly.
  - Smooth `scrollIntoView({ behavior: 'smooth', block: 'center' })` tracking each card down the page.
  - Bottom-right live status pill (`Filling 2 of 6: Branch` → `Filled 6 fields in 3.2s`, fades out after `3.4s`).
  - Drafted/saved fields stay 100% untouched (no animation, no wash, no override).

## 3. Inline Status, Reset & Suggestions Bars (Shadow DOM)

Replaces bare left border bands with clean inline text bars inside each question card:

- **Auto-filled card:** `#EAF4EE` tint, `#B9DAC7` border, green dot + **`Filled by GForm Autofill`** + right-aligned **`Reset`** button. Clicking `Reset` clears only that field (including native `"Clear selection"` on radios, untoggling checkboxes, and resetting dropdowns to `"Choose"`) and immediately reveals **`Suggestions:`**.
- **Cleared or uncertain card:** Warm ochre border (`#D9B272`) on `#FDF5E6`, crisp ink chips prefixed with **`Suggestions:`** (`Always` pin included on uncertain labels, plus `×` dismiss).
- **File upload card:** Muted stationery bar reading **`Upload required`**.
- **Global page reset:** Both the bottom-right corner bar (`Filled N fields` + **`Reset page`** + `×`) and the toolbar Popup (**`Reset N filled fields`**) clear *only* auto-filled fields on the current page—never manual or drafted answers and never other sections.
- Preserves `e.preventDefault()` on `mousedown` on every inline button so Google Forms never blurs an empty required input and shifts layout before `click` fires.
- Clicking a suggestion chip restores the **`Filled by GForm Autofill`** bar + `Reset` button.

## 4. Popup (`popup.html`, 300px wide)

- Starts honestly as **`Checking tab…`** with `—` counts (no fake zeros before the tab responds).
- Real pill toggle switch built on native `<input type="checkbox">` for `Auto-fill empty fields on load`.
- Hairline-separated tabular summary strip (`Filled` | `Review` | `Uploads` | `Skipped`).
- Exact action label **`Refill all fields`** (shows `Filling…` while working) with plain helper line `"Replaces answers already on this page."`, disabled with reason when not on a form or tab needs reload.
- Secondary button **`Profile and settings`**.

## 5. Options Page (`options.html`)

- Left vertical navigation rail (`Profile`, `Rules`, `Learned aliases`, `Backup`) collapsing cleanly to a horizontal bar below `720px` (fits 14-inch laptops at 125%–150% scaling).
- One paper sheet with hairline rules and `<fieldset>` grouping (no nested cards).
- Custom-styled native `<select>` dropdowns with inline chevron and ellipsis truncation.
- Matching pill toggle switches in Rules.
- Sticky save bar with visible **`Unsaved changes`** indicator when edited.
- Centered intentional empty state in Learned aliases (`"No custom aliases saved yet"` + clear next step).
- Destructive **`Erase all data`** separated from Export/Import with an inline confirmation box (no browser `confirm()` popup).
