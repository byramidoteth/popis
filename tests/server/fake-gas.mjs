// In-memory stand-in for the Apps Script services Code.gs uses.
// It copies the one Sheets behaviour that matters here: a string written to a
// cell that is not formatted as text is parsed like typed input.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const CODE_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'apps-script', 'Code.gs');

function parseLikeSheets(value) {
  if (typeof value !== 'string') return value;
  if (/^-?\d+([.,]\d+)?$/.test(value.trim())) return Number(value.trim().replace(',', '.'));
  if (/^\d{1,2}[./-]\d{1,2}([./-]\d{2,4})?(\s|$)/.test(value.trim())) return new Date(0);
  return value;
}

class FakeRange {
  constructor(sheet, row, col, numRows, numCols) {
    Object.assign(this, { sheet, row, col, numRows, numCols });
  }
  each(fn) {
    for (let r = 0; r < this.numRows; r++) {
      for (let c = 0; c < this.numCols; c++) fn(this.sheet.cell(this.row + r, this.col + c), r, c);
    }
  }
  matrix(read) {
    const out = [];
    for (let r = 0; r < this.numRows; r++) {
      const line = [];
      for (let c = 0; c < this.numCols; c++) line.push(read(this.sheet.cell(this.row + r, this.col + c)));
      out.push(line);
    }
    return out;
  }
  getValues() { return this.matrix((cell) => cell.value); }
  getFormula() { return this.sheet.cell(this.row, this.col).formula || ''; }
  getDisplayValue() { return this.getDisplayValues()[0][0]; }
  // A formula typed with the wrong argument separator for the spreadsheet's
  // locale does not parse, and the cell shows #ERROR!.
  setFormula(formula) {
    const cell = this.sheet.cell(this.row, this.col);
    cell.formula = formula;
    const other = this.sheet.separator === ',' ? ';' : ',';
    cell.value = formula.includes('F' + other + '"select') ? '#ERROR!' : '';
    this.sheet.formulaWrites += 1;
    return this;
  }
  getDisplayValues() { return this.matrix((cell) => (cell.value === '' ? '' : String(cell.value))); }
  setNumberFormat(format) { this.each((cell) => { cell.format = format; }); return this; }
  setValues(values) {
    if (values.length !== this.numRows || values.some((line) => line.length !== this.numCols)) {
      throw new Error('The number of rows or columns in the data does not match the range.');
    }
    this.each((cell, r, c) => {
      cell.value = cell.format === '@' ? values[r][c] : parseLikeSheets(values[r][c]);
    });
    this.sheet.writes += 1;
    return this;
  }
}

class FakeSheet {
  constructor(name) { this.name = name; this.grid = []; this.writes = 0; this.formulaWrites = 0; this.separator = ','; }
  cell(row, col) {
    if (row < 1 || col < 1) throw new Error('Range out of bounds');
    while (this.grid.length < row) this.grid.push([]);
    const line = this.grid[row - 1];
    while (line.length < col) line.push({ value: '', format: 'General' });
    return line[col - 1];
  }
  seed(rows, format = '@') {
    rows.forEach((line, r) => line.forEach((value, c) => {
      const cell = this.cell(r + 1, c + 1);
      cell.value = value;
      cell.format = format;
    }));
    this.writes = 0;
  }
  getName() { return this.name; }
  getLastRow() {
    for (let r = this.grid.length; r >= 1; r--) {
      if (this.grid[r - 1].some((cell) => cell.value !== '')) return r;
    }
    return 0;
  }
  getRange(row, col, numRows = 1, numCols = 1) {
    if (numRows < 1 || numCols < 1) throw new Error('The number of rows in the range must be at least 1.');
    return new FakeRange(this, row, col, numRows, numCols);
  }
  rows() {
    return this.grid.slice(0, this.getLastRow()).map((line) => line.map((cell) => cell.value));
  }
}

export function makeEnv({ articles = [], pin = '482913', popisSheet = 'Popis 2026', summarySheet = true, separator = ',' } = {}) {
  const sheets = new Map();
  const add = (name) => { const s = new FakeSheet(name); sheets.set(name, s); return s; };

  add('Artikujt').seed([
    ['Shifra', 'Emri', 'Njësia', 'Barkodet', 'Statusi', 'Shifra kryesore'],
    ...articles.map((a) => [a.code, a.name, a.unit || 'Kom', (a.barcodes || []).join(', '), a.status || 'Aktiv', a.mainCode || '']),
  ]);
  add(popisSheet).seed(
    [['Nr.', 'Barkodi', 'Emri', 'Sasia', 'Shënim', 'Shifra', 'Njësia', 'I ri', 'Kush', 'Koha', 'ID']],
    'General',
  );
  add('Cilësimet').seed([['Fleta aktive', popisSheet], ['Kodi i hyrjes', pin]]);
  if (summarySheet) {
    add('Shuma').seed([['Shifra', 'Sasia']], 'General');
    sheets.get('Shuma').separator = separator;
  }

  const env = {
    sheets,
    sheet: (name) => sheets.get(name),
    popis: () => sheets.get(popisSheet),
    lockAvailable: true,
    locksHeld: 0,
    clock: '29.12.2026 10:15:00',
  };
  const spreadsheet = { getSheetByName: (name) => sheets.get(name) || null };
  env.globals = {
    SpreadsheetApp: {
      getActiveSpreadsheet: () => spreadsheet,
      openById: () => spreadsheet,
      flush() {},
    },
    LockService: {
      getScriptLock: () => ({
        tryLock() { if (!env.lockAvailable) return false; env.locksHeld += 1; return true; },
        releaseLock() { env.locksHeld -= 1; },
      }),
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (text) => ({ text, mime: null, setMimeType(m) { this.mime = m; return this; }, getContent() { return this.text; } }),
    },
    Utilities: { formatDate: () => env.clock },
  };
  return env;
}

export function loadCode(env) {
  const sandbox = { ...env.globals, JSON, console };
  vm.runInNewContext(fs.readFileSync(CODE_PATH, 'utf8'), sandbox, { filename: 'Code.gs' });
  const call = (body) => JSON.parse(sandbox.doPost({ postData: { contents: typeof body === 'string' ? body : JSON.stringify(body) } }).getContent());
  return { doPost: sandbox.doPost, doGet: sandbox.doGet, call, env };
}
