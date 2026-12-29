# Solution Ideas & Trade-offs

**Status:** Direction Selected — Hybrid Single-Core (WebExtension + Bookmarklet)  
**Last Updated:** 2026-12-29

## Selected Strategy

Because the user runs **Zen Browser (Windows / Gecko)** and **Chrome (Android)** with strict priorities (**no AI**, **autofill over suggestions**, **ultra-lightweight**, **strong uncertain-name matching**):

### Chrome Android Reality Check

- Standard **Google Chrome for Android does NOT support WebExtensions** or Tampermonkey userscripts.
- Client-side **Pre-filled URL web apps** cannot fetch Google Forms directly due to **CORS** and cannot read authenticated college-domain (`iiits.in`) forms without session cookies.
- Therefore, the only zero-server, 100% local ways to autofill inside **Chrome Android** directly are:
  1. **Self-contained `javascript:` Bookmarklet** executed inside the open Google Form tab (works on `iiits.in` login forms and multi-page forms, **no server/proxy**). *Caveats:* Chrome Android requires typing the bookmark name in the address bar and tapping it (direct tap in Bookmarks Manager won't execute JS), and we must verify bookmarklet max length on the user's Chrome Android build.
  2. *(Optional zero-compromise mobile alternative)* **Firefox for Android** — runs the **exact same WebExtension** as Zen Browser with true automatic fill on page load and zero extra taps.

### Chosen Approach: One Ultra-Lightweight Vanilla TypeScript Core → Two Targets

| Target | Runs On | How It Invokes | Footprint |
| --- | --- | --- | --- |
| **1. WebExtension (MV3)** | **Zen Browser (Windows)** *(also Firefox Android & Chromium browsers like Edge/Kiwi/Chrome Desktop)* | **Automatic fill on page load** (+ `Next` page transitions) + popup Re-fill button | Zero UI framework (vanilla HTML/CSS/TS); tiny memory footprint ideal for 8 GB RAM laptop & mobile |
| **2. Self-Contained Bookmarklet** | **Chrome on Android** | Tap address bar → type short keyword (e.g., `gf`) → tap bookmarklet | Single minified inline JS string embedding core matcher + profile + aliases; generated locally from extension Options page |

## Previously Evaluated Options (Archived for Reference)

- **Userscript only (Tampermonkey/Violentmonkey):** Still doesn't solve Chrome Android (no userscript support) and has worse UI than a lightweight extension for editing profile/aliases.
- **Native browser autofill / text expanders:** Cannot click Google Forms custom radios/listboxes or handle `"4th year"` vs `"UG4"` option synonyms.
- **Schema-only AI fallback (Option D):** Explicitly **rejected** (`no AI` requirement; also aligns with recruitment forms forbidding AI).
- **Pre-filled URL generator (Option E):** Blocked by CORS & `iiits.in` auth without a backend proxy; doesn't fit local-only zero-server constraint.
- **Semester payment snippet tray (Option F subset):** Deprioritized after inspecting `gform3.html` & `gform4.html` — core student + placement fields are the real repetitive set, not one-off payment receipts.
