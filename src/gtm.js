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

  async fetchCompanyAnalysis(companyName) {
    for (let attempt = 0; attempt <= this.#retries; attempt++) {
      const retriable = attempt < this.#retries;
      try {
        const response = await this.#postOnce(companyName);

        if (response.status === 503) {
          if (retriable) {
            await this.#sleep(this.#backoffMs * 2 ** attempt);
            continue;
          }
          return null;
        }

        if (!response.ok) return null; // non-retriable failure -> fallback

        return await response.json();
      } catch {
        // Timeout (abort) or network error.
        if (retriable) {
          await this.#sleep(this.#backoffMs * 2 ** attempt);
          continue;
        }
        return null;
      }
    }

    return null;
  }
}
