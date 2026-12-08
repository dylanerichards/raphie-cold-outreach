import { test, expect } from '@jest/globals';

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

  expect(result).toEqual({
    name: 'Alex Gould',
    company: 'Big Bet Sports',
    description: 'A sportsbook operator with high withdrawal volume',
    tone: 'direct',
  });
});

test('trims surrounding whitespace from the text fields', async () => {
  const ask = fakeAsker(['  Alex Gould  ', '  Big Bet Sports ', ' A sportsbook operator ']);
  const selectTone = async () => 'warm';

  const result = await new InputCollector({ ask, selectTone }).collect();

  expect(result.name).toBe('Alex Gould');
  expect(result.company).toBe('Big Bet Sports');
  expect(result.description).toBe('A sportsbook operator');
  expect(result.tone).toBe('warm');
});

test('offers "direct" and "warm" as the tone choices', async () => {
  const ask = fakeAsker(['Alex Gould', 'Big Bet Sports', 'A sportsbook operator']);

  let seenChoices;
  const selectTone = async ({ choices }) => {
    seenChoices = choices;
    return 'warm';
  };

  const result = await new InputCollector({ ask, selectTone }).collect();

  expect(result.tone).toBe('warm');
  expect(seenChoices.map((c) => c.value)).toEqual(['direct', 'warm']);
});
