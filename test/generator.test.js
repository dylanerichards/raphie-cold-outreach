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

test('prompt states the hard output constraints up front', () => {
  const text = combinedText(messagesFor({ input }));

  assert.match(text, /em dash/i);
  assert.match(text, /fantastic/i);
});

test('prompt instructs signing as Raphie without placeholders', () => {
  const text = combinedText(messagesFor({ input }));

  assert.match(text, /placeholder/i);
  assert.match(text, /sign/i);
});

test('prompt uses a tone-specific sign-off', () => {
  const direct = combinedText(messagesFor({ input: { ...input, tone: 'direct' } }));
  const warm = combinedText(messagesFor({ input: { ...input, tone: 'warm' } }));

  assert.match(direct, /"Best,"/);
  assert.match(warm, /"Warm regards,"/);
  assert.doesNotMatch(direct, /Warm regards/);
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

test('tailors to an operator with player-facing support challenges', () => {
  const gtm = { ...highConfidenceGtm, companyType: 'operator' };
  const text = combinedText(messagesFor({ input, gtm }));

  assert.match(text, /player/i);
});

test('tailors differently for a B2B platform than for an operator', () => {
  const platform = combinedText(
    messagesFor({ input, gtm: { ...highConfidenceGtm, companyType: 'B2B platform' } }),
  );
  const operator = combinedText(
    messagesFor({ input, gtm: { ...highConfidenceGtm, companyType: 'operator' } }),
  );

  assert.match(platform, /client|integration/i);
  assert.notEqual(platform, operator);
});

test('mentions wallet/crypto flows only when the company is crypto-related', () => {
  const crypto = combinedText(
    messagesFor({
      input,
      gtm: { ...highConfidenceGtm, companyType: 'payments provider', isCryptoRelated: true },
    }),
  );
  const plain = combinedText(
    messagesFor({
      input,
      gtm: { ...highConfidenceGtm, companyType: 'payments provider', isCryptoRelated: false },
    }),
  );

  assert.match(crypto, /wallet|crypto/i);
  assert.doesNotMatch(plain, /wallet|crypto/i);
});

test('builds a valid prompt when no GTM hints are provided', () => {
  const text = combinedText(messagesFor({ input, gtm: null }));

  assert.match(text, /Alex Gould/);
  assert.doesNotMatch(text, /igaming/);
});

// A client that returns scripted outputs in order (repeats the last one).
function scriptedClient(outputs) {
  const calls = [];
  return {
    calls,
    chat: {
      completions: {
        create: async (args) => {
          calls.push(args);
          const content = outputs[Math.min(calls.length - 1, outputs.length - 1)];
          return { choices: [{ message: { content } }] };
        },
      },
    },
  };
}

// Isolate the regeneration-loop tests from the required-content validator so
// they turn only on the constraint rules under test.
const noRequiredContent = { validate: () => [] };

const DIRTY_EMAIL = 'Hi Jane. We offer fast replies — and clean handoffs.'; // em dash
const CLEAN_EMAIL = [
  'Hi Jane.',
  '',
  'We help teams automate verification and payouts.',
  '',
  'Would you be open to a call?',
  '',
  'Raphie',
].join('\n');

test('regenerates when a draft violates constraints and returns the first clean draft', async () => {
  const client = scriptedClient([DIRTY_EMAIL, CLEAN_EMAIL]);
  const generator = new EmailGenerator({
    client,
    model: 'm',
    maxAttempts: 3,
    requiredContent: noRequiredContent,
  });

  const email = await generator.generate({ input });

  assert.equal(email, CLEAN_EMAIL);
  assert.equal(client.calls.length, 2);
  // The violation is fed back to the model on the retry.
  const retryPrompt = client.calls[1].messages.map((m) => m.content).join('\n');
  assert.match(retryPrompt, /em dash|previous draft/i);
});

test('returns the last draft after exhausting regeneration attempts', async () => {
  const client = scriptedClient([DIRTY_EMAIL]); // never clean
  const generator = new EmailGenerator({
    client,
    model: 'm',
    maxAttempts: 2,
    requiredContent: noRequiredContent,
  });

  const email = await generator.generate({ input });

  assert.equal(email, DIRTY_EMAIL);
  assert.equal(client.calls.length, 2);
});

test('regenerates when a required element is missing', async () => {
  // First draft omits the company name; second includes everything.
  const missingCompany = 'Hi Alex. We can automate tickets with Raphie. Open to a call?';
  const complete = 'Hi Alex. Big Bet Sports can automate tickets with Raphie. Open to a call?';
  const client = scriptedClient([missingCompany, complete]);
  const generator = new EmailGenerator({ client, model: 'm', maxAttempts: 3 });

  const email = await generator.generate({ input });

  assert.equal(email, complete);
  assert.equal(client.calls.length, 2);
  const retryPrompt = client.calls[1].messages.map((m) => m.content).join('\n');
  assert.match(retryPrompt, /company|previous draft/i);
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

  const generator = new EmailGenerator({
    client: fakeClient,
    model: 'test-model',
    constraints: { validate: () => [], describe: () => [] },
    requiredContent: noRequiredContent,
  });
  const email = await generator.generate({ input });

  assert.equal(email, 'Hi Alex,\n\nGreat fit.\n\nRaphie');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].model, 'test-model');
  assert.ok(Array.isArray(calls[0].messages) && calls[0].messages.length > 0);
});
