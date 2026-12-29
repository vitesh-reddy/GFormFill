# Chrome on Android Bookmarklet

Standard Chrome on Android does not support browser extensions or userscripts. To support Chrome on Android with zero servers and zero re-typing, the Zen extension generates a self-contained `javascript:` bookmarklet directly inside **Profile and settings → Backup**.

## Why the mobile build is shrunk to `< 5,000` characters

Getting the bookmarklet working on real Chrome for Android surfaced three hard platform limits:

| Stage | Size | Outcome |
| --- | --- | --- |
| Full `src/core/` bundle (`bookmarklet-core.js`) | `68.9 KB` URI | Dropped silently by Chrome Sync (even after moving into `Mobile bookmarks`). |
| Compact runner with all 29 fields (`bookmarklet-lite.js` v1) | `9.25 KB` raw (`12.8 KB` with essays) | Still dropped by Chrome Sync (`javascript:alert(1)` synced, proving size was the blocker). |
| Core-only payload filter v2 | `6.94 KB` raw (`~7.3 KB` URI) | Truncated cleanly at **character 5,000** by Chrome Android's **Edit bookmark → URL** input. |
| Final ultra-compact core build (`D-036`) | **`4.54 KB` raw (`4,938` bytes URI with full core test profile)** | Fits under Chrome Android's 5,000-character URL box and runs on Google Forms. |

Key size optimizations in [lite-bookmarklet-entry.ts](../src/mobile/lite-bookmarklet-entry.ts) and [build-bookmarklet.ts](../src/mobile/build-bookmarklet.ts):

- **2-char payload keys** (`fn`, `rn`, `ce`, `pe`, `ph`, `co`, `br`, `yr`, `gy`, `cn`, `ho`, `rm`, etc.), omitting defaults that already match.
- **Core-only payload filter** (`CORE_LITE_KEYS`), skipping optional essays and scores so multi-KB text in `projects`, `publications`, or `address` can never push the URL past 5,000 characters.
- **Minimal bookmarklet escaping:** encodes `%` → `%25`, `#` → `%23`, newlines → space, and non-ASCII bytes only (saves ~25% over `encodeURI`, which triples `{`, `}`, `[`, `]`, `"`, and spaces).
- **Direct wrapper unwrapping:** strips esbuild's `"use strict";(()=>{window.__gfLite=...})()` boilerplate into `(...)(payload)`.

## What is kept vs trimmed (vs desktop Zen)

| Kept on Chrome on Android | Trimmed to fit under 5,000 chars |
| --- | --- |
| All 18 everyday core college fields (`fullName`, `firstName`, `middleName`, `lastName`, `shortName`, `rollNo`, `gender`, `collegeEmail`, `personalEmail`, generic `Email`, `phone`, `altPhone`, `course`, `branch`, `yearOfStudy`, `graduationYear`, `collegeName`, `hostel`, `roomNo`) | Optional/long-form fields (`address`, `currentLocation`, `btechCgpa`, 10th/12th scores, `certifications`, `projects`, `interests`, `publications`, `"NA"` fallback) |
| Draft and existing-value protection (`data-draft-response`, hidden `entry.*`, `data-initial-value`, live DOM values) | Auto-run on page load (triggered on tap from the address bar) |
| `@iiits.in`-only gate on the `"Record <email>"` header checkbox | Inline `Filled by GForm Autofill` bar, per-field `Reset`, and global `Reset page` |
| Async `V68bde` dropdown selection, radio/checkbox `<label>` fallback, `input`/`change` events | Inline `Suggestions:` chips and `Always` pin (aliases are edited in Zen and baked in on regenerate) |
| Name split/join, 10-digit phone cleanup, `BLOCK` uppercase, `"4"` → `"4th year"`, `/` and `|` dual-label split, parenthetical stripping, one-to-one duplicate guard, and core custom aliases | Typewriter/spotlight animations (shows a small `Filled N` toast instead), typo tolerance, validator-range score checks, option-overlap guess on unlabeled questions, and `paragraph`/`date` inputs |

## Setup on Chrome on Android

1. Open **Profile and settings → Backup** in Zen Browser.
2. Check that the **Chrome on Android** size line says it fits within Chrome Android's 5,000-character limit.
3. Click **Copy bookmarklet** (plain JS with real `=>` and `"`).
4. Send the copied text privately to your phone (for example Quick Share, a `.txt` file on Drive, or self-chat).
   - Avoid public paste/snippet sites because the bookmarklet embeds your profile values, and many snippet tools also truncate at 10,000 characters.
5. In Chrome on Android, bookmark any page, tap **Edit**, rename it to `GForm` (or `gf`), clear the URL, and paste the bookmarklet text. Verify:
   - Starts with `javascript:` **once** (not missing and not `javascript:javascript:`).
   - Uses `=>` and `"` (no `&gt;` or `&quot;`).
   - Ends with `})`
6. **To fill a form:** open `docs.google.com/forms/...`, tap the **address bar**, type `GForm`, and tap the suggestion with the **star icon**.
   - On multi-section forms, tap **Next**, then run `GForm` again from the address bar on the next page.

## Common pitfalls

- **Do not copy from the downloaded `.html` file.** Netscape bookmark HTML escapes `>`, `<`, `&`, and `"` into `&gt;`, `&lt;`, `&amp;`, and `&quot;`, which inflates file size (~10 KB on disk) and causes JavaScript syntax errors if pasted directly into a bookmark URL. Use `.html` only with desktop Chrome's **Import bookmarks** (and drag the imported bookmark from **Bookmarks bar** into **Mobile bookmarks** if testing Chrome Sync).
- **Do not tap it from the Bookmarks menu.** Chrome on Android does not run `javascript:` bookmarklets in the active page's context when launched from the Bookmarks menu; always launch from the address bar autocomplete suggestion.
- **No external script loader workaround.** Google Forms enforces a strict `Content-Security-Policy` blocking external `<script src>` injection and `eval()`, so inline JavaScript is required.
