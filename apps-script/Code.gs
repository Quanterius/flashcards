/**
 * Flash Cards "messenger" (Google Apps Script), version 4
 * ------------------------------------------------
 * This code lives inside your Google Sheet. The flash card app talks to it:
 *   - Reading (list subjects, load cards) works for anyone with the link.
 *   - Changing anything (progress, add, edit, delete, test results) needs your passcode.
 *
 * The passcode is NOT written in this code. It's stored in
 * Project Settings (⚙ on the left) → Script Properties → PASSCODE.
 * That way you can paste in new versions of this code without re-entering it.
 *
 * Each tab in the sheet is one subject. Columns:
 *   A: Question   B: Answer                                  (you type these)
 *   C: ID   D: Correct   E: Missed   F: Last Studied         (the app fills these in)
 *   G: Test Type ("blank" or "choice")   H: Test Question
 *   I: Test Answer (the right option)    J, K, L: Wrong 1, Wrong 2, Wrong 3
 *
 * The "Test Results" tab is a log of every test taken (it is not a subject).
 */

const HEADERS = ['Question', 'Answer', 'ID', 'Correct', 'Missed', 'Last Studied',
                 'Test Type', 'Test Question', 'Test Answer', 'Wrong 1', 'Wrong 2', 'Wrong 3'];
const COL = { question: 1, answer: 2, id: 3, correct: 4, missed: 5, last: 6,
              testType: 7, testQuestion: 8, testAnswer: 9, wrong1: 10 };
const RESULTS_TAB = 'Test Results';
const RESULTS_HEADERS = ['Date', 'Subject', 'Score', 'Out of', 'Percent', 'Missed questions'];

// Where the ready-made test questions live (used by importTests below).
const TESTS_URL = 'https://raw.githubusercontent.com/Quanterius/flashcards/main/data/bio-tests.csv';

/* ---------- Reading (no passcode needed) ---------- */

function doGet(e) {
  try {
    const p = (e && e.parameter) || {};
    if (p.action === 'cards') {
      // Loading cards can fill in missing IDs, so take the same lock that changes use.
      const lock = LockService.getScriptLock();
      lock.waitLock(10000);
      try {
        return json({ ok: true, cards: getCards(p.tab), labels: getLabels(p.tab) });
      } finally {
        lock.releaseLock();
      }
    }
    return json({ ok: true, tabs: getTabs() });
  } catch (err) {
    return json({ ok: false, error: String(err.message || err) });
  }
}

/* ---------- Changing things (passcode required) ---------- */

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    const passcode = PropertiesService.getScriptProperties().getProperty('PASSCODE');
    if (!passcode) return json({ ok: false, error: 'No passcode set in Script Properties' });
    if (body.passcode !== passcode) return json({ ok: false, error: 'Wrong passcode' });

    // A lock makes sure two changes at the same moment don't collide.
    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      switch (body.action) {
        case 'check':      return json({ ok: true, version: 4 });
        case 'result':     return json({ ok: true, card: recordResult(body.tab, body.id, body.correct) });
        case 'add':        return json({ ok: true, card: addCard(body.tab, body) });
        case 'update':     return json({ ok: true, card: updateCard(body.tab, body.id, body) });
        case 'delete':     deleteCard(body.tab, body.id); return json({ ok: true });
        case 'testResult': logTest(body); return json({ ok: true });
        default:           return json({ ok: false, error: 'Unknown action' });
      }
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    return json({ ok: false, error: String(err.message || err) });
  }
}

/* ---------- Helpers ---------- */

function getTabs() {
  return SpreadsheetApp.getActive().getSheets()
    .map(function (s) { return s.getName(); })
    .filter(function (n) { return n !== RESULTS_TAB && n.charAt(0) !== '_'; });
}

// Only subject tabs can be read or changed through the app. The Test Results tab and
// tabs starting with _ stay private, even to someone who knows the web address.
function getSheet(tab) {
  const tabs = getTabs();
  const name = tab || tabs[0];
  const sheet = tabs.indexOf(name) !== -1 ? SpreadsheetApp.getActive().getSheetByName(name) : null;
  if (!sheet) throw new Error('No tab named "' + tab + '"');
  return sheet;
}

// Adds missing column headers and gives every card a permanent ID.
function prepare(sheet) {
  const header = sheet.getRange(1, 1, 1, HEADERS.length).getValues()[0];
  HEADERS.forEach(function (h, i) {
    if (!header[i]) sheet.getRange(1, i + 1).setValue(h);
  });
  const last = sheet.getLastRow();
  if (last < 2) return;
  const rows = sheet.getRange(2, 1, last - 1, COL.id).getValues();
  let changed = false;
  const ids = rows.map(function (r) {
    if (isCard(r) && !r[COL.id - 1]) { changed = true; return [newId()]; }
    return [r[COL.id - 1]];
  });
  if (changed) sheet.getRange(2, COL.id, ids.length, 1).setValues(ids);
}

function isCard(row) {
  const q = String(row[0] || '').trim();
  return q !== '' && q.toLowerCase() !== 'question'; // skips blank rows and stray header rows
}

// IDs start with a letter so Google Sheets never turns them into numbers.
function newId() {
  return 'c' + Utilities.getUuid().replace(/-/g, '').slice(0, 7);
}

