import test from 'node:test';
import assert from 'node:assert/strict';
import { createIndex, fold } from '../../src/lookup.js';

const ROWS = [
  ['10139026', 'БОНСЕК ИНГЦО 300ММ ХХФ3008', 'Kom', ['6928073673348']],
  ['0012345', 'ГЕХОЦК ИНОЏ ПРОФИ ЦРН 115Х1', 'Pako', ['5310428006313', 'ANKER 12X120']],
  ['212058', 'ШПАКЛИ ИНГЦО 150 ХПУТ08150', 'Kom', ['6925582106152']],
  ['UPC1', 'UPC stored with 12 digits', 'Kom', ['036000291452']],
  ['UPC2', 'UPC stored with 13 digits', 'Kom', ['0012345678905']],
  ['wg213', 'БОЈА ВО СПРЕЈ ЦРНА СЈАЈ', 'Kom', []],
];
const index = createIndex(ROWS);

test('the index holds every article', () => {
  assert.equal(index.size, 6);
});

test('find by code returns the article as an object', () => {
  assert.deepEqual(index.find('10139026'), {
    code: '10139026', name: 'БОНСЕК ИНГЦО 300ММ ХХФ3008', unit: 'Kom', barcodes: ['6928073673348'],
  });
});

test('find by any of its barcodes', () => {
  assert.equal(index.find('5310428006313').code, '0012345');
  assert.equal(index.find('ANKER 12X120').code, '0012345');
});

test('find ignores surrounding spaces and letter case', () => {
  assert.equal(index.find('  6928073673348 \n').code, '10139026');
  assert.equal(index.find('anker 12x120').code, '0012345');
  assert.equal(index.find('WG213').code, 'wg213');
});

test('find keeps leading zeros significant', () => {
  assert.equal(index.find('0012345').code, '0012345');
  assert.equal(index.find('12345'), null);
});

test('a UPC-A read with a leading zero finds the 12-digit barcode', () => {
  assert.equal(index.find('0036000291452').code, 'UPC1');
});

test('a 12-digit UPC-A read finds the barcode stored with a leading zero', () => {
  assert.equal(index.find('012345678905').code, 'UPC2');
});

test('find returns null for unknown or empty input', () => {
  assert.equal(index.find('999'), null);
  assert.equal(index.find(''), null);
  assert.equal(index.find(null), null);
});

test('fold brings Cyrillic and Latin spellings to the same form', () => {
  assert.equal(fold('ИНГЦО'), fold('ingco'));
  assert.equal(fold('ИНОЏ'), fold('INOX'));
  assert.equal(fold('ШПАКЛИ'), fold('shpakli'));
  assert.equal(fold('БОЈА'), fold('boja'));
  assert.equal(fold('Çekiç'), fold('cekic'));
});

test('search finds a Cyrillic name from a Latin query', () => {
  assert.deepEqual(index.search('ingco').map((a) => a.code), ['10139026', '212058']);
  assert.deepEqual(index.search('inox').map((a) => a.code), ['0012345']);
});

test('search works with a Cyrillic query', () => {
  assert.deepEqual(index.search('шпакли').map((a) => a.code), ['212058']);
});

test('search needs every word to match', () => {
  assert.deepEqual(index.search('ingco 150').map((a) => a.code), ['212058']);
  assert.deepEqual(index.search('ingco inox'), []);
});

test('search matches a piece of a code or barcode', () => {
  assert.deepEqual(index.search('2120').map((a) => a.code), ['212058']);
  assert.deepEqual(index.search('531042').map((a) => a.code), ['0012345']);
});

test('search respects the limit', () => {
  assert.equal(index.search('ingco', 1).length, 1);
});

test('search ignores queries shorter than two characters', () => {
  assert.deepEqual(index.search('i'), []);
  assert.deepEqual(index.search('  '), []);
});

test('names that start with the query come first', () => {
  const idx = createIndex([
    ['1', 'ЧЕКАН ИНГЦО', 'Kom', []],
    ['2', 'ИНГЦО ЧЕКАН', 'Kom', []],
  ]);
  assert.deepEqual(idx.search('ingco').map((a) => a.code), ['2', '1']);
});
