import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanNickname, MAX_NICKNAME_LENGTH } from '../src/nickname.js';

test('a normal name is returned unchanged', () => {
  assert.equal(cleanNickname('Arif'), 'Arif');
});

test('surrounding whitespace and control characters are removed', () => {
  assert.equal(cleanNickname('  a\x00b\x1fc\x7fd\u0085e\n '), 'abcde');
});

test('the name is capped at the nickname limit', () => {
  assert.equal(MAX_NICKNAME_LENGTH, 12);
  assert.equal(cleanNickname('abcdefghijklmnop'), 'abcdefghijkl');
});

test('the cap counts whole characters, so an emoji at the limit is not cut in half', () => {
  const name = cleanNickname('abcdefghijk\u{1F600}xyz');
  assert.equal(name, 'abcdefghijk\u{1F600}');
  assert.equal(name.isWellFormed(), true);
});

test('twelve emoji fit, although they are 24 UTF-16 units', () => {
  const twelve = '\u{1F600}'.repeat(12);
  assert.equal(cleanNickname(twelve + '\u{1F600}'), twelve);
});

test('a lone surrogate half in the input is removed', () => {
  assert.equal(cleanNickname('ab\uD83Dcd'), 'abcd');
});

test('a cut that ends on an inner space does not leave trailing whitespace', () => {
  assert.equal(cleanNickname('abcdefghijk lmn'), 'abcdefghijk');
});

test('the replacement character of a broken UTF-8 name is kept and still capped', () => {
  assert.equal(cleanNickname('\uFFFD'.repeat(40)).length, 12);
});

test('an empty, blank or non-string name gives an empty string', () => {
  assert.equal(cleanNickname(''), '');
  assert.equal(cleanNickname(' \t\n'), '');
  assert.equal(cleanNickname(null), '');
  assert.equal(cleanNickname(undefined), '');
});
