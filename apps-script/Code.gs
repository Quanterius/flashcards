/**
 * Flash Cards "messenger" (Google Apps Script)
 * ------------------------------------------------
 * This code lives inside your Google Sheet. The flash card app talks to it:
 *   - Reading (list subjects, load cards) works for anyone with the link.
 *   - Changing anything (progress, add, edit, delete) needs your PASSCODE.
 *
 * Each tab in the sheet is one subject. Columns:
 *   A: Question   B: Answer   (you type these)
 *   C: ID   D: Correct   E: Missed   F: Last Studied   (the app fills these in)
 */

// 👇 STEP: change this to your own passcode before deploying. Keep the quotes.
const PASSCODE = 'change-me';

const HEADERS = ['Question', 'Answer', 'ID', 'Correct', 'Missed', 'Last Studied'];
const COL = { question: 1, answer: 2, id: 3, correct: 4, missed: 5, last: 6 };

/* ---------- Reading (no passcode needed) ---------- */

function doGet(e) {
  try {
    const p = (e && e.parameter) || {};
    if (p.action === 'cards') return json({ ok: true, cards: getCards(p.tab) });
    return json({ ok: true, tabs: getTabs() });
  } catch (err) {
    return json({ ok: false, error: String(err.message || err) });
  }
}

/* ---------- Changing things (passcode required) ---------- */

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    if (body.passcode !== PASSCODE) return json({ ok: false, error: 'Wrong passcode' });

    // A lock makes sure two changes at the same moment don't collide.
    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      switch (body.action) {
        case 'check':  return json({ ok: true });
        case 'result': return json({ ok: true, card: recordResult(body.tab, body.id, body.correct) });
        case 'add':    return json({ ok: true, card: addCard(body.tab, body.question, body.answer) });
        case 'update': return json({ ok: true, card: updateCard(body.tab, body.id, body.question, body.answer) });
        case 'delete': deleteCard(body.tab, body.id); return json({ ok: true });
        default:       return json({ ok: false, error: 'Unknown action' });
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
  return SpreadsheetApp.getActive().getSheets().map(function (s) { return s.getName(); });
}

function getSheet(tab) {
  const sheet = tab ? SpreadsheetApp.getActive().getSheetByName(tab)
                    : SpreadsheetApp.getActive().getSheets()[0];
  if (!sheet) throw new Error('No tab named "' + tab + '"');
  return sheet;
}

// Adds the extra column headers and gives every card a permanent ID.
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

function newId() {
  return Utilities.getUuid().slice(0, 8);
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

function toCard(r) {
  return {
    question: String(r[0]),
    answer: String(r[1]),
    id: String(r[2]),
    correct: Number(r[3]) || 0,
    missed: Number(r[4]) || 0,
    lastStudied: r[5] ? new Date(r[5]).toISOString() : null
  };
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

function recordResult(tab, id, correct) {
  const sheet = getSheet(tab);
  const row = findRow(sheet, id);
  const col = correct ? COL.correct : COL.missed;
  const cell = sheet.getRange(row, col);
  cell.setValue((Number(cell.getValue()) || 0) + 1);
  sheet.getRange(row, COL.last).setValue(new Date());
  return readCard(sheet, row);
}

function addCard(tab, question, answer) {
  if (!String(question || '').trim()) throw new Error('Question is empty');
  const sheet = getSheet(tab);
  prepare(sheet);
  sheet.appendRow([question, answer || '', newId(), 0, 0, '']);
  return readCard(sheet, sheet.getLastRow());
}

function updateCard(tab, id, question, answer) {
  if (!String(question || '').trim()) throw new Error('Question is empty');
  const sheet = getSheet(tab);
  const row = findRow(sheet, id);
  sheet.getRange(row, COL.question, 1, 2).setValues([[question, answer || '']]);
  return readCard(sheet, row);
}

function deleteCard(tab, id) {
  const sheet = getSheet(tab);
  sheet.deleteRow(findRow(sheet, id));
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/* ---------- Run this once by hand from the editor ---------- */
// It sets up every tab and makes Google ask for permission up front.
function setup() {
  SpreadsheetApp.getActive().getSheets().forEach(prepare);
  Logger.log('Done! Tabs ready: ' + getTabs().join(', '));
}
