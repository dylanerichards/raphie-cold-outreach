import { test } from 'node:test';
import assert from 'node:assert/strict';

import { EmailConstraints } from '../src/constraints.js';

const constraints = new EmailConstraints();

const CLEAN_EMAIL = [
  'Hi Jane,',
  '',
  "I'm reaching out from Raphie. We help support teams automate verification and payout questions.",
  '',
  'Would you be open to a quick call next week?',
  '',
  'Best,',
  'Raphie',
].join('\n');

test('a clean email has no violations', () => {
  assert.deepEqual(constraints.validate(CLEAN_EMAIL), []);
});

test('flags an em dash', () => {
  const text = 'Hi Jane. We offer fast replies — and clean handoffs.';
  assert.equal(constraints.validate(text).length, 1);
});

test('flags "Furthermore" or "Additionally" at the start of a sentence', () => {
  const furthermore = 'We help teams. Furthermore, we deflect tickets.';
  const additionally = 'We help teams. Additionally, we deflect tickets.';

  assert.ok(constraints.validate(furthermore).length >= 1);
  assert.ok(constraints.validate(additionally).length >= 1);
});

test('allows "additionally" mid-sentence', () => {
  const text = 'We help teams, and additionally we deflect tickets.';
  assert.deepEqual(constraints.validate(text), []);
});

test('flags the word "fantastic" (case-insensitive)', () => {
  assert.ok(constraints.validate('This is a Fantastic tool.').length >= 1);
});

test('allows at most one exclamation mark', () => {
  assert.deepEqual(constraints.validate('Hi Jane. Great to meet you!'), []);
  assert.ok(constraints.validate('Hi Jane! Great to meet you!').length >= 1);
});

test('flags two consecutive sentences starting with the same word', () => {
  const text = 'We help teams. We deflect tickets.';
  assert.ok(constraints.validate(text).length >= 1);
});

test('describe() lists the rules for use in a prompt', () => {
  const rules = constraints.describe().join('\n');

  assert.match(rules, /em dash/i);
  assert.match(rules, /fantastic/i);
  assert.match(rules, /exclamation/i);
});

test('flags a sentence longer than 30 words', () => {
  const thirty = Array(30).fill('word').join(' ') + '.';
  const thirtyOne = Array(31).fill('word').join(' ') + '.';

  assert.deepEqual(constraints.validate(thirty), []);
  assert.ok(constraints.validate(thirtyOne).length >= 1);
});
