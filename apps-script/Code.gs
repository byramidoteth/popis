/**
 * Popis — the bridge between the counting page and the spreadsheet.
 *
 * Deploy as a web app: execute as "Me", access "Anyone".
 * The page sends POST requests with a JSON body as text/plain.
 * Every request must carry the access code from the "Cilësimet" sheet.
 *
 * The line below limits this script to the spreadsheet it is attached to,
 * so Google asks for access to this one file only.
 * @OnlyCurrentDoc
 */

// Leave empty when this script is attached to the spreadsheet itself.
// (If it is ever run on its own with an id here, remove @OnlyCurrentDoc above.)
var SPREADSHEET_ID = '';

var ARTICLES_SHEET = 'Artikujt';
var SETTINGS_SHEET = 'Cilësimet';
var SUMMARY_SHEET = 'Shuma';
var ACTIVE_STATUS = 'Aktiv';
var POPIS_COLUMNS = 11; // Nr. Barkodi Emri Sasia Shënim Shifra Njësia "I ri" Kush Koha ID
var TIME_ZONE = 'Europe/Skopje';
var MAX_BATCH = 200;
var MAX_ROWS_PER_ANSWER = 2000;

function doGet() {
  return json_({ ok: true, app: 'popis' });
}

function doPost(e) {
  var request;
  try {
    request = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: 'bad_request' });
  }
  try {
    return json_(handle_(request));
  } catch (err) {
    return json_({ ok: false, error: err && err.popisError ? err.popisError : 'server' });
  }
}

function handle_(request) {
  var book = SPREADSHEET_ID ? SpreadsheetApp.openById(SPREADSHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
  var settings = readSettings_(book);
  if (!request || !settings.pin || String(request.pin === undefined ? '' : request.pin) !== settings.pin) {
    fail_('bad_pin');
  }
  switch (request.action) {
    case 'ping':
      ensureSummary_(book, settings);
      return { ok: true, sheet: settings.sheet };
    case 'articles':
      return { ok: true, articles: listArticles_(book) };
    case 'add':
      return { ok: true, results: addEntries_(book, settings, request.entries) };
    case 'entries':
      return listEntries_(book, settings, request.after);
    default:
      fail_('bad_request');
  }
}

function readSettings_(book) {
  var values = book.getSheetByName(SETTINGS_SHEET).getRange(1, 2, 2, 1).getDisplayValues();
  return { sheet: String(values[0][0]).trim(), pin: String(values[1][0]).trim() };
}

function popisSheet_(book, settings) {
  var sheet = book.getSheetByName(settings.sheet);
  if (!sheet) fail_('server');
  return sheet;
}

function listArticles_(book) {
  var sheet = book.getSheetByName(ARTICLES_SHEET);
  var last = sheet.getLastRow();
  if (last < 2) return [];
  var rows = sheet.getRange(2, 1, last - 1, 5).getDisplayValues();
  var out = [];
  for (var i = 0; i < rows.length; i++) {
    var row = rows[i];
    if (String(row[4]).trim() !== ACTIVE_STATUS || !String(row[0]).trim()) continue;
    out.push([String(row[0]).trim(), String(row[1]).trim(), String(row[2]).trim(), splitBarcodes_(row[3])]);
  }
  return out;
}

function splitBarcodes_(cell) {
  var parts = String(cell || '').split(/,\s+|;\s*/);
  var out = [];
  for (var i = 0; i < parts.length; i++) {
    var part = parts[i].trim();
    if (part && out.indexOf(part) === -1) out.push(part);
  }
  return out;
}

function text_(value, max) {
  return String(value === undefined || value === null ? '' : value).trim().slice(0, max);
}

function validEntry_(entry) {
  return !!entry
    && typeof entry.id === 'string' && entry.id.trim() !== '' && entry.id.length <= 64
    && typeof entry.qty === 'number' && isFinite(entry.qty) && entry.qty > 0
    && typeof entry.name === 'string' && entry.name.trim() !== '';
}

function addEntries_(book, settings, entries) {
  if (!Array.isArray(entries) || entries.length === 0 || entries.length > MAX_BATCH) fail_('bad_request');

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) fail_('busy');
  try {
    var sheet = popisSheet_(book, settings);
    var last = sheet.getLastRow();
    var numberById = {};
    var nextNumber = 1;
    if (last >= 2) {
      var numbers = sheet.getRange(2, 1, last - 1, 1).getValues();
      var ids = sheet.getRange(2, POPIS_COLUMNS, last - 1, 1).getDisplayValues();
      for (var i = 0; i < numbers.length; i++) {
        var number = Number(numbers[i][0]);
        if (isFinite(number) && number >= nextNumber) nextNumber = Math.floor(number) + 1;
        if (ids[i][0] !== '') numberById[ids[i][0]] = number;
      }
    }

    var now = Utilities.formatDate(new Date(), TIME_ZONE, 'dd.MM.yyyy HH:mm:ss');
    var results = [];
    var rows = [];
    for (var j = 0; j < entries.length; j++) {
      var entry = entries[j];
      if (!validEntry_(entry)) {
        results.push({ id: entry && typeof entry.id === 'string' ? entry.id : '', error: 'bad_request' });
        continue;
      }
      if (Object.prototype.hasOwnProperty.call(numberById, entry.id)) {
        results.push({ id: entry.id, nr: numberById[entry.id] });
        continue;
      }
      numberById[entry.id] = nextNumber;
      results.push({ id: entry.id, nr: nextNumber });
      rows.push([
        nextNumber,
        text_(entry.barcode, 100),
        text_(entry.name, 200),
        entry.qty,
        text_(entry.note, 300),
        entry.isNew ? '' : text_(entry.code, 100),
        text_(entry.unit, 20),
        entry.isNew ? 'PO' : '',
        text_(entry.who, 40),
        now,
        entry.id,
      ]);
      nextNumber += 1;
    }

    if (rows.length) {
      var first = Math.max(last, 1) + 1;
      // Text format first: otherwise Sheets would turn "0012345" into 12345.
      sheet.getRange(first, 2, rows.length, 2).setNumberFormat('@');
      sheet.getRange(first, 5, rows.length, POPIS_COLUMNS - 4).setNumberFormat('@');
      sheet.getRange(first, 1, rows.length, POPIS_COLUMNS).setValues(rows);
      SpreadsheetApp.flush();
    }
    ensureSummary_(book, settings);
    return results;
  } finally {
    lock.releaseLock();
  }
}

