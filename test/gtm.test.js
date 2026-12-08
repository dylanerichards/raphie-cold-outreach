import { test, expect } from '@jest/globals';

import { GtmClient } from '../src/gtm.js';

const HINTS = {
  vertical: 'igaming',
  companyType: 'operator',
  operatingRegions: ['US'],
  supportMotion: 'high_volume',
  isCryptoRelated: false,
  kycAmlIntensity: 'high',
  confidence: 0.85,
};

function jsonResponse(status, body) {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

// A fetch stub that returns queued responses (or throws queued errors) in order.
function queuedFetch(outcomes) {
  const calls = [];
  let i = 0;
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    const outcome = outcomes[i++];
    if (outcome instanceof Error) throw outcome;
    return outcome;
  };
  return { fetchImpl, calls };
}

const noSleep = async () => {};

test('posts { name } as JSON and returns the parsed hints on success', async () => {
  const { fetchImpl, calls } = queuedFetch([jsonResponse(200, HINTS)]);

  const client = new GtmClient({
    fetchImpl,
    endpoint: 'https://example.test/company-analysis',
    sleep: noSleep,
  });
  const result = await client.fetchCompanyAnalysis('Big Bet Sports');

  expect(result).toEqual(HINTS);
  expect(calls).toHaveLength(1);
  expect(calls[0].url).toBe('https://example.test/company-analysis');
  expect(calls[0].init.method).toBe('POST');
  expect(JSON.parse(calls[0].init.body)).toEqual({ name: 'Big Bet Sports' });
});

test('retries on 503 and returns hints once it succeeds', async () => {
  const { fetchImpl, calls } = queuedFetch([jsonResponse(503, {}), jsonResponse(200, HINTS)]);

  const client = new GtmClient({ fetchImpl, sleep: noSleep });
  const result = await client.fetchCompanyAnalysis('Big Bet Sports');

  expect(result).toEqual(HINTS);
  expect(calls).toHaveLength(2);
});

test('returns null after exhausting retries on persistent 503', async () => {
  const { fetchImpl, calls } = queuedFetch([
    jsonResponse(503, {}),
    jsonResponse(503, {}),
    jsonResponse(503, {}),
  ]);

  const client = new GtmClient({ fetchImpl, retries: 2, sleep: noSleep });
  const result = await client.fetchCompanyAnalysis('Big Bet Sports');

  expect(result).toBeNull();
  expect(calls).toHaveLength(3); // initial + 2 retries
});

test('returns null when the request keeps failing (timeout / network error)', async () => {
  const { fetchImpl, calls } = queuedFetch([
    new Error('aborted'),
    new Error('aborted'),
    new Error('aborted'),
  ]);

  const client = new GtmClient({ fetchImpl, retries: 2, sleep: noSleep });
  const result = await client.fetchCompanyAnalysis('Big Bet Sports');

  expect(result).toBeNull();
  expect(calls).toHaveLength(3);
});

test('analyze() reports status and attempts on success', async () => {
  const { fetchImpl } = queuedFetch([jsonResponse(200, HINTS)]);
  const client = new GtmClient({ fetchImpl, sleep: noSleep });

  const result = await client.analyze('Big Bet Sports');

  expect(result.hints).toEqual(HINTS);
  expect(result.status).toBe(200);
  expect(result.attempts).toBe(1);
  expect(result.error).toBeNull();
});

test('analyze() reports the 503 status and body on persistent failure', async () => {
  const { fetchImpl } = queuedFetch([
    jsonResponse(503, { message: 'model retired' }),
    jsonResponse(503, { message: 'model retired' }),
    jsonResponse(503, { message: 'model retired' }),
  ]);
  const client = new GtmClient({ fetchImpl, retries: 2, sleep: noSleep });

  const result = await client.analyze('Big Bet Sports');

  expect(result.hints).toBeNull();
  expect(result.status).toBe(503);
  expect(result.attempts).toBe(3);
  expect(result.error).toMatch(/503/);
  expect(result.error).toMatch(/model retired/);
});

test('analyze() reports the error message on network/timeout failure', async () => {
  const { fetchImpl } = queuedFetch([new Error('boom'), new Error('boom'), new Error('boom')]);
  const client = new GtmClient({ fetchImpl, retries: 2, sleep: noSleep });

  const result = await client.analyze('Big Bet Sports');

  expect(result.hints).toBeNull();
  expect(result.status).toBeNull();
  expect(result.error).toMatch(/boom/);
});
