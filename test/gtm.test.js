import { test } from 'node:test';
import assert from 'node:assert/strict';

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

  assert.deepEqual(result, HINTS);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://example.test/company-analysis');
  assert.equal(calls[0].init.method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].init.body), { name: 'Big Bet Sports' });
});

test('retries on 503 and returns hints once it succeeds', async () => {
  const { fetchImpl, calls } = queuedFetch([
    jsonResponse(503, {}),
    jsonResponse(200, HINTS),
  ]);

  const client = new GtmClient({ fetchImpl, sleep: noSleep });
  const result = await client.fetchCompanyAnalysis('Big Bet Sports');

  assert.deepEqual(result, HINTS);
  assert.equal(calls.length, 2);
});

test('returns null after exhausting retries on persistent 503', async () => {
  const { fetchImpl, calls } = queuedFetch([
    jsonResponse(503, {}),
    jsonResponse(503, {}),
    jsonResponse(503, {}),
  ]);

  const client = new GtmClient({ fetchImpl, retries: 2, sleep: noSleep });
  const result = await client.fetchCompanyAnalysis('Big Bet Sports');

  assert.equal(result, null);
  assert.equal(calls.length, 3); // initial + 2 retries
});

test('returns null when the request keeps failing (timeout / network error)', async () => {
  const { fetchImpl, calls } = queuedFetch([
    new Error('aborted'),
    new Error('aborted'),
    new Error('aborted'),
  ]);

  const client = new GtmClient({ fetchImpl, retries: 2, sleep: noSleep });
  const result = await client.fetchCompanyAnalysis('Big Bet Sports');

  assert.equal(result, null);
  assert.equal(calls.length, 3);
});

test('analyze() reports status and attempts on success', async () => {
  const { fetchImpl } = queuedFetch([jsonResponse(200, HINTS)]);
  const client = new GtmClient({ fetchImpl, sleep: noSleep });

  const result = await client.analyze('Big Bet Sports');

  assert.deepEqual(result.hints, HINTS);
  assert.equal(result.status, 200);
  assert.equal(result.attempts, 1);
  assert.equal(result.error, null);
});

test('analyze() reports the 503 status and body on persistent failure', async () => {
  const { fetchImpl } = queuedFetch([
    jsonResponse(503, { message: 'model retired' }),
    jsonResponse(503, { message: 'model retired' }),
    jsonResponse(503, { message: 'model retired' }),
  ]);
  const client = new GtmClient({ fetchImpl, retries: 2, sleep: noSleep });

  const result = await client.analyze('Big Bet Sports');

  assert.equal(result.hints, null);
  assert.equal(result.status, 503);
  assert.equal(result.attempts, 3);
  assert.match(result.error, /503/);
  assert.match(result.error, /model retired/);
});

test('analyze() reports the error message on network/timeout failure', async () => {
  const { fetchImpl } = queuedFetch([new Error('boom'), new Error('boom'), new Error('boom')]);
  const client = new GtmClient({ fetchImpl, retries: 2, sleep: noSleep });

  const result = await client.analyze('Big Bet Sports');

  assert.equal(result.hints, null);
  assert.equal(result.status, null);
  assert.match(result.error, /boom/);
});
