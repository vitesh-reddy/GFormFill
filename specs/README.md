# Specs Index

> Living documentation for **GForm Automation**. Every discussion point, requirement, open question, idea, and decision is recorded here.

For setup, usage, and architecture overviews, start at the root [README.md](../README.md) and [docs/](../docs/ARCHITECTURE.md).

**Current Phase:** Phase 1 & Phase 2 Complete (Zen Browser Extension + Chrome on Android Bookmarklet working)  
**Last Updated:** 2026-12-29

## Documents

| File | Purpose | Status |
| --- | --- | --- |
| [requirements.md](./requirements.md) | Problem statement, priorities, confirmed functional & non-functional requirements | Confirmed |
| [ideas.md](./ideas.md) | Solution approaches, mobile Chrome reality check, and selected direction | Decided (Hybrid single-core) |
| [decisions.md](./decisions.md) | Confirmed decisions log (`D-001`–`D-037`) | Active |
| [sample-analysis.md](./sample-analysis.md) | Anonymized technical analysis of local sample forms | Complete |
| [architecture.md](./architecture.md) | Initial Phase 1 architecture notes (see also [docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md)) | Complete |
| [design.md](./design.md) | Popup, Options UI, inline bars (Shadow DOM), palette, and smooth fill spec | Complete |
| [plan.md](./plan.md) | Phased implementation roadmap (Phase 1: Core + Zen; Phase 2: Chrome on Android) | Active |

## Maintenance Convention

- All decisions get a dated entry in `decisions.md` with context and rationale.
- **No personal data (PII)** is copied from `assets/` into `specs/`, `docs/`, `src/`, or `tests/`.
- `assets/`, exported JSON backups, and downloaded bookmarklet HTML files are gitignored.
- Profile values are entered via the Options UI or JSON import (never hardcoded).
