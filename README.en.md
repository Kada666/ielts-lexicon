# IELTS Lexicon

[Open the app](https://kada666.github.io/ielts-lexicon/) · [简体中文](README.md) · [Technical guide in Chinese](docs/technical-guide.zh-CN.md)

IELTS Lexicon is a flashcard app for Chinese speakers preparing for IELTS. Save unfamiliar words and your own memory cues, then practise recalling the Chinese meanings. The app schedules each word based on **how you remembered it** and how long it has been since you last saw it. The interface is in Simplified Chinese.

**Lists 1–21 · 873 unique words · 526 transcribed memory cues** · [Browse the notes](data/notes/)

![Dashboard showing the daily study goal, words due and seven days of recall results](docs/screenshots/desktop.png)

*This screenshot uses simulated reviews. You can study without an account and enable sync when you need it.*

## Why two correct answers can lead to different review dates

Take **astrology**. Recall the meaning before revealing the card, then rate yourself. On regular flashcards, the app records the time you took and leaves the rating to you.

| What happened before you flipped the card? | Rating | What happens next? |
| --- | --- | --- |
| You immediately thought of 占星术. | 直接想起 · Direct recall | Under the same conditions, the next review is further away. |
| You worked it out from astro- (stars) and -logy (study). | 联想想起 · Assisted recall | The word returns sooner so you can try recalling it directly. |
| You drew a blank or confused it with astronomy. | 想不起来 · Missed | After a first miss, you can retry in as little as 10 minutes. |

## A typical study week

- **Fit review into your day.** The daily goal defaults to 30 minutes, with options from 15 to 90 minutes. Short rounds adapt to your pace, mix recent misses with older words and spread out words with the same initial.
- **Keep your notes on the card.** Press and hold a cue to edit word parts, a mnemonic or related words. In the vocabulary view, reveal hidden meanings one at a time.
- **Switch devices mid-round.** Once progress has synced, you can rate 18 cards on your computer and continue with card 19 on your phone. Both sessions count towards your daily study time.
- **Check your progress.** Weekly reports show how many overdue words have gone unseen for two weeks and how often assisted recall turns into direct recall. Browse past weeks or download a Markdown report.

<details>
<summary>Explore scheduling, rating intervals and weekly metrics</summary>

- **Recall-first flashcards.** Reveal the meaning and your preferred cue, tap the pronunciation or edit your mnemonic. Examples and collocations are available in the word editor.
- **Optional timed quiz.** Choose from four answers. A correct response under five seconds counts as fast, a correct response from five to under ten seconds counts as hesitant, and ten seconds without a response counts as a timeout. The timer pauses when the window loses focus.
- **Six memory-cue types:** etymology, morphology, onomatopoeia, phonetic association, free association and word families. Historical claims and creative associations have distinct labels and review states.
- **Vocabulary preview:** desktop rows show words on the left and meanings on the right. Hover to reveal a meaning, adjust the reading size, or select a word to edit it.
- **Daily review** defaults to flashcards with a 30-minute target, adjustable up to 90 minutes on each device. Short batches adapt to your pace and allow up to five new words per day when time permits.
- **Review order** mixes due retries, long-unseen words, mastery checks, assisted recall and routine reviews within the selected List. The retry weight increases from 20% up to 45% under pressure or 55% near the end of the daily goal. Empty groups yield their places. Saved rounds keep their order.
- **Manual ratings** use a ten-minute wait for the first two consecutive misses, then 30 and 60 minutes. After a miss the next assisted interval starts at 3, 6, 12, 24 or 48 hours for gaps below 30 minutes, from 30 minutes, 6 hours, one day or three days respectively. Direct recall doubles the base. Repeated misses cap recovery. A mature card retains partial credit after a single lapse.
- **Direct recall practice** targets repeated reliance on cues or a return from direct to assisted recall. Due mastered words await verification. Daily batches can sample a mastered word within one day of its due time after at least 90% of its interval, at most once per 20 ratings.
- **Dashboard** counts each word’s first manual rating per local day over 7, 14 or 30 days. The seven-day workload shows new arrivals starting tomorrow. The optional model curve shows the trend if study stops.
- **Weekly review check** reconstructs Monday–Sunday reports and a rolling seven-day view from local history. It compares overdue words unseen for 14 days, timely retries, coverage against the current library, consecutive initials, assisted-to-direct transitions, lapses on mastered words and observed versus predicted recall. Expand each item for sample sizes and alert criteria. Download the summary as Markdown. A retry needs a full 30-minute observation window with consecutive manual ratings at most five minutes apart and a wait shorter than 30 minutes. Reports recompute after offline gaps or delayed sync without extra cloud requests or scheduling changes.
- **Compatibility**. New manual event IDs use the `card1_` namespace with suffix `ca12da7e0002` for the updated rule, and daily rounds use UUID v8 subtype `8da1`. Legacy and quiz events retain their rules. Refresh all devices. Ratings and round handoff use the same incremental sync protocol. Time to first reveal and foreground study time are separate, pause during edits and focus loss, and never decide a manual grade. With progress sync enabled, both durations travel with each manual grade. Today's total includes recall time once across devices. The target stays local. Full JSON backups include both durations and the target.
- **Portable data:** complete JSON backup and restore, incremental JSON import and CSV vocabulary export.
- **Offline study:** after caching, reload, reveal cards, rate recall and save progress without a network connection.

</details>

## Get started

1. [Open the app](https://kada666.github.io/ielts-lexicon/), choose **核对并导入初始词库** and confirm your selection. ○ marks unfamiliar words and △ marks uncertain ones.
2. Select **开始今日背诵** to start. To add material later, choose **更新词库与笔记** or pick a single List under **导入与备份**. The dial has 50 slots and marks Lists still awaiting transcription.
3. To switch devices, sign in to the same account under **学习设置** on both devices and select **同步本机进度** when prompted. Enable **同步个人联想** on both devices to share personal memory cues.

### Install and use offline

Use a supporting desktop browser's installation option, or Safari's **Add to Home Screen** on iPad / iPhone. The first visit needs connectivity. Check for **离线缓存已就绪** in **学习设置** before disconnecting. The app requires HTTPS or localhost for offline caching; ordinary LAN HTTP is not an iPad installation solution.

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

## Data and privacy

The repository contains code and transcribed vocabulary notes. Handwritten source images, personal reviews and account details stay out of the public project.

| Where | What is stored |
| --- | --- |
| Current browser | IndexedDB stores your collection, edits, reviews and settings. People sharing a browser profile share its site data. |
| Optional progress sync | Firebase syncs built-in vocabulary imports, ratings, study and recall times, and your unfinished flashcard round under your account. Each device computes weekly reports from merged reviews without extra cloud reads. |
| Optional mnemonic sync | Syncs personal memory cues, word parts and related words. Import custom words on each device separately. Personal definitions, daily targets and display settings stay local. |

**Backups and migration.** Export a complete JSON backup under **导入与备份** to preserve words, personal edits, scheduling history and settings. A restore downloads a backup of the current collection and asks for confirmation before replacing local data. Use this process to move from localhost to the hosted app. CSV exports are for inspection only.

## Technology and validation

React · TypeScript · Vite · IndexedDB / idb · Service Worker · PWA.

```sh
npm test             # Data, deduplication, scheduling, backup and migration
npm run build        # Markdown conversion, type checking and production build
npm run test:e2e     # Isolated Chrome: import, edit, rate, restore and offline
```

[GitHub Actions](https://github.com/Kada666/ielts-lexicon/actions) runs tests, builds the app and deploys it to GitHub Pages on pushes to `main`. For your own deployment, see the [Firebase setup guide](docs/firebase-sync.zh-CN.md) for the build variable and account access rules.

## Mobile reading and pronunciation

The phone collection puts the word on the left and meanings on the right, with compact initial-level symbols and source labels. Scrolling loads more words automatically. Study cards focus on the word, pronunciation, meaning and preferred memory cue. Previous/next does not record a rating; already-rated cards can be revisited without duplicate ratings. Hold a memory cue for 550 ms or tap Edit to change it.

Tap the phonetic text or speaker for device speech synthesis, requesting en-GB and preferring a local UK voice. Offline speech requires an installed local UK voice; ordinary offline study and ratings remain available without it. This is not an official IELTS audio recording. See [interaction and audio details](docs/mobile-reading.md).
