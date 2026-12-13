# Flash Cards

A flash card study app that reads its cards from a Google Sheet and saves your progress back to it.

**Live app:** https://quanterius.github.io/flashcards/

> **Starting a new Claude session?** Say: *"Clone https://github.com/Quanterius/flashcards and read the README, especially Project status. I want to [your change]."*

---

## Project status (last updated December 2026)

**What's live and working**
- **Flash card mode:** flip cards (tap, swipe or keyboard), mark Got it / Missed it, confetti or ✕, results screen with "practice the ones I missed", progress saved to the sheet. **Start with** either side (e.g. English or Spanish), remembered per subject.
- **Test mode:** 4-option multiple choice and fill-in-the-blank questions (10 / 20 / all), instant feedback, review of missed questions, retake missed. Every finished test is logged to the sheet's **Test Results** tab.
- **Card editor (✎):** search, add, edit and delete cards and their test questions. Changes save straight to the sheet.
- Works offline (it queues progress and sends it later) and can be added to a phone's home screen.

**The Google Sheet ("Flash Cards" in the owner's Google Drive)**
- Two subject tabs:
  - **Bio Part B**: 81 Biology cards from Homework #6 (Mendelian genetics), Homework #7 (central dogma) and the Test 3 study guide.
  - **Adam Spanish**: about 100 Spanish vocabulary cards (A1 `English`, B1 `Spanish`). No test questions yet.
- All 81 Bio cards have test questions in columns G–L (41 fill-in-the-blank, 40 multiple choice), loaded with `importTests` from [`data/bio-tests.csv`](data/bio-tests.csv).
- **Test Results** tab: the test log (created by the app).

**The Apps Script messenger**
- **Version 4** is the current code (backed up in [`apps-script/Code.gs`](apps-script/Code.gs)). Web address: `apiUrl` in [`config.js`](config.js). Version 4 sends the column titles in A1 and B1 so the app can label the cards. Version 3 keeps the **Test Results** tab and `_` tabs private (before, anyone with the web address could read them), and stops two devices loading at the same moment from giving a new card two IDs.
- The passcode is in Script Properties (`PASSCODE`), not in the code.
- After any code change, follow the steps in **Changing the messenger** (under Making updates) (never *New deployment*, which changes the web address).

**Known quirks**
- One card (#3, "Why did the recessive trait disappear…") has the ID `3917396`, because Google Sheets dropped its leading zero. It works fine. IDs created from now on start with a letter, so this can't happen again.
- The old Homework #6 tab name `mendelian-genetics` may still be remembered on devices that used the app early on. The app switches to the first real tab automatically.
- If the sheet refuses a saved result (for example, its tab was renamed or its card deleted), the app now skips that one result and shows a red message, so it can't block the rest of the progress from saving. "Google is busy" errors and being offline are still retried later.

**Next up (see [Ideas for later](#ideas-for-later))**
- The planned **typed or spoken answers, graded by AI against key points**. Its full design and cost estimate are below.
- Picking a name for the app.

---

## How it works (the big picture)

There are three pieces:

| Piece | Where it lives | What it does |
|---|---|---|
| **The sheet** | Your Google Drive: the "Flash Cards" spreadsheet | Stores the cards. **Each tab is one subject.** |
| **The messenger** (Apps Script) | Inside the sheet: *Extensions → Apps Script* | Hands cards to the app and saves changes (progress, edits) back to the sheet. A copy of its code is in [`apps-script/Code.gs`](apps-script/Code.gs). |
| **The app** | This GitHub repository, hosted free by GitHub Pages | The flash cards you see and use. |

```
  Phone / computer            Google                       Google Sheet
 ┌───────────────┐  asks for  ┌──────────────────┐ reads/ ┌──────────────┐
 │  The app      │ ─────────► │  Apps Script     │ writes │  Bio Part B  │
 │ (GitHub Pages)│ ◄───────── │  "messenger"     │ ◄────► │  (more tabs) │
 └───────────────┘   cards    └──────────────────┘        └──────────────┘
```

- **Reading** cards needs nothing.
- **Changing** anything (progress, adding/editing/deleting cards, test results) needs the **passcode**. It is stored in the Apps Script's **Script Properties** (Apps Script editor → ⚙ Project Settings → Script Properties → `PASSCODE`), *not* in the code and *not* on GitHub. Each device asks for it once (⚙ Settings) and remembers it.
- The app keeps a copy of the cards on each device, so it still opens offline. Progress made offline is saved on the device and sent to the sheet when you're back online (the yellow number on ⚙ shows how many are waiting).

---

## The sheet layout

Each tab = one subject. The tab's name is the subject name in the app.

| A: Question | B: Answer | C: ID | D: Correct | E: Missed | F: Last Studied |
|---|---|---|---|---|---|
| *you type* | *you type* | *app fills in* | *app fills in* | *app fills in* | *app fills in* |

Test mode columns (optional, one test question per card):

| G: Test Type | H: Test Question | I: Test Answer | J: Wrong 1 | K: Wrong 2 | L: Wrong 3 |
|---|---|---|---|---|---|
| `choice` or `blank` | The test question. For `blank`, put `____` where the blank goes. Empty = use column A. | The correct option | A wrong option | A wrong option | A wrong option |

- Row 1 is the header row. **The titles in A1 and B1 name the two sides of the cards** (e.g. `English` and `Spanish`): the app shows them on the cards, in the card editor and in the **Start with** choice. Leave them as `Question` and `Answer` for ordinary question cards.
- Answers can be long and can have line breaks (in a cell, press **Ctrl+Enter** for a new line).
- **Don't edit or delete column C (ID).** It's how the app keeps track of each card. Blank IDs are filled in automatically.
- To reset progress for a card, clear its Correct / Missed / Last Studied cells.
- A card is **mastered** when Correct − Missed ≥ 3 (change `masteryLead` in `config.js`). Test answers count toward this too.
- A card with an empty Test Answer (column I) is left out of tests.
- The **Test Results** tab is created automatically the first time a test is finished. It logs the date, subject, score and which questions were missed. It doesn't appear as a subject in the app, and neither does any tab whose name starts with `_`.

---

## Common tasks

### Add a new subject
1. In the sheet, add a new tab (the **+** at bottom-left) and name it, e.g. `Chemistry`.
2. Type `Question` in A1 and `Answer` in B1 (or the names of the two sides, like `English` and `Spanish`), then add cards below.
   *Or import a CSV file: File → Import → Upload → "Insert new sheet(s)".*
3. In the app, tap **⟳**. The new subject appears in the Subject list.

### Add or fix cards
- In the app: tap **✎**, then tap a card to edit/delete, or **+ Add card**.
- Or edit the sheet directly, then tap **⟳** in the app.

### Turn homework into cards with Claude
Give Claude the file (PDF or Word) and ask it to convert it into a two-column `Question,Answer` CSV, check the answers for mistakes, and skip anything that needs tables or images. Then import the CSV into the sheet (File → Import → Upload → "Append to current sheet" or "Insert new sheet(s)"). When appending, delete any extra `Question | Answer` header row that lands in the middle.

### Add test questions
- In the app: **✎** → tap a card → open **📝 Test question** → choose the type, then fill in the question, the correct option and 3 wrong options.
- Or type them into columns G–L of the sheet.
- Tip: make the wrong options believable and about the same length as the right one, so the answer can't be guessed from its length. The app shuffles the 4 options every time.
- For a whole new set: ask Claude to write a CSV like [`data/bio-tests.csv`](data/bio-tests.csv) (columns ID, Test Type, Test Question, Test Answer, Wrong 1–3, matched to the card IDs). Put it in this repository, point `TESTS_URL` in the Apps Script at it, and run **importTests** from the Apps Script editor. It only fills cards that don't already have a test question.

### Change the app's name
Edit `name` in [`config.js`](config.js), and `name` / `short_name` in [`manifest.webmanifest`](manifest.webmanifest). Then publish (see below).

### Forgot or want to change the passcode
Open the sheet → Extensions → Apps Script → **⚙ Project Settings** (left side) → **Script Properties** → edit `PASSCODE` → **Save script properties**. You don't need to redeploy. Then enter the new passcode in ⚙ on each device.

---

## Making updates

### Changing the app (this repository)
The easiest way: open Claude Code and say something like:

> Clone https://github.com/Quanterius/flashcards and read the README. I want to [describe the change].

Claude can make the change, test it, and push it. GitHub Pages republishes automatically about a minute after a push. On your phone, close and reopen the app to get the new version.

By hand: edit a file on github.com (open the file → ✏️ pencil icon → **Commit changes**). The site updates within a minute or two.

### Changing the messenger (Apps Script) ⚠️ important
When Claude changes the messenger, it updates [`apps-script/Code.gs`](apps-script/Code.gs) in this repository. The live copy in your Google Sheet doesn't change until you paste it in and publish it. No coding needed, just copy and paste.

**A. Copy the new code from GitHub**
1. Open https://github.com/Quanterius/flashcards/blob/main/apps-script/Code.gs
2. Above the code, on the right, click the **Copy raw file** button (two overlapping squares). The whole file is now copied.

**B. Paste it into the Apps Script**
1. Open the **Flash Cards** sheet in Google Drive.
2. In the menu, click **Extensions → Apps Script**. The script editor opens in a new tab.
3. On the left, under **Files**, click **Code.gs**.
4. Click anywhere inside the code, press **Ctrl+A** (Mac: **⌘A**) to select all of it, then press **Delete**.
5. Press **Ctrl+V** (Mac: **⌘V**) to paste the new code.
6. Click the **💾 Save** icon above the code (or press **Ctrl+S**). The first lines should now say the new version number, e.g. `version 3`.

**C. Publish it (saving is not enough!)**
1. At the top right, click the blue **Deploy** button → **Manage deployments**.
2. Your existing deployment is shown. Click the **✏️ pencil** (Edit) at the top right of that box.
3. Click the **Version** drop-down and choose **New version**.
4. Click **Deploy**. If Google asks you to authorize, click **Authorize access**, choose your account, then **Allow**.
5. Click **Done**.

⚠️ Never use *Deploy → **New deployment***. It creates a **new** web address, and the app would stop talking to the sheet until `apiUrl` in `config.js` is updated.

**D. Check it works**
- Open the app and tap **⟳**. The cards should load as usual.

If anything looks wrong, you can go back: Deploy → Manage deployments → ✏️ → Version → pick the previous version number → Deploy.

The code in this repository is the backup. The passcode is kept in Script Properties, not in the code, so the code is safe to put on GitHub. **Never put a passcode or API key in this public repository.**

---

## Files

| File | What it is |
|---|---|
| `index.html` | The page layout: home, study, test, results and card-editing screens, plus the dialogs |
| `style.css` | Colors, layout and all the animations (card flip, swipe, pop-in, ✕, etc.) |
| `app.js` | Everything the app does: loading cards, studying, confetti, swiping, saving progress, editing |
| `config.js` | Settings: app name, Apps Script web address (`apiUrl`), mastery rule |
| `sw.js` | "Service worker": lets the app open offline |
| `manifest.webmanifest`, `icon.svg` | Let the app be added to a phone's home screen, with its icon |
| `apps-script/Code.gs` | Backup copy of the messenger code that lives in the Google Sheet |
| `data/bio-tests.csv` | The multiple-choice test questions written for the Biology cards (loaded into the sheet with `importTests`) |

### Messenger API (for developers)
- `GET ?` → `{ok, tabs: [...]}`
- `GET ?action=cards&tab=NAME` → `{ok, cards: [{id, question, answer, correct, missed, lastStudied, test}], labels: {front, back}}` (`labels` are the A1 and B1 titles; since version 4), where `test` is `null` or `{type: "choice" | "blank", question, answer, wrong: [3 options]}`
- `POST` (body is JSON sent as text/plain, always includes `passcode`):
  - `{action: "check"}`
  - `{action: "result", tab, id, correct: true|false}`
  - `{action: "add", tab, question, answer, test}`
  - `{action: "update", tab, id, question, answer, test}` (`test` is optional; `null` clears it)
  - `{action: "testResult", tab, score, total, missed: [question text]}` adds a row to the Test Results tab
  - `{action: "delete", tab, id}`

---

## Ideas for later
- Pick a name
- Spaced repetition (show cards you know less often)
- Difficulty levels: a card is only "mastered" once it's passed at a harder level (flip → test → type/speak)
- ~~Reverse cards~~ (done: **Start with** on the home screen)
- 🔊 Read the word aloud (next up, for Spanish)
- Test mode for vocabulary: pick the 3 wrong options automatically from the other cards
- Timed rounds
- Reworded questions (AI writes a new version of each question so answers can't just be memorized)
- Follow-up "why?" questions (AI asks a follow-up after a correct answer)
- Streaks / study history

### ⭐ Planned: type or speak the answer, graded by AI against key points
**Goal:** make studying harder and *prove* the material is known, without requiring word-for-word answers.

**How it would work:**
1. Each card gets a **Key Points** column in the sheet (one point per line), e.g. for the crossing-over card: `Prophase I` / `Homologous chromosomes swap pieces of DNA` / `Increases genetic variation`. Claude can draft key points for all existing cards; the parent reviews and edits them in the sheet. A "✨ Suggest key points" button in the card editor would draft them for new cards.
2. The student **types** the answer, or **speaks** it (the phone keyboard's microphone already works; an in-app 🎤 button using the browser's speech recognition is optional and works best in Chrome/Android).
3. Claude compares the answer with each key point **for meaning, not exact words**, and returns ✓ covered / ◐ partly / ✗ missed for each point (quoting the words that matched), an overall score, and one line of feedback.
4. The app shows the checklist, spells out the missed pieces, and shows the full model answer. A card counts as "got it" only above a pass mark (e.g. 75% of key points).

**Details:**
- Short exact answers (e.g. "8", DNA/mRNA sequences) are checked directly with no AI call: instant and free.
- An **override** button lets the parent change an unfair grade (recorded).
- **Offline fallback:** simple word matching against the key points, or self-grading.
- Pair it with **Test mode** (no self-grading, score shown only at the end) and a **Results tab** in the sheet that logs each typed answer, its score and the date, so the parent can see exactly what was written.

**Setup needed:** an Anthropic Console account (console.anthropic.com, separate from a Claude.ai subscription) with prepaid credit and a monthly spending limit. The API key goes in the Apps Script (Script Properties), next to the passcode, and **never** in this public repository. The Apps Script would make the call to Claude, so the key never reaches the browser.

**Estimated cost** (Anthropic prices as of Nov 2026; ~700 tokens in and ~500 out per graded answer):

| Model | One pass through 81 cards | Full deck daily for a month |
|---|---|---|
| Claude Haiku 5.5 | ~3¢ | ~$1 |
| Claude Sonnet 5.5 (suggested) | ~50¢ | ~$15 |
| Claude Opus 5.5 | ~$1.05 | ~$32 |

Suggested plan: test Haiku and Sonnet on a handful of real answers first, and use Haiku if it grades as fairly as Sonnet.

---

## Card source files
[`data/`](data/) holds the original CSV files the Biology cards were imported from (Homework #6, Homework #7 and the Test 3 study guide, with answers checked and corrected). They're a backup only. The live cards are in the Google Sheet, and edits made in the app don't change these files.