function getCards(tab) {
  const sheet = getSheet(tab);
  prepare(sheet);
  const last = sheet.getLastRow();
  if (last < 2) return [];
  return sheet.getRange(2, 1, last - 1, HEADERS.length).getValues()
    .filter(isCard)
    .map(toCard);
}

// The titles in A1 and B1 (e.g. "English" and "Spanish") label the two sides of the cards.
function getLabels(tab) {
  const h = getSheet(tab).getRange(1, 1, 1, 2).getValues()[0];
  return {
    front: String(h[0] || '').trim() || 'Question',
    back: String(h[1] || '').trim() || 'Answer'
  };
}

function toCard(r) {
  const card = {
    question: String(r[0]),
    answer: String(r[1]),
    id: String(r[2]),
    correct: Number(r[3]) || 0,
    missed: Number(r[4]) || 0,
    lastStudied: r[5] ? new Date(r[5]).toISOString() : null,
    test: null
  };
  const wrong = [r[9], r[10], r[11]].map(function (w) { return String(w || '').trim(); }).filter(String);
  if (String(r[8] || '').trim() && wrong.length) {
    card.test = {
      type: String(r[6] || '').trim().toLowerCase() === 'blank' ? 'blank' : 'choice',
      question: String(r[7] || '').trim() || card.question,
      answer: String(r[8]).trim(),
      wrong: wrong
    };
  }
  return card;
}

function findRow(sheet, id) {
  const last = sheet.getLastRow();
  if (last < 2) throw new Error('Card not found');
  const ids = sheet.getRange(2, COL.id, last - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) return i + 2;
  }
  throw new Error('Card not found (it may have been deleted)');
}

function readCard(sheet, row) {
  return toCard(sheet.getRange(row, 1, 1, HEADERS.length).getValues()[0]);
}

function testCells(t) {
  t = t || {};
  const w = t.wrong || [];
  return [t.type || '', t.question || '', t.answer || '', w[0] || '', w[1] || '', w[2] || ''];
}

function recordResult(tab, id, correct) {
  const sheet = getSheet(tab);
  const row = findRow(sheet, id);
  const col = correct ? COL.correct : COL.missed;
  const cell = sheet.getRange(row, col);
  cell.setValue((Number(cell.getValue()) || 0) + 1);
  sheet.getRange(row, COL.last).setValue(new Date());
  return readCard(sheet, row);
}

function addCard(tab, body) {
  if (!String(body.question || '').trim()) throw new Error('Question is empty');
  const sheet = getSheet(tab);
  prepare(sheet);
  const id = newId();
  sheet.appendRow([body.question, body.answer || '', id, 0, 0, ''].concat(testCells(body.test)));
  return readCard(sheet, findRow(sheet, id));
}

function updateCard(tab, id, body) {
  if (!String(body.question || '').trim()) throw new Error('Question is empty');
  const sheet = getSheet(tab);
  const row = findRow(sheet, id);
  sheet.getRange(row, COL.question, 1, 2).setValues([[body.question, body.answer || '']]);
  if (body.test !== undefined) {
    sheet.getRange(row, COL.testType, 1, 6).setValues([testCells(body.test)]);
  }
  return readCard(sheet, row);
}

function deleteCard(tab, id) {
  const sheet = getSheet(tab);
  sheet.deleteRow(findRow(sheet, id));
}

function logTest(body) {
  const ss = SpreadsheetApp.getActive();
  let sheet = ss.getSheetByName(RESULTS_TAB);
  if (!sheet) {
    sheet = ss.insertSheet(RESULTS_TAB);
    sheet.appendRow(RESULTS_HEADERS);
    sheet.setFrozenRows(1);
  }
  const total = Number(body.total) || 0;
  const score = Number(body.score) || 0;
  sheet.appendRow([
    new Date(),
    body.tab || '',
    score,
    total,
    total ? Math.round(score / total * 100) + '%' : '',
    (body.missed || []).join('\n')
  ]);
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/* ---------- Run these by hand from the editor ---------- */

// Sets up every tab (headers + IDs). Safe to run any time.
function setup() {
  getTabs().forEach(function (t) { prepare(getSheet(t)); });
  Logger.log('Done! Tabs ready: ' + getTabs().join(', '));
}

// One time: fills in the test question columns from the ready-made file on GitHub.
// It matches cards by ID and only fills cards that don't already have a test question,
// so it never overwrites anything you've typed yourself.
function importTests() {
  const text = UrlFetchApp.fetch(TESTS_URL).getContentText('UTF-8');
  const rows = Utilities.parseCsv(text);
  const byId = {};
  rows.slice(1).forEach(function (r) { byId[String(r[0]).trim()] = r; });

  let filled = 0, skipped = 0;
  getTabs().forEach(function (t) {
    const sheet = getSheet(t);
    prepare(sheet);
    const last = sheet.getLastRow();
    if (last < 2) return;
    const data = sheet.getRange(2, 1, last - 1, HEADERS.length).getValues();
    data.forEach(function (r, i) {
      const src = byId[String(r[COL.id - 1]).trim()];
      if (!src) return;
      if (String(r[COL.testAnswer - 1] || '').trim()) { skipped++; return; }
      sheet.getRange(i + 2, COL.testType, 1, 6).setValues([src.slice(1, 7)]);
      filled++;
    });
  });
  Logger.log('Filled test questions for ' + filled + ' cards (' + skipped + ' already had one).');
}
