import { test } from 'node:test';
import assert from 'node:assert/strict';

import { InputCollector } from '../src/cli.js';

// Build a fake `ask` that returns queued answers in order, for the text fields.
function fakeAsker(answers) {
  let i = 0;
  return async () => answers[i++];
}

test('collects recipient, company, description, and tone', async () => {
  const ask = fakeAsker([
    'Alex Gould',
    'Big Bet Sports',
    'A sportsbook operator with high withdrawal volume',
  ]);
  const selectTone = async () => 'direct';

  const result = await new InputCollector({ ask, selectTone }).collect();

  assert.deepEqual(result, {
    name: 'Alex Gould',
    company: 'Big Bet Sports',
    description: 'A sportsbook operator with high withdrawal volume',
    tone: 'direct',
  });
});

test('trims surrounding whitespace from the text fields', async () => {
  const ask = fakeAsker([
    '  Alex Gould  ',
    '  Big Bet Sports ',
    ' A sportsbook operator ',
  ]);
  const selectTone = async () => 'warm';

  const result = await new InputCollector({ ask, selectTone }).collect();

  assert.equal(result.name, 'Alex Gould');
  assert.equal(result.company, 'Big Bet Sports');
  assert.equal(result.description, 'A sportsbook operator');
  assert.equal(result.tone, 'warm');
});

test('offers "direct" and "warm" as the tone choices', async () => {
  const ask = fakeAsker(['Alex Gould', 'Big Bet Sports', 'A sportsbook operator']);

  let seenChoices;
  const selectTone = async ({ choices }) => {
    seenChoices = choices;
    return 'warm';
  };

  const result = await new InputCollector({ ask, selectTone }).collect();

  assert.equal(result.tone, 'warm');
  assert.deepEqual(
    seenChoices.map((c) => c.value),
    ['direct', 'warm'],
  );
});
