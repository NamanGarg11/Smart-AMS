import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spreadsheetCsv } from '../src/lib/csv.ts';

test('spreadsheet CSV preserves commas, quotes, line breaks and Unicode inside quoted fields', () => {
  assert.equal(spreadsheetCsv([['Name', 'Note'], ['नमन, "Test"', 'First\nSecond'], ['', 'Plain']]),
    '\ufeff"Name","Note"\r\n"नमन, ""Test""","First\nSecond"\r\n"","Plain"\r\n');
});

test('formula-like fields receive a text prefix including whitespace and full-width variants', () => {
  for (const field of ['=1+2', '+CMD', '-2+3', '@SUM(A1)', '  =1+2', '\tvalue', '\rvalue', '\nvalue',
    '\ufeff=1+2', '＝1+2', '＋1', '－1', '＠SUM(A1)']) {
    assert.equal(spreadsheetCsv([[field]]), `\ufeff"\t${field}"\r\n`);
  }
  assert.equal(spreadsheetCsv([['S001', '  Synthetic Student', 'student@example.com']]),
    '\ufeff"S001","  Synthetic Student","student@example.com"\r\n');
});

test('missing legacy roster fields export as empty cells', () => {
  assert.equal(spreadsheetCsv([['Synthetic Student', null, undefined]]), '\ufeff"Synthetic Student","",""\r\n');
});
