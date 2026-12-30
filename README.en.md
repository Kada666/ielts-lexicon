# IELTS Lexicon

**Turn words you recognise into vocabulary you can recall and use.**

[Open the app](https://kada666.github.io/ielts-lexicon/) · [简体中文](README.md) · **English** · [Technical guide, in Chinese](docs/technical-guide.zh-CN.md)

> Unified public edition: application code and Markdown vocabulary notes are public; handwritten source images are excluded. Each user keeps review history, personal edits and settings in their own browser.

![IELTS Lexicon learning dashboard](docs/screenshots/desktop.png)

> The screenshot uses an isolated test database. The app does not upload personal study records or guarantee an exam score.

## Purpose

IELTS Lexicon is a local-first, offline-capable vocabulary study system for learners who already recognise much of an English vocabulary book but still need to strengthen unfamiliar words, uncertain recall and less familiar meanings.

It starts with a personal screening workflow for a 50-List IELTS vocabulary book: skip words already known, mark unfamiliar words with **○**, mark uncertain words with **△**, and gradually turn handwritten notes into a reviewable personal collection. The original learning context is preparation for IELTS Academic with a target of 6.5. Vocabulary from listening, reading, writing and speaking practice can also be added.

## Problems it addresses

| Problem | Approach |
| --- | --- |
| Relearning whole lists wastes time when most words are already familiar | Collect personal weak spots and preserve the original List and ○ / △ classification |
| Recognition after seeing an answer does not ensure independent recall | Show English first, reveal the meaning and memory cue, then record a self-rating |
| Handwritten lists become scattered and hard to update | Keep source images and an editable Markdown master with repeatable JSON generation |
| Generic memory tricks do not suit everyone | Edit personal word-part explanations, sound cues, associations and stories |
| It is unclear when to review again | Schedule reviews from Forgot / Uncertain / Remembered ratings |
| Imports may overwrite progress or personal notes | Separate base content, personal overrides, scheduling state and history; merge duplicate words across Lists |
| Long-term use should not require an account or paid backend | Use browser storage, an offline app shell and complete JSON backups |

## Features

- **Recall-first flashcards:** multiple Chinese meanings, a preferred memory cue, useful collocations and a short example. Touch and keyboard support.
- **Six memory-cue types:** etymology, morphology, onomatopoeia, phonetic association, free association and word families. Historical claims and creative associations have distinct labels and review states.
- **Vocabulary preview:** desktop rows show words on the left and meanings on the right. Hover to reveal a meaning, adjust the reading size, or select a word to edit it.
- **Basic spaced repetition:** shorter initial intervals for unfamiliar words, longer intervals after successful recall and shorter intervals after forgetting. V1 uses a simple tested scheduler, not FSRS.
- **Daily review** defaults to flashcards with a 30-minute target, adjustable up to 90 minutes on each device. Short batches adapt to your pace and allow up to five new words per day when time permits.
- **Review order** mixes due retries, long-unseen words, mastery checks, assisted recall and routine reviews within the selected List. The retry weight increases from 20% up to 45% under pressure or 55% near the end of the daily goal. Empty groups yield their places. Saved rounds keep their order.
- **Manual ratings** use a ten-minute wait for the first two consecutive misses, then 30 and 60 minutes. After a miss the next assisted interval starts at 3, 6, 12, 24 or 48 hours for gaps below 30 minutes, from 30 minutes, 6 hours, one day or three days respectively. Direct recall doubles the base. Repeated misses cap recovery. A mature card retains partial credit after a single lapse.
- **Direct recall practice** targets repeated reliance on cues or a return from direct to assisted recall. Due mastered words await verification. Daily batches can sample a mastered word within one day of its due time after at least 90% of its interval, at most once per 20 ratings.
- **Dashboard** counts each word’s first manual rating per local day over 7, 14 or 30 days. The seven-day workload shows new arrivals starting tomorrow. The optional model curve shows the trend if study stops.
- **Weekly review check** reconstructs Monday–Sunday reports and a rolling seven-day view from local history. It compares overdue words unseen for 14 days, timely retries, coverage against the current library, consecutive initials, assisted-to-direct transitions, lapses on mastered words and observed versus predicted recall. Expand each item for sample sizes and alert criteria. Download the summary as Markdown. A retry needs a full 30-minute observation window with consecutive manual ratings at most five minutes apart and a wait shorter than 30 minutes. Reports recompute after offline gaps or delayed sync without extra cloud requests or scheduling changes.
- **Compatibility**. New manual event IDs use the `card1_` namespace with suffix `ca12da7e0002` for the updated rule, and daily rounds use UUID v8 subtype `8da1`. Legacy and quiz events retain their rules. Refresh all devices. Ratings and round handoff use the same incremental sync protocol. Time to first reveal and foreground study time are separate, pause during edits and focus loss, and never decide a manual grade. With progress sync enabled, both durations travel with each manual grade. Today's total includes recall time once across devices. The target stays local. Full JSON backups include both durations and the target.
- **Portable data:** complete JSON backup and restore, incremental JSON import and CSV vocabulary export.
- **Offline study:** after caching, reload, reveal cards, rate recall and save progress without a network connection.

## Get started

Open **[IELTS Lexicon](https://kada666.github.io/ielts-lexicon/)**. There is one public repository and one shared app URL. The same code can also run locally.

1. Open the initial vocabulary review to preview **873 candidates from Lists 1 to 21**. Merge new words and notes from the dashboard via **更新词库与笔记**, or select List 21 on the import page to review it on its own. The dial covers Lists 1 to 50 and marks lists that are awaiting transcription.
2. Compare the transcription with the Markdown notes, check spelling and classification, then confirm import. Additional Lists can be checked separately.
3. Start a session: recall → reveal → read the meaning and cue → rate.
4. Add personal memory cues and export complete backups regularly.

**Moving from localhost:** export a complete JSON backup from the original local app and restore it on the hosted app. Storage is separate for each website origin, browser and device; it is not automatically synced.

### Install and use offline

Use a supporting desktop browser's installation option, or Safari's **Add to Home Screen** on iPad / iPhone. The first visit needs connectivity. Wait for the offline-ready indicator before disconnecting. The app requires HTTPS or localhost for offline caching; ordinary LAN HTTP is not an iPad installation solution.

Clearing site data or browser storage eviction can remove records. Installation does not replace backups. See the [technical guide](docs/technical-guide.zh-CN.md) for details.

### Run locally

Requires Node.js 22.12+.

```sh
npm ci
npm run build
npm run preview -- --port 4173 --strictPort
```

Open `http://127.0.0.1:4173/`. On Windows, `start-lexicon.cmd` builds and runs the local server. Use `npm run dev` for development; offline checks require the production build.

## Source data and expansion

The twenty-one handwritten screening sheets are transcribed under `data/notes/`. The public repository contains the transcriptions. Counts reflect the words selected during screening.

| List | ○ Unfamiliar | △ Uncertain | 练 Practice | Candidates |
| --- | ---: | ---: | ---: | ---: |
| 1 | 14 | 10 | 0 | 24 |
| 2 | 15 | 10 | 0 | 25 |
| 3 | 28 | 15 | 0 | 43 |
| 4 | 28 | 19 | 0 | 47 |
| 5 | 27 | 18 | 0 | 45 |
| 6 | 19 | 18 | 0 | 37 |
| 7 | 27 | 16 | 0 | 43 |
| 8 | 25 | 13 | 0 | 38 |
| 9 | 27 | 19 | 0 | 46 |
| 10 | 22 | 20 | 0 | 42 |
| 11 | 22 | 14 | 0 | 36 |
| 12 | 27 | 16 | 0 | 43 |
| 13 | 29 | 21 | 0 | 50 |
| 14 | 25 | 17 | 0 | 42 |
| 15 | 25 | 21 | 0 | 46 |
| 16 | 17 | 22 | 0 | 39 |
| 17 | 24 | 12 | 0 | 36 |
| 18 | 29 | 22 | 0 | 51 |
| 19 | 28 | 18 | 0 | 46 |
| 20 | 37 | 16 | 0 | 53 |
| 21 | 25 | 18 | 0 | 43 |
| Unique words | 520 | 353 | 0 | 873 |

The twenty-one detailed notebooks contribute **526 handwritten memory cues** with word parts, hooks, recall steps, and related words. Edit the [Markdown notebooks](data/notes/) to update them. Separate import files cover [Lists 3 and 4](data/vocabulary.list_03_04.json), [List 5](data/vocabulary.list_05.json), [List 6](data/vocabulary.list_06.json), [List 7](data/vocabulary.list_07.json), [List 8](data/vocabulary.list_08.json), [List 9](data/vocabulary.list_09.json), [List 10](data/vocabulary.list_10.json), [List 11](data/vocabulary.list_11.json), [List 12](data/vocabulary.list_12.json), [List 13](data/vocabulary.list_13.json), [List 14](data/vocabulary.list_14.json), [List 15](data/vocabulary.list_15.json), [List 16](data/vocabulary.list_16.json), [List 17](data/vocabulary.list_17.json), [List 18](data/vocabulary.list_18.json), [List 19](data/vocabulary.list_19.json), [List 20](data/vocabulary.list_20.json), and [List 21](data/vocabulary.list_21.json). [Vocabulary audit](data/import_review.md)

Transcriptions in `vocabulary.pending.json` enter the browser's collection after review and confirmation. Definitions, phonetics, examples and mnemonics retain their own review states. The handwritten 续 in Lists 4, 5, and 7 continues the unfamiliar-word column.

```text
Text notes → Candidate Markdown → Human review
                                           ↓ npm run build:data
                              JSON → Confirmed import → IndexedDB
```

The schema supports all 50 Lists and other sources without an invented List number. See the [review checklist](data/import_review.md), [master vocabulary](data/vocabulary_master.md) and [external-source example](data/external-source.example.json).

## Data ownership

The active database lives in the current browser's **IndexedDB**. Guests can review offline. Timed review uses four choices and records actual response time with provisional 5 s and 10 s cutoffs. Configured deployments can offer opt-in review synchronization via Firebase. [Firebase setup](docs/firebase-sync.zh-CN.md)

A **complete JSON backup** preserves words, personal overrides, scheduling states, all review events and settings. CSV is for inspection, not restoring history. Restoring replaces current device data, with explicit confirmation and a download of its current backup first. V1 does not merge independently edited histories from multiple devices.

## Technology and validation

React · TypeScript · Vite · IndexedDB / idb · Service Worker · PWA.

```sh
npm test             # Data, deduplication, scheduling, backup and migration
npm run build        # Markdown conversion, type checking and production build
npm run test:e2e     # Isolated Chrome: import, edit, rate, restore and offline
```

The app passed **20 unit tests and 12 browser tests**, including timed review, local event reconciliation and offline reload. Live two-device sync is verified after provisioning the Firebase project. [Verification record](docs/verification.md)

GitHub Actions tests, builds and deploys the unified Pages app after a push to `main`. See the [Firebase setup guide](docs/firebase-sync.zh-CN.md) for the build variable and account-scoped security rules.

## One app, independent browser data

Only one public repository and app URL are maintained. App updates never upload or reset browser study data. Importing an updated base vocabulary requires confirmation. Different browser profiles and devices have separate IndexedDB databases; people sharing the same profile also share that site storage.

The public repository starts with clean history, without original handwritten images or previous Git commits. The former private repository is a historical archive, not a second development or deployment target.

## Mobile reading and pronunciation

The phone collection puts the word on the left and meanings on the right, with compact initial-level symbols and source labels. Scrolling loads more words automatically. Study cards focus on the word, pronunciation, meaning and preferred memory cue. Previous/next does not record a rating; already-rated cards can be revisited without duplicate ratings. Hold a memory cue for 550 ms or tap Edit to change it.

Tap the phonetic text or speaker for device speech synthesis, requesting en-GB and preferring a local UK voice. Offline speech requires an installed local UK voice; ordinary offline study and ratings remain available without it. This is not an official IELTS audio recording. See [interaction and audio details](docs/mobile-reading.md).
