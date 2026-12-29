# Requirements

**Status:** Confirmed (Phase 1)  
**Last Updated:** 2026-12-29

## 1. Problem Statement

The college uses Google Forms for almost everything—administration, hostels, and placement/internship applications—requiring students to fill **hundreds of forms every semester**. Questions repeat heavily across forms (student identity, contact details, academics, placement profile), but wording, option labels, widget types, and validation rules vary unpredictably.

## 2. User-Confirmed Priorities (Strict Order)

1. **Handle uncertain question naming accurately** (highest priority — different labels, typos, trailing whitespace, `<br>` tags, different option vocabularies, AND zero false positives on similar-looking sibling fields).
2. **Work smoothly in Zen Browser on Windows** (Firefox/Gecko-based).
3. **Future mobile reuse** (Chrome Android bookmarklet / Firefox Android extension) sharing the **exact same `src/core/` engine**.
4. **Autofill preferred over suggestions** for high-confidence matches (never auto-submit).
5. **Inline suggestions on clear or uncertainty** (new requirement — if user blanks an auto-filled field, or if a match is uncertain/ambiguous, show inline suggestion chips!).
6. **No AI** (100% deterministic local rules, normalization, qualifier/negative-token scoring, and fuzzy matching).
7. **Lightweight footprint** — runs smoothly on an **HP Pavilion 14 (8 GB RAM)** laptop and future mobile devices (zero heavy frameworks, zero runtime dependencies).
8. **Focus on truly repetitive data** — core identity, contact, academic, and placement fields (not one-off payment receipts/UTR snippets).

## 3. Non-Goals

- AI/LLM matching (explicitly excluded; also aligns with recruitment forms forbidding AI).
- Silent/unattended form submission (user always reviews and clicks `Submit` / `Next`).
- Heavy frameworks, external backend servers, cloud syncing of PII, or telemetry.
- Hardcoding personal profile values in source code (values are entered later via Options UI / JSON import).
- Bypassing Google login, access controls, or CAPTCHAs.
- Programmatic silent file uploads (browser security blocks this; show reminder highlight only).

## 4. Functional Requirements

