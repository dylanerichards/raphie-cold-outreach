import { test, expect } from '@jest/globals';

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
  expect(constraints.validate(CLEAN_EMAIL)).toEqual([]);
});

test('flags an em dash', () => {
  const text = 'Hi Jane. We offer fast replies — and clean handoffs.';
  expect(constraints.validate(text)).toHaveLength(1);
});

test('flags "Furthermore" or "Additionally" at the start of a sentence', () => {
  const furthermore = 'We help teams. Furthermore, we deflect tickets.';
  const additionally = 'We help teams. Additionally, we deflect tickets.';

  expect(constraints.validate(furthermore).length).toBeGreaterThanOrEqual(1);
  expect(constraints.validate(additionally).length).toBeGreaterThanOrEqual(1);
});

test('allows "additionally" mid-sentence', () => {
  const text = 'We help teams, and additionally we deflect tickets.';
  expect(constraints.validate(text)).toEqual([]);
});

test('flags the word "fantastic" (case-insensitive)', () => {
  expect(constraints.validate('This is a Fantastic tool.').length).toBeGreaterThanOrEqual(1);
});

test('allows at most one exclamation mark', () => {
  expect(constraints.validate('Hi Jane. Great to meet you!')).toEqual([]);
  expect(constraints.validate('Hi Jane! Great to meet you!').length).toBeGreaterThanOrEqual(1);
});

test('flags two consecutive sentences starting with the same word', () => {
  const text = 'We help teams. We deflect tickets.';
  expect(constraints.validate(text).length).toBeGreaterThanOrEqual(1);
});

test('describe() lists the rules for use in a prompt', () => {
  const rules = constraints.describe().join('\n');

  expect(rules).toMatch(/em dash/i);
  expect(rules).toMatch(/fantastic/i);
  expect(rules).toMatch(/exclamation/i);
});

test('flags a sentence longer than 30 words', () => {
  const thirty = Array(30).fill('word').join(' ') + '.';
  const thirtyOne = Array(31).fill('word').join(' ') + '.';

  expect(constraints.validate(thirty)).toEqual([]);
  expect(constraints.validate(thirtyOne).length).toBeGreaterThanOrEqual(1);
});
