// Client for the go-to-market helper endpoint.
//
// POST { name } -> structured GTM hints:
//   { vertical, companyType, operatingRegions, supportMotion,
//     isCryptoRelated, kycAmlIntensity, confidence }
//
// Reliability handling:
//   - Per-attempt timeout via AbortController (slow responses are abandoned).
//   - Retry with exponential backoff on 503 and on timeout/network errors.
//   - Any persistent failure resolves to null (never throws) so email
//     generation can still proceed without hints.

import { config } from './config.js';

const DEFAULTS = {
  timeoutMs: 5000,
  retries: 2,
  backoffMs: 300,
};

async function postOnce(endpoint, name, { fetchImpl, timeoutMs }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name }),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchCompanyAnalysis(companyName, options = {}) {
  const {
    fetchImpl = fetch,
    endpoint = config.gtmEndpoint,
    timeoutMs = DEFAULTS.timeoutMs,
    retries = DEFAULTS.retries,
    backoffMs = DEFAULTS.backoffMs,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  } = options;

  for (let attempt = 0; attempt <= retries; attempt++) {
    const retriable = attempt < retries;
    try {
      const response = await postOnce(endpoint, companyName, { fetchImpl, timeoutMs });

      if (response.status === 503) {
        if (retriable) {
          await sleep(backoffMs * 2 ** attempt);
          continue;
        }
        return null;
      }

      if (!response.ok) return null; // non-retriable failure -> fallback

      return await response.json();
    } catch {
      // Timeout (abort) or network error.
      if (retriable) {
        await sleep(backoffMs * 2 ** attempt);
        continue;
      }
      return null;
    }
  }

  return null;
}
