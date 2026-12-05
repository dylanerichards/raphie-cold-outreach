import { test } from 'node:test';
import assert from 'node:assert/strict';

import { fetchCompanyAnalysis } from '../src/gtm.js';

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

  const result = await fetchCompanyAnalysis('Big Bet Sports', {
    fetchImpl,
    endpoint: 'https://example.test/company-analysis',
    sleep: noSleep,
  });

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

  const result = await fetchCompanyAnalysis('Big Bet Sports', { fetchImpl, sleep: noSleep });

  assert.deepEqual(result, HINTS);
  assert.equal(calls.length, 2);
});

test('returns null after exhausting retries on persistent 503', async () => {
  const { fetchImpl, calls } = queuedFetch([
    jsonResponse(503, {}),
    jsonResponse(503, {}),
    jsonResponse(503, {}),
  ]);

  const result = await fetchCompanyAnalysis('Big Bet Sports', {
    fetchImpl,
    retries: 2,
    sleep: noSleep,
  });

  assert.equal(result, null);
  assert.equal(calls.length, 3); // initial + 2 retries
});

test('returns null when the request keeps failing (timeout / network error)', async () => {
  const { fetchImpl, calls } = queuedFetch([
    new Error('aborted'),
    new Error('aborted'),
    new Error('aborted'),
  ]);

  const result = await fetchCompanyAnalysis('Big Bet Sports', {
    fetchImpl,
    retries: 2,
    sleep: noSleep,
  });

  assert.equal(result, null);
  assert.equal(calls.length, 3);
});
