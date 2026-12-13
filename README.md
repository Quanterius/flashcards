# Flash Cards

A flash card study app that reads its cards from a Google Sheet and saves your progress back to it.

**Live app:** https://quanterius.github.io/flashcards/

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
 │  The app      │ ─────────► │  Apps Script     │ writes │  Biology tab │
 │ (GitHub Pages)│ ◄───────── │  "messenger"     │ ◄────► │  (more tabs) │
 └───────────────┘   cards    └──────────────────┘        └──────────────┘
```

- **Reading** cards needs nothing.
- **Changing** anything (progress, adding/editing/deleting cards) needs the **passcode**, which is set at the top of the Apps Script code. It is *not* stored on GitHub. Each device asks for it once (⚙ Settings) and remembers it.
- The app keeps a copy of the cards on each device, so it still opens offline. Progress made offline is saved on the device and sent to the sheet when you're back online (the yellow number on ⚙ shows how many are waiting).

---

## The sheet layout

Each tab = one subject. The tab's name is the subject name in the app.

| A: Question | B: Answer | C: ID | D: Correct | E: Missed | F: Last Studied |
|---|---|---|---|---|---|
| *you type* | *you type* | *app fills in* | *app fills in* | *app fills in* | *app fills in* |

- Row 1 is the header row.
- Answers can be long and can have line breaks (in a cell, press **Ctrl+Enter** for a new line).
- **Don't edit or delete column C (ID).** It's how the app keeps track of each card. Blank IDs are filled in automatically.
- To reset progress for a card, clear its Correct / Missed / Last Studied cells.
- A card is **mastered** when Correct − Missed ≥ 3 (change `masteryLead` in `config.js`).

---

## Common tasks

### Add a new subject
1. In the sheet, add a new tab (the **+** at bottom-left) and name it, e.g. `Chemistry`.
2. Type `Question` in A1 and `Answer` in B1, then add cards below.
   *Or import a CSV file: File → Import → Upload → "Insert new sheet(s)".*
3. In the app, tap **⟳**. The new subject appears in the Subject list.

### Add or fix cards
- In the app: tap **✎**, then tap a card to edit/delete, or **+ Add card**.
- Or edit the sheet directly, then tap **⟳** in the app.

### Turn homework into cards with Claude
Give Claude the file (PDF or Word) and ask it to convert it into a two-column `Question,Answer` CSV, check the answers for mistakes, and skip anything that needs tables or images. Then import the CSV into the sheet (File → Import → Upload → "Append to current sheet" or "Insert new sheet(s)"). When appending, delete any extra `Question | Answer` header row that lands in the middle.

### Change the app's name
Edit `name` in [`config.js`](config.js), and `name` / `short_name` in [`manifest.webmanifest`](manifest.webmanifest). Then publish (see below).

### Forgot or want to change the passcode
Open the sheet → Extensions → Apps Script → change the `PASSCODE` line → Save → **redeploy** (see next section). Then enter the new passcode in ⚙ on each device.

---

## Making updates

### Changing the app (this repository)
The easiest way: open Claude Code and say something like:

> Clone https://github.com/Quanterius/flashcards and read the README. I want to [describe the change].

Claude can make the change, test it, and push it. GitHub Pages republishes automatically about a minute after a push. On your phone, close and reopen the app to get the new version.

By hand: edit a file on github.com (open the file → ✏️ pencil icon → **Commit changes**). The site updates within a minute or two.

### Changing the messenger (Apps Script) ⚠️ important
After editing the script, saving is **not enough**: you must publish a new version **without changing the web address**:

1. In the Apps Script editor: **Deploy → Manage deployments**.
2. Click the **✏️ pencil** on the existing deployment.
3. Under **Version**, choose **New version**. Click **Deploy**.

(Using *Deploy → New deployment* instead creates a **new** web address, and then `apiUrl` in `config.js` would have to be updated.)

Also copy the updated code into [`apps-script/Code.gs`](apps-script/Code.gs) here so this repository stays the backup. **Replace the real passcode with `change-me` before saving it to GitHub.** The repository is public.

---

## Files

| File | What it is |
|---|---|
| `index.html` | The page layout: home, study, results and card-editing screens, plus the dialogs |
| `style.css` | Colors, layout and all the animations (card flip, swipe, pop-in, ✕, etc.) |
| `app.js` | Everything the app does: loading cards, studying, confetti, swiping, saving progress, editing |
| `config.js` | Settings: app name, Apps Script web address (`apiUrl`), mastery rule |
| `sw.js` | "Service worker": lets the app open offline |
| `manifest.webmanifest`, `icon.svg` | Let the app be added to a phone's home screen, with its icon |
| `apps-script/Code.gs` | Backup copy of the messenger code that lives in the Google Sheet |

### Messenger API (for developers)
- `GET ?` → `{ok, tabs: [...]}`
- `GET ?action=cards&tab=NAME` → `{ok, cards: [{id, question, answer, correct, missed, lastStudied}]}`
- `POST` (body is JSON sent as text/plain, always includes `passcode`):
  - `{action: "check"}`
  - `{action: "result", tab, id, correct: true|false}`
  - `{action: "add", tab, question, answer}`
  - `{action: "update", tab, id, question, answer}`
  - `{action: "delete", tab, id}`

---

## Ideas for later
- Pick a name
- Spaced repetition (show cards you know less often)
- Multiple choice (wrong options taken from other cards' answers)
- Fill in the blank (hide key words in the answer)
- Difficulty levels: a card is only "mastered" once it's passed at a harder level (flip → multiple choice → fill in the blank → type/speak)
- Reverse cards (show the answer, ask for the term)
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
