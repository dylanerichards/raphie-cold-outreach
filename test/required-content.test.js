import { test } from 'node:test';
import assert from 'node:assert/strict';

import { RequiredContent } from '../src/required-content.js';

const required = new RequiredContent();

const input = { name: 'Alex Gould', company: 'Big Bet Sports' };

const GOOD_EMAIL = [
  'Hi Alex,',
  '',
  'Big Bet Sports can automate repetitive support tickets with Raphie.',
  '',
  'Would you be open to a quick call?',
  '',
  'Raphie',
].join('\n');

test('passes when every required element is present', () => {
  assert.deepEqual(required.validate(GOOD_EMAIL, input), []);
});

test('accepts a first-name-only greeting', () => {
  // Recipient is "Jane Doe" but the email greets "Hi Jane," — still valid.
  const text = 'Hi Jane. Acme can automate tickets with Raphie. Open to a call?';
  const result = required.validate(text, { name: 'Jane Doe', company: 'Acme' });

  assert.ok(!result.some((v) => /recipient/i.test(v)));
});

test('accepts a possessive form of the company name', () => {
  // Input company "Riverline Sportsbook"; email says "Riverline's".
  const text = "Hi Jane. Riverline's team can automate tickets with Raphie. Open to a call?";
  const result = required.validate(text, { name: 'Jane Doe', company: 'Riverline Sportsbook' });

  assert.ok(!result.some((v) => /company/i.test(v)));
});

test('flags a missing recipient name', () => {
  const text = 'Hi there. Big Bet Sports can automate tickets with Raphie. Open to a call?';
  assert.ok(required.validate(text, input).some((v) => /recipient/i.test(v)));
});

test('flags a missing company name', () => {
  const text = 'Hi Alex. We can automate tickets with Raphie. Open to a call?';
  assert.ok(required.validate(text, input).some((v) => /company/i.test(v)));
});

test('flags a missing call-to-action', () => {
  const text = 'Hi Alex. Big Bet Sports can automate tickets with Raphie.';
  assert.ok(required.validate(text, input).some((v) => /call|meet/i.test(v)));
});

test('flags missing Raphie / value proposition', () => {
  const text = 'Hi Alex. Big Bet Sports can automate tickets. Open to a call?';
  assert.ok(required.validate(text, input).some((v) => /raphie/i.test(v)));
});
