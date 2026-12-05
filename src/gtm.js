// Client for the go-to-market helper endpoint.
//
// POST { name } -> structured GTM hints:
//   { vertical, companyType, operatingRegions, supportMotion,
//     isCryptoRelated, kycAmlIntensity, confidence }
//
// Reliability notes to handle in the implementation:
//   - Responses can occasionally take several seconds (timeout).
//   - Endpoint may return 503 under load (retry with backoff).
//   - `confidence` (0.0-1.0) gates how much we trust the hints.
//
// TODO: implement fetch call, timeout, retry/backoff, and graceful
//       fallback when the endpoint fails so email generation still works.

export async function fetchCompanyAnalysis(companyName) {
  throw new Error('Not implemented');
}
