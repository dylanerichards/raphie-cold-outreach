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

export class GtmClient {
  #fetchImpl;
  #endpoint;
  #timeoutMs;
  #retries;
  #backoffMs;
  #sleep;

  constructor({
    fetchImpl = fetch,
    endpoint = config.gtmEndpoint,
    timeoutMs = 5000,
    retries = 2,
    backoffMs = 300,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  } = {}) {
    this.#fetchImpl = fetchImpl;
    this.#endpoint = endpoint;
    this.#timeoutMs = timeoutMs;
    this.#retries = retries;
    this.#backoffMs = backoffMs;
    this.#sleep = sleep;
  }

  async #postOnce(name) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.#timeoutMs);
    try {
      return await this.#fetchImpl(this.#endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name }),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  // Reads a short snippet of the response body for diagnostics, tolerating
  // responses (and test fakes) that can't produce a body.
  async #bodySnippet(response) {
    try {
      const text = await response.text();
      return text ? `: ${text.slice(0, 2000)}` : '';
    } catch {
      return '';
    }
  }

  // The hints, or null on failure. Backwards-compatible convenience over analyze().
  async fetchCompanyAnalysis(companyName) {
    return (await this.analyze(companyName)).hints;
  }

  // Like fetchCompanyAnalysis but also reports what happened, for debugging:
  //   { hints, attempts, status, error }
  // status is the last HTTP status seen (null if the request never responded);
  // error is a human-readable reason on failure (null on success).
  async analyze(companyName) {
    let attempts = 0;
    let status = null;

    for (let attempt = 0; attempt <= this.#retries; attempt++) {
      const retriable = attempt < this.#retries;
      attempts += 1;
      try {
        const response = await this.#postOnce(companyName);
        status = response.status;

        if (response.status === 503) {
          const error = `503 Service Unavailable${await this.#bodySnippet(response)}`;
          if (retriable) {
            await this.#sleep(this.#backoffMs * 2 ** attempt);
            continue;
          }
          return { hints: null, attempts, status, error };
        }

        if (!response.ok) {
          const error =
            `${response.status} ${response.statusText ?? ''}`.trim() +
            (await this.#bodySnippet(response));
          return { hints: null, attempts, status, error };
        }

        const hints = await response.json();
        return { hints, attempts, status, error: null };
      } catch (err) {
        status = null;
        const error =
          err?.name === 'AbortError'
            ? `Timed out after ${this.#timeoutMs}ms`
            : (err?.message ?? 'Network error');
        if (retriable) {
          await this.#sleep(this.#backoffMs * 2 ** attempt);
          continue;
        }
        return { hints: null, attempts, status, error };
      }
    }

    return { hints: null, attempts, status, error: 'Request failed' };
  }
}
