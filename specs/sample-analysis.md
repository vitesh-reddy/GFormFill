# Sample Forms Analysis (Anonymized)

**Last Updated:** 2026-12-29  
**Sources:**
- `assets/gform1.html` — Fee Payment form (multi-page, institutional domain; previously `gform.html`)
- `assets/gform2.html` — Hostel Arrival form (institutional domain)
- `assets/gform3.html` — Placement / Internship EOI form (institutional domain)
- `assets/gform4.html` — External Internship Application form (multi-page, Page 1 of 2)

> **Privacy Note:** All personal values, transaction IDs, Drive file IDs, and form URL tokens are intentionally omitted.

## 1. Key Takeaway: What Is Actually Repetitive?

Across 4 real college/placement forms, **one-off fields** (UTR, receipt, arrival time) are rare. The **truly repetitive fields** fall into three groups:

1. **Core Identity & Contact (almost every form):** Name, Roll No, Gender, Phone/Mobile, Email (college vs personal vs account checkbox).
2. **Academic Status (most forms):** Year of Study (`4th year` / `UG4`), Branch (`CSE` / `Computer Science`), College Name, Graduation/Passing Year (`2027`), Hostel & Room No (admin/hostel forms).
3. **Placement / Internship Profile (very common in placement season):** Alternate Contact, Residential Address, Current Location, B.Tech CGPA, 12th % or CGPA, 10th % or CGPA, Certifications, Major Projects, Areas of Interest, Publications, Resume upload (reminder only).

## 2. Exact Wording & Option Variations Across All 4 Forms

| Canonical Key | `gform1.html` (Fee) | `gform2.html` (Hostel) | `gform3.html` (Placement EOI) | `gform4.html` (External Intern) |
| --- | --- | --- | --- | --- |
| `emailCheckbox` | Record-email checkbox | Record-email checkbox | *(none)* | *(none)* |
| `email` (generic) | — | — | — | Built-in `"Email"` (`input[autocomplete="email"]`, **no `data-params`!**) |
| `collegeEmail` | — | — | `"College Email ID"` (type `0`, email validator) | — |
| `personalEmail` | — | — | `"Personal Email ID"` (type `0`, email validator) | — |
| `fullName` | `"Full Name"` | `"Name"` | `"Name of the Student"` | `"Your Full Name"` |
| `rollNo` | `"Roll No "` *(trailing space)* | `"Roll No"` | `"Roll Number"` | — |
| `gender` | `"Gender"` (`Male`, `Female`) | — | `"Gender"` (`Male`, `Female`, `Other`) | — |
| `phone` | `"Mobile no"` | `"Phone No"` | `"Contact Number"` *(regex 10-digit)* | `"Contact Mobile"` *(num 10-digit)* |
| `altPhone` | — | — | `"Alternative Contact number"` *(optional, regex 10-digit)* | — |
| `yearOfStudy` | `"Year "` (`1st year`..`4th year`) | `"Year"` (`UG1`..`UG4`) | — | — |
| `graduationYear` | — | — | — | `"Year of passing of Graduation "` *(num)* |
| `branch` | `"Branch "` (dropdown: `CSE`, `ECE`, `AI&DS`) | — | `"Branch"` (radio: `Computer Science`, `Electronics and Communication`, `AI & DS`) | `"Branch of graduation\u003cbr\u003e"` (**short text `type 0`!**) |
| `collegeName` | — | — | — | `"Name of college (graduation, post graduation)"` |
| `address` | — | — | — | `"Residential Address"` (**paragraph `type 1`**) |
| `currentLocation` | — | — | — | `"Current location "` (type `0`) |
| `hostel` | — | `"Hostel"` (radio: `BH1`–`BH5`, girls hostels/flats) | — | — |
| `roomNo` | — | `"Room No"` (type `0`) | — | — |
| `btechCgpa` | — | — | `"B.Tech CGPA"` (desc: `"Out of 10"`, validator `0.0–10.0`) | — |
| `twelfthScore` | — | — | `"12th % or CGPA"` (desc: number only, validator `0.0–100.0`) | — |
| `tenthScore` | — | — | `"10th % or CGPA"` (desc: number only, validator `0.0–100.0`) | — |
| `certifications` | — | — | `"Certifications"` (paragraph, `"Write NA if none."`) | — |
| `projects` | — | — | `"Major Projects"` (paragraph) | — |
| `interests` | — | — | `"Areas of Interest"` (paragraph) | — |
| `publications` | — | — | `"Publications"` (paragraph, `"Write NA if none."`) | — |
| `fileUpload` | *(later page)* | Fee receipt (`type 13`) | `"Upload Resume"` (`type 13`) | — |

## 3. Critical Disambiguation Traps Discovered (Priority #1!)

These are real sibling fields where naive keyword/fuzzy matching **WILL fill the wrong answer**:

1. **`Branch of graduation` vs `Branch of Post graduation?`** (`gform4.html`) — Both share `"branch"` + `"graduation"`! Only the negative token **`post`** separates them.
2. **`Year` (year of study: `4th year`/`UG4`) vs `Year of passing of Graduation` (`2027`) vs `Year of passing of post Graduation?` (blank)** (`gform1`, `gform2`, `gform4`) — Same word `"year"`, completely different meanings and types!
3. **`Contact Number` vs `Alternative Contact number`** (`gform3.html`) — Must NOT put primary phone into alternative contact field unless explicitly mapped to `altPhone`.
4. **`College Email ID` vs `Personal Email ID` vs generic `Email`** (`gform3`, `gform4`) — Qualifier tokens `college`/`personal` must override generic `email`.
5. **`Name` vs `Name of college (...)`** (`gform2`, `gform4`) — Both contain `"name"`! A naive substring match on `"name"` would put the student's name into the college name box! (Also watch out for future `"Father's Name"`, `"Mother's Name"`, `"Company Name"`, `"School Name"`!)
6. **`Mobile no` / `Phone No` / `Contact Number` / `Contact Mobile`** — Zero shared words between `"Mobile no"` and `"Contact Number"`! Requires explicit synonym cluster + validator hint.
7. **Same concept, 3 different widget types:** `Branch` appears as a **dropdown (`3`)**, a **radio group (`2`)**, AND a **short text input (`0`)**!

## 4. Google Forms DOM & Validator Findings

### Un-parameterized Built-in Email Field (`gform4.html`)
- Google Forms' "Collect email addresses (Responder input)" renders as `<div role="listitem">` **without** class `.Qr7Oae` and **without** `data-params`.
- Contains `input[type="email"][autocomplete="email"]` inside `div[jscontroller="v4y9Mc"]`.
- Our DOM scanner **must** handle this separately alongside the header email-record checkbox (`div[role="checkbox"][jsname="MPu53c"]`) and `data-params` questions.

### Question Type Codes Observed

| Code | Widget | DOM Control |
| --- | --- | --- |
| *(header checkbox)* | Record domain email | `div[role="checkbox"][jsname="MPu53c"]` |
| *(built-in input)* | Responder email | `input[type="email"][autocomplete="email"]` |
| `0` | Short answer | `input[type="text"\|"email"\|"number"][jsname="YPqjbf"]` |
| `1` | Paragraph | `textarea[jsname="YPqjbf"]` |
| `2` | Multiple choice (radio) | `div[role="radiogroup"]` → `div[role="radio"][data-value]` |
| `3` | Dropdown (ARIA listbox) | `div[role="listbox"][jsname="W85ice"]` → `div[role="option"][data-value]` |
| `9` | Date picker | `input[type="date"][jsname="YPqjbf"]` |
| `10` | Time picker | Hour/Min `input[type="text"]` + AM/PM `div[role="listbox"]` |
| `13` | File upload | `div[role="button"][jsname="mWZCyf"]` (highlight reminder only) |

### Validation Metadata Embedded in `data-params`
`data-params` includes Google Forms' validation rules at index `4` of the entry array:
- `[2, 102, null, "Enter a valid email address"]` → email format
- `[4, 301, ["^[0-9]{10}$"], "Enter a 10-digit mobile number"]` → regex match (must strip `+91`/spaces/hyphens!)
- `[1, 9, null, "Please enter a 10 digit mobile number"]` → numeric only
- `[1, 7, ["0.0", "10.0"], "Enter a number between 0 and 10"]` → numeric range (detects CGPA scale!)
- `[1, 7, ["0.0", "100.0"], "Enter a number between 0 and 100"]` → numeric range (strip `%` symbol, prefer percentage scale!)

### Text Quirks Observed
- Trailing spaces (`"Roll No "`, `"Year "`, `"Branch "`, `"Current location "`).
- Double spaces (`"B4  Girls Flat"`).
- Inline HTML tags inside `data-params` titles (`"Branch of graduation\u003cbr\u003e"`).
- Typos (`"Are your eligible..."`, `"I here by..."`).
- Conditional branching IDs embedded in options (`"No"` → `-3` submit form, `"Yes"` → section ID).
- Multi-page progress indicator (`Page 1 of 2`, `Next` button `jsname="OCpkoe"` vs `Submit` `jsname="M2UYVd"`).
- Note on `data-params` HTML entities: when reading raw attributes in JS via `el.getAttribute('data-params')`, HTML entities (`&quot;`) are already decoded, and `\u003cbr\u003e` decodes cleanly during JSON parsing (with a safe fallback regex/DOM title reader if `JSON.parse` fails).

## 5. Live Zen Browser Test Findings (2026-12-29)

1. **`Course (B.Tech/M.Tech/MS)` (checkbox `type 4`, option `B.Tech`)** — Previously missing from schema, AND parenthetical `/M.Tech/` would have triggered `mtech` negative tokens without stripping choice-enumeration parentheticals first. Fixed via `course` schema + `stripOptionParentheticals()`.
2. **`Discipline/Stream` (radio `type 2`, options `CSE`, `ECE`, `AI & DS`)** — Matched `branch` cleanly, **but bare `.click()` left the radio visually unchecked while still painting a green border!** Fixed by simulating `mousedown` → `mouseup` → `click` (omitting `view` for Gecko Xray safety), falling back to associated `<label>`, and **verifying `aria-checked === "true"`** before marking `auto-filled`.
3. **Split names & broad real-world fields** — Added `firstName`, `middleName`, `lastName` (with mutual auto-derivation to/from `fullName`) and `BLOCK`/`CAPITAL` auto-uppercase; rolled back irrelevant non-college fields (`D-023`).
4. **Video capture: `Branch *` & `Year *` dropdowns stuck on `Choose` (2026-12-29)** — Real Google Forms renders static inert options in `jsname="d9BH4c"` (no click handler!) and asynchronously clones interactive options into `jsname="V68bde"` when opened. Our old fallback clicked `d9BH4c` before `V68bde` populated, and the `MutationObserver` re-triggered on `V68bde` DOM mutations causing an open/close flicker loop. Fixed in `filler.ts` + `runner.ts` (`D-025`).
