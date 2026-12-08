import { test, expect } from '@jest/globals';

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

  expect(text).toMatch(/Alex Gould/);
  expect(text).toMatch(/Big Bet Sports/);
  expect(text).toMatch(/high withdrawal volume/);
});

test('prompt reflects the chosen tone', () => {
  const direct = combinedText(messagesFor({ input: { ...input, tone: 'direct' } }));
  const warm = combinedText(messagesFor({ input: { ...input, tone: 'warm' } }));

  expect(direct).toMatch(/direct/i);
  expect(warm).toMatch(/warm/i);
  expect(direct).not.toBe(warm);
});

test('prompt states the hard output constraints up front', () => {
  const text = combinedText(messagesFor({ input }));

  expect(text).toMatch(/em dash/i);
  expect(text).toMatch(/fantastic/i);
});

test('prompt instructs signing as Raphie without placeholders', () => {
  const text = combinedText(messagesFor({ input }));

  expect(text).toMatch(/placeholder/i);
  expect(text).toMatch(/sign/i);
});

test('prompt uses a tone-specific sign-off', () => {
  const direct = combinedText(messagesFor({ input: { ...input, tone: 'direct' } }));
  const warm = combinedText(messagesFor({ input: { ...input, tone: 'warm' } }));

  expect(direct).toMatch(/"Best,"/);
  expect(warm).toMatch(/"Warm regards,"/);
  expect(direct).not.toMatch(/Warm regards/);
});

test('prompt requires the mandatory email elements', () => {
  const text = combinedText(messagesFor({ input }));

  // Why the company's space is a candidate for automation.
  expect(text).toMatch(/automat/i);
  // Raphie's value proposition.
  expect(text).toMatch(/Raphie/);
  // A suggestion to meet / hop on a call.
  expect(text).toMatch(/\bcall\b|meet/i);
});

test('folds in GTM hints when confidence is at/above the threshold', () => {
  const gtm = { ...highConfidenceGtm, confidence: EmailGenerator.CONFIDENCE_THRESHOLD };
  const text = combinedText(messagesFor({ input, gtm }));

  expect(text).toMatch(/igaming/);
  expect(text).toMatch(/high_volume/);
});

test('ignores GTM hints when confidence is below the threshold', () => {
  const gtm = { ...highConfidenceGtm, confidence: EmailGenerator.CONFIDENCE_THRESHOLD - 0.01 };
  const text = combinedText(messagesFor({ input, gtm }));

  expect(text).not.toMatch(/igaming/);
  expect(text).not.toMatch(/high_volume/);
});

test('tailors to an operator with player-facing support challenges', () => {
  const gtm = { ...highConfidenceGtm, companyType: 'operator' };
  const text = combinedText(messagesFor({ input, gtm }));

  expect(text).toMatch(/player/i);
});

test('tailors differently for a B2B platform than for an operator', () => {
  const platform = combinedText(
    messagesFor({ input, gtm: { ...highConfidenceGtm, companyType: 'B2B platform' } }),
  );
  const operator = combinedText(
    messagesFor({ input, gtm: { ...highConfidenceGtm, companyType: 'operator' } }),
  );

  expect(platform).toMatch(/client|integration/i);
  expect(platform).not.toBe(operator);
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

  expect(crypto).toMatch(/wallet|crypto/i);
  expect(plain).not.toMatch(/wallet|crypto/i);
});

test('builds a valid prompt when no GTM hints are provided', () => {
  const text = combinedText(messagesFor({ input, gtm: null }));

  expect(text).toMatch(/Alex Gould/);
  expect(text).not.toMatch(/igaming/);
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

  expect(email).toBe(CLEAN_EMAIL);
  expect(client.calls).toHaveLength(2);
  // The violation is fed back to the model on the retry.
  const retryPrompt = client.calls[1].messages.map((m) => m.content).join('\n');
  expect(retryPrompt).toMatch(/em dash|previous draft/i);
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

  expect(email).toBe(DIRTY_EMAIL);
  expect(client.calls).toHaveLength(2);
});

test('regenerates when a required element is missing', async () => {
  // First draft omits the company name; second includes everything.
  const missingCompany = 'Hi Alex. We can automate tickets with Raphie. Open to a call?';
  const complete = 'Hi Alex. Big Bet Sports can automate tickets with Raphie. Open to a call?';
  const client = scriptedClient([missingCompany, complete]);
  const generator = new EmailGenerator({ client, model: 'm', maxAttempts: 3 });

  const email = await generator.generate({ input });

  expect(email).toBe(complete);
  expect(client.calls).toHaveLength(2);
  const retryPrompt = client.calls[1].messages.map((m) => m.content).join('\n');
  expect(retryPrompt).toMatch(/company|previous draft/i);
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

  expect(email).toBe('Hi Alex,\n\nGreat fit.\n\nRaphie');
  expect(calls).toHaveLength(1);
  expect(calls[0].model).toBe('test-model');
  expect(Array.isArray(calls[0].messages)).toBe(true);
  expect(calls[0].messages.length).toBeGreaterThan(0);
});
