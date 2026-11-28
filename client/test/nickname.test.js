import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanNickname, limitNicknameInput, MAX_NICKNAME_LENGTH } from '../src/nickname.js';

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

test('the live input cap keeps spaces so a name with a space can be typed', () => {
  assert.equal(limitNicknameInput('ab '), 'ab ');
  assert.equal(limitNicknameInput(' ab'), ' ab');
});

test('the live input cap allows twelve emoji and drops the thirteenth whole', () => {
  const twelve = '\u{1F600}'.repeat(12);
  assert.equal(limitNicknameInput(twelve), twelve);
  assert.equal(limitNicknameInput(twelve + '\u{1F600}'), twelve);
  assert.equal(limitNicknameInput('abcdefghijklm'), 'abcdefghijkl');
});

test('the live input cap removes control characters and tolerates non-strings', () => {
  assert.equal(limitNicknameInput('a\tb\x00c'), 'abc');
  assert.equal(limitNicknameInput(null), '');
});

test('a live-capped value always survives the submit cleanup within the limit', () => {
  const typed = limitNicknameInput('  ' + '\u{1F600}'.repeat(20));
  assert.equal(Array.from(typed).length, MAX_NICKNAME_LENGTH);
  assert.ok(Array.from(cleanNickname(typed)).length <= MAX_NICKNAME_LENGTH);
});

test('a stored over-long or blank name is cleaned to a usable suggestion or nothing', () => {
  assert.equal(cleanNickname('x'.repeat(500)), 'x'.repeat(12));
  assert.equal(cleanNickname('   '), '');
  assert.equal(cleanNickname(null), '');
});
