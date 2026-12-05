import { test } from 'node:test';
import assert from 'node:assert/strict';

import { EmailGenerator } from '../src/generator.js';

const input = {
  name: 'Alex Gould',
  company: 'Big Bet Sports',
  description: 'A sportsbook operator with high withdrawal volume and frequent KYC tickets',
  tone: 'direct',
};

const highConfidenceGtm = {
  vertical: 'igaming',
  companyType: 'operator',
  operatingRegions: ['US'],
  supportMotion: 'high_volume',
  isCryptoRelated: false,
  kycAmlIntensity: 'high',
  confidence: 0.85,
};

function combinedText(messages) {
  return messages.map((m) => m.content).join('\n');
}

function messagesFor(args) {
  return new EmailGenerator().buildMessages(args);
}

test('prompt encodes the recipient, company, and description', () => {
  const text = combinedText(messagesFor({ input }));

  assert.match(text, /Alex Gould/);
  assert.match(text, /Big Bet Sports/);
  assert.match(text, /high withdrawal volume/);
});

test('prompt reflects the chosen tone', () => {
  const direct = combinedText(messagesFor({ input: { ...input, tone: 'direct' } }));
  const warm = combinedText(messagesFor({ input: { ...input, tone: 'warm' } }));

  assert.match(direct, /direct/i);
  assert.match(warm, /warm/i);
  assert.notEqual(direct, warm);
});

test('prompt requires the mandatory email elements', () => {
  const text = combinedText(messagesFor({ input }));

  // Why the company's space is a candidate for automation.
  assert.match(text, /automat/i);
  // Raphie's value proposition.
  assert.match(text, /Raphie/);
  // A suggestion to meet / hop on a call.
  assert.match(text, /\bcall\b|meet/i);
});

test('folds in GTM hints when confidence is at/above the threshold', () => {
  const gtm = { ...highConfidenceGtm, confidence: EmailGenerator.CONFIDENCE_THRESHOLD };
  const text = combinedText(messagesFor({ input, gtm }));

  assert.match(text, /igaming/);
  assert.match(text, /high_volume/);
});

test('ignores GTM hints when confidence is below the threshold', () => {
  const gtm = { ...highConfidenceGtm, confidence: EmailGenerator.CONFIDENCE_THRESHOLD - 0.01 };
  const text = combinedText(messagesFor({ input, gtm }));

  assert.doesNotMatch(text, /igaming/);
  assert.doesNotMatch(text, /high_volume/);
});

test('builds a valid prompt when no GTM hints are provided', () => {
  const text = combinedText(messagesFor({ input, gtm: null }));

  assert.match(text, /Alex Gould/);
  assert.doesNotMatch(text, /igaming/);
});

test('generate() returns the model output via the injected client', async () => {
  const calls = [];
  const fakeClient = {
    chat: {
      completions: {
        create: async (args) => {
          calls.push(args);
          return { choices: [{ message: { content: '  Hi Alex,\n\nGreat fit.\n\nRaphie  ' } }] };
        },
      },
    },
  };

  const generator = new EmailGenerator({ client: fakeClient, model: 'test-model' });
  const email = await generator.generate({ input });

  assert.equal(email, 'Hi Alex,\n\nGreat fit.\n\nRaphie');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].model, 'test-model');
  assert.ok(Array.isArray(calls[0].messages) && calls[0].messages.length > 0);
});