| ID | Requirement | Rationale / Evidence | Priority |
| --- | --- | --- | --- |
| FR-01 | **Lean, relevant local profile** (empty by default): Core (`fullName`, `firstName`, `middleName`, `lastName`, `shortName`, `rollNo`, `gender`, `collegeEmail`, `personalEmail`, `phone`, `altPhone`, `course`, `branch`, `yearOfStudy`, `graduationYear`, `collegeName`, `hostel`, `roomNo`) + collapsed optional fields from `gform3`/`gform4` (`address`, `currentLocation`, `btechCgpa`, `twelfthPercent`, `twelfthCgpa`, `tenthPercent`, `tenthCgpa`, `certifications`, `projects`, `interests`, `publications`). | Strictly grounded in real college GForms (`gform1`–`gform4` + live Zen test); zero irrelevant fields like blood group/nationality/salutation. | Must |
| FR-02 | **Multi-signal deterministic matcher (no AI)**: custom alias lookup → hard negative-token & type-compatibility disqualifiers → weighted exact/phrase/token/typo scoring → qualifier & validator boosts → option-list overlap → one-to-one conflict guard. | Prevents all 7 false-positive traps discovered in `gform1.html`–`gform4.html`. | Must (P1) |
| FR-03 | **Canonical option synonym mapping** for radio, dropdown listbox, and checkbox choices (`4th year` ↔ `UG4`, `CSE` ↔ `Computer Science`, `ECE` ↔ `Electronics and Communication`, `AI&DS` ↔ `AI & DS`). | Directly observed across `gform1.html`, `gform2.html`, and `gform3.html`. | Must (P1) |
| FR-04 | **Support Google Forms widgets**: header record-email checkbox, built-in un-parameterized email input (`input[autocomplete="email"]`), short text (`0`), paragraph `<textarea>` (`1`), radio (`2`), custom ARIA listbox dropdown (`3`), checkboxes (`4`), date picker (`9`), time picker (`10`), file upload reminder (`13`). | Covers all observed widgets + standard checkbox type. | Must |
| FR-05 | **Email & active-account rules**: generic `"Email"` defaults to `collegeEmail` (`@iiits.in`); explicit `"personal"` / `"gmail"` / `"private"` selects `personalEmail`. The `"Record <email>..."` checkbox is auto-checked **only** when the form is opened from the user's `@iiits.in` account. | User-confirmed Q3 & Q5. | Must |
| FR-06 | **Validation-aware formatting**: read `data-params` validators (regex `^[0-9]{10}$`, numeric-only, `0–10`, `0–100`, email) and sanitize values before filling (strip `+91`/spaces/hyphens for 10-digit phone, strip `%` for numeric score, choose CGPA vs `%` from validator range). | `gform3.html` & `gform4.html` enforce strict validators. | Must |
| FR-07 | **Proper Wiz/Closure event dispatch**: native value setters + `input`/`change`/`blur` events and real click flows (including opening custom ARIA listbox panels) so Google Forms updates hidden `entry.*` state and validation. | Required by Google Forms JS controllers. | Must |
| FR-08 | **Autofill on load + manual Re-fill** with subtle left-border accents (green = auto-filled, amber = uncertain/suggestions, slate = upload needed). | User-confirmed Priority #4. | Must |
| FR-09 | **Inline suggestions on clear or uncertainty**: (a) If the user clears/empties an auto-filled text field or clears a radio/dropdown selection, transition to `cleared-by-user` and display compact inline chips (previous value + alternate profile candidates, e.g., `collegeEmail` ↔ `personalEmail`, `fullName` ↔ `shortName`, `phone` ↔ `altPhone`, `cgpa` ↔ `percent`) without re-overwriting. (b) On uncertain/ambiguous matches, do not guess—show amber accent + top 1–3 candidate chips + **`Always`** pin button to save a learned local alias. (c) Dismiss (`✕`) or typing a custom value hides chips cleanly. | New user requirement added before `/plan`. | Must |
| FR-10 | **Multi-page / section support**: debounced `MutationObserver` re-scans newly loaded `Next`/`Back` pages without overwriting `manual`, `cleared-by-user`, or `dismissed` fields. | `gform1.html` and `gform4.html` are multi-page. | Must |
| FR-11 | **Conservative safety guardrails**: never auto-submit; leave optional Post-Graduation fields blank; leave consent/declaration & conditional branching fields blank; auto-fill `"NA"` on optional fields asking `"Write NA if none"` only when the profile value is empty and `fillNaWhenAsked` is enabled. | User-confirmed Q6 + form safety. | Must |
| FR-12 | **Custom alias management & JSON Backup**: view/add/delete learned aliases and export/import full config JSON (`profile`, `settings`, `customAliases`) in Options UI. | Zero-backend durability + future transfer to mobile bookmarklet. | Should |
| FR-13 | **Zen Browser WebExtension (Phase 1) + Shared Pure Core for Mobile (Phase 2)**: zero extension APIs inside `src/core/`; `manifest.json` includes `gecko` & `gecko_android` metadata; core builds cleanly to `< 15 KB` minified IIFE for future Chrome Android bookmarklet. | User-confirmed Q7 & Q8. | Must |

## 5. Non-Functional Requirements

- **NFR-01 Lightweight:** Zero runtime dependencies, zero UI framework; `src/core` minified bundle target **`< 15 KB`**.
- **NFR-02 Privacy:** 100% local storage & execution. Zero network requests, zero analytics, zero external scripts. *(Note: `assets/` stays tracked in git per user choice Q1; keep remote repo private.)*
- **NFR-03 Resilience:** Prefer `data-params`, ARIA roles, `autocomplete`, `data-value`, `aria-label`, and `jsname` over minified CSS classes.
- **NFR-04 Deterministic & Fast:** Scan and fill a page in `< 100 ms`.
- **NFR-05 Safety:** Never auto-submit, **never override saved/cloud-drafted/existing values on automatic load** (only explicit manual `Re-fill page` may override), and never guess on low-confidence/ambiguous matches.