function listEntries_(book, settings, after) {
  var sheet = popisSheet_(book, settings);
  var total = Math.max(sheet.getLastRow() - 1, 0);
  var start = Math.max(Math.floor(Number(after)) || 0, 0);
  if (start >= total) return { ok: true, total: total, rows: [] };
  var count = Math.min(total - start, MAX_ROWS_PER_ANSWER);
  return { ok: true, total: total, rows: sheet.getRange(2 + start, 1, count, POPIS_COLUMNS).getValues() };
}

/**
 * "Shuma" holds one formula: the total counted per article code, read live
 * from the active popis sheet (column D is Sasia, column F is Shifra). "Gjendja" looks its numbers up there. The
 * formula is written here, not in the uploaded workbook, because QUERY exists
 * only in Google Sheets and its argument separator depends on the
 * spreadsheet's language settings.
 */
function ensureSummary_(book, settings) {
  var sheet = book.getSheetByName(SUMMARY_SHEET);
  if (!sheet) return;
  var cell = sheet.getRange(2, 1);
  var source = "'" + settings.sheet.replace(/'/g, "''") + "'!D2:F";
  var current = String(cell.getFormula());
  var broken = String(cell.getDisplayValue()).indexOf('#ERROR') !== -1;
  if (current.indexOf('=IFERROR(QUERY(' + source) === 0 && !broken) return;
  var separators = [',', ';'];
  for (var i = 0; i < separators.length; i++) {
    var sep = separators[i];
    cell.setFormula('=IFERROR(QUERY(' + source + sep
      + '"select F, sum(D) where F is not null group by F label sum(D) \'\'"' + sep + '0))');
    SpreadsheetApp.flush();
    if (String(cell.getDisplayValue()).indexOf('#ERROR') === -1) return;
  }
}

function fail_(code) {
  var error = new Error(code);
  error.popisError = code;
  throw error;
}

function json_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}
