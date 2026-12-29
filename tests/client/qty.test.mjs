import test from 'node:test';
import assert from 'node:assert/strict';
import { parseQty } from '../../src/qty.js';

test('whole numbers', () => {
  assert.equal(parseQty('3'), 3);
  assert.equal(parseQty(' 10 '), 10);
});

test('decimal comma and decimal point both work', () => {
  assert.equal(parseQty('2,5'), 2.5);
  assert.equal(parseQty('2.5'), 2.5);
  assert.equal(parseQty(',5'), 0.5);
});

test('more than three decimals are rounded to three', () => {
  assert.equal(parseQty('1,23456'), 1.235);
});

test('empty, text, zero, negative and odd formats are refused', () => {
  for (const bad of ['', '   ', 'abc', '0', '0,0', '-1', '1e3', '1.2.3', '1,2,3', '5 kom', null, undefined]) {
    assert.equal(parseQty(bad), null, String(bad));
  }
});

test('absurdly large quantities are refused', () => {
  assert.equal(parseQty('1000000'), 1000000);
  assert.equal(parseQty('1000001'), null);
});
