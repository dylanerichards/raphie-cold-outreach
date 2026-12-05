import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildMessages, generateEmail } from '../src/generator.js';

const input = {
  name: 'Alex Gould',
  company: 'Big Bet Sports',
  description: 'A sportsbook operator with high withdrawal volume and frequent KYC tickets',
  tone: 'direct',
};

function combinedText(messages) {
  return messages.map((m) => m.content).join('\n');
}

test('prompt encodes the recipient, company, and description', () => {
  const text = combinedText(buildMessages({ input }));

  assert.match(text, /Alex Gould/);
  assert.match(text, /Big Bet Sports/);
  assert.match(text, /high withdrawal volume/);
});

test('prompt reflects the chosen tone', () => {
  const direct = combinedText(buildMessages({ input: { ...input, tone: 'direct' } }));
  const warm = combinedText(buildMessages({ input: { ...input, tone: 'warm' } }));

  assert.match(direct, /direct/i);
  assert.match(warm, /warm/i);
  assert.notEqual(direct, warm);
});

test('prompt requires the mandatory email elements', () => {
  const text = combinedText(buildMessages({ input }));

  // Why the company's space is a candidate for automation.
  assert.match(text, /automat/i);
  // Raphie's value proposition.
  assert.match(text, /Raphie/);
  // A suggestion to meet / hop on a call.
  assert.match(text, /\bcall\b|meet/i);
});

test('generateEmail returns the model output via the injected client', async () => {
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

  const email = await generateEmail({ input, client: fakeClient, model: 'test-model' });

  assert.equal(email, 'Hi Alex,\n\nGreat fit.\n\nRaphie');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].model, 'test-model');
  assert.ok(Array.isArray(calls[0].messages) && calls[0].messages.length > 0);
});
