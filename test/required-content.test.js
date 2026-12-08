import { test, expect } from '@jest/globals';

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
  expect(required.validate(GOOD_EMAIL, input)).toEqual([]);
});

test('accepts a first-name-only greeting', () => {
  // Recipient is "Jane Doe" but the email greets "Hi Jane," — still valid.
  const text = 'Hi Jane. Acme can automate tickets with Raphie. Open to a call?';
  const result = required.validate(text, { name: 'Jane Doe', company: 'Acme' });

  expect(result.some((v) => /recipient/i.test(v))).toBe(false);
});

test('accepts a possessive form of the company name', () => {
  // Input company "Riverline Sportsbook"; email says "Riverline's".
  const text = "Hi Jane. Riverline's team can automate tickets with Raphie. Open to a call?";
  const result = required.validate(text, { name: 'Jane Doe', company: 'Riverline Sportsbook' });

  expect(result.some((v) => /company/i.test(v))).toBe(false);
});

test('flags a missing recipient name', () => {
  const text = 'Hi there. Big Bet Sports can automate tickets with Raphie. Open to a call?';
  expect(required.validate(text, input).some((v) => /recipient/i.test(v))).toBe(true);
});

test('flags a missing company name', () => {
  const text = 'Hi Alex. We can automate tickets with Raphie. Open to a call?';
  expect(required.validate(text, input).some((v) => /company/i.test(v))).toBe(true);
});

test('flags a missing call-to-action', () => {
  const text = 'Hi Alex. Big Bet Sports can automate tickets with Raphie.';
  expect(required.validate(text, input).some((v) => /call|meet/i.test(v))).toBe(true);
});

test('flags missing Raphie / value proposition', () => {
  const text = 'Hi Alex. Big Bet Sports can automate tickets. Open to a call?';
  expect(required.validate(text, input).some((v) => /raphie/i.test(v))).toBe(true);
});

test('locate returns a present entry with a correct range for each criterion', () => {
  const found = required.locate(GOOD_EMAIL, input);
  const byKey = Object.fromEntries(found.map((f) => [f.key, f]));
  expect(found.map((f) => f.key)).toEqual(['name', 'company', 'cta', 'automation', 'raphie']);
  for (const key of ['name', 'company', 'cta', 'automation', 'raphie']) {
    expect(byKey[key].present).toBe(true);
    const [s, e] = byKey[key].range;
    expect(e).toBeGreaterThan(s);
  }
  // Ranges point at the real substrings.
  expect(GOOD_EMAIL.slice(...byKey.name.range)).toBe('Alex');
  expect(GOOD_EMAIL.slice(...byKey.company.range)).toBe('Big Bet Sports');
  expect(GOOD_EMAIL.slice(...byKey.automation.range)).toBe('automat');
  expect(GOOD_EMAIL.slice(...byKey.raphie.range).toLowerCase()).toBe('raphie');
  expect(GOOD_EMAIL.slice(...byKey.cta.range).toLowerCase()).toBe('call');
});

test('locate marks an absent criterion', () => {
  const text = 'Hi Alex. Big Bet Sports can automate tickets. Open to a call?'; // no "Raphie"
  const raphie = required.locate(text, input).find((f) => f.key === 'raphie');
  expect(raphie).toMatchObject({ present: false, range: null });
});

test('locate omits name and company when not supplied', () => {
  const keys = required
    .locate('Automate tickets with Raphie. Open to a call?', {})
    .map((f) => f.key);
  expect(keys).toEqual(['cta', 'automation', 'raphie']);
});

test('locate handles regex-special company names', () => {
  expect(() =>
    required.locate('Hi Alex. A+ Books loves Raphie automation. Call us?', {
      name: 'Alex',
      company: 'A+ Books',
    }),
  ).not.toThrow();
});

test('locate returns the first match only', () => {
  const text = 'Raphie. Raphie. Raphie automates. Call Alex at Big Bet Sports?';
  const raphie = required.locate(text, input).find((f) => f.key === 'raphie');
  expect(raphie.range[0]).toBe(0);
});
