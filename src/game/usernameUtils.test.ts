import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeUsernameKey,
  sanitizeNickname,
  validateUsername,
} from './usernameUtils';

test('validateUsername accepts valid usernames and collapses repeated spaces', () => {
  const res = validateUsername('  Dark   Knight_01  ');
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.username, 'Dark Knight_01');
    assert.equal(res.key, 'dark_knight_01');
  }
});

test('validateUsername rejects short, long, or invalid-character usernames', () => {
  assert.equal(validateUsername('a').ok, false);
  assert.equal(validateUsername('   ').ok, false);
  assert.equal(validateUsername('a'.repeat(25)).ok, false);
  assert.equal(validateUsername('bad/name').ok, false);
  assert.equal(validateUsername('user@gmail.com').ok, false);
  assert.equal(validateUsername('_leading').ok, false);
  assert.equal(validateUsername('trailing-').ok, false);
});

test('normalizeUsernameKey matches duplicates case-insensitively and across spaces/underscores', () => {
  assert.equal(normalizeUsernameKey('Citadel King'), normalizeUsernameKey('citadel   king'));
  assert.equal(normalizeUsernameKey('Citadel King'), normalizeUsernameKey('citadel_king'));
  assert.notEqual(normalizeUsernameKey('KnightOne'), normalizeUsernameKey('KnightTwo'));
});

test('sanitizeNickname strips unsafe characters and falls back cleanly', () => {
  assert.equal(sanitizeNickname('  Hero/123!  '), 'Hero123');
  assert.equal(sanitizeNickname('!'), 'Commander');
  assert.equal(sanitizeNickname('_A_'), 'Commander');
  assert.equal(sanitizeNickname('---Player One___'), 'Player One');
  assert.equal(validateUsername(sanitizeNickname('Darryl (PH)!')).ok, true);
});
