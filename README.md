# Raphie Cold Outreach CLI

A command-line tool that generates cold outreach emails for Raphie, aimed at
companies in the iGaming / sports betting ecosystem that could benefit from
customer service automation. It combines user-provided context with hints from
a go-to-market helper endpoint and the OpenAI API.

## Status

Working end to end: the CLI collects input, enriches it with GTM hints (when the
helper responds confidently), and generates a tailored email via the OpenAI API.
The "must not feel AI-generated" output validator is the remaining piece.

## Setup

```bash
npm install
cp .env.example .env   # then add your OPENAI_API_KEY
```

## Usage

```bash
npm start
```

The CLI will prompt for:

- Recipient's name (e.g. "Alex Gould")
- Company name (e.g. "Big Bet Sports")
- Short company description
- Tone: `direct` or `warm`

## Structure

| File                  | Responsibility                                            |
| --------------------- | --------------------------------------------------------- |
| `src/index.js`        | Entry point; orchestrates the flow                        |
| `src/cli.js`          | `readline` prompts for input parameters                   |
| `src/gtm.js`          | Go-to-market helper endpoint client (timeout/retry/503)   |
| `src/generator.js`    | Prompt construction + OpenAI call                         |
| `src/constraints.js`  | Enforces the "must not feel AI-generated" output rules    |
| `src/config.js`       | Environment/config                                        |

## Notes / design decisions

### GTM helper reliability

`src/gtm.js` wraps the helper endpoint defensively:

- **Timeout** — each attempt is abandoned after 5s via `AbortController`.
- **Retry** — on `503` and on timeout/network errors, up to 2 retries (3 attempts
  total) with exponential backoff (300ms → 600ms).
- **Graceful fallback** — any persistent failure resolves to `null` rather than
  throwing, so the email is still generated from the user's own input.

### Confidence handling

The helper's `confidence` (0.0–1.0) reflects how much it actually knows about the
company. We gate on a single threshold, **0.5**:

- **confidence ≥ 0.5** — the hints (vertical, company type, regions, support
  motion, KYC/AML intensity, etc.) are folded into the prompt to tailor the email.
- **confidence < 0.5** — the hints are ignored entirely; the email is built only
  from the user's own company description.

Reasoning: below the midpoint a hint is "more likely wrong than right," and a
confident-sounding email built on a bad guess is worse than one built only on
what the user told us. 0.5 is a deliberately simple, defensible line; the
constant lives in `src/generator.js` (`CONFIDENCE_THRESHOLD`) and is easy to tune.

### Which fields add value vs. noise

When the hints are trusted, we don't dump them into the prompt as a flat list.
`EmailGenerator` applies judgment about what matters:

- **`companyType` drives the framing.** It's mapped to the audience and the
  support challenges that type of company actually faces, so the email reads like
  the writer understands the recipient's world:
  - _operator_ → player-facing volume (verification/KYC, withdrawals, promo disputes, event spikes)
  - _B2B platform_ → client-facing integration/API/config questions
  - _supplier / payments provider_ → two-sided demand (operators **and** end users)
  - _affiliate_ → lighter support, more partner/payout/tracking questions
- **Crypto context is conditional.** Wallet/settlement framing appears only when
  `isCryptoRelated` is true; `isCryptoRelated: false` is dropped as noise.
- **Low-value fields are de-emphasized.** `operatingRegions` is passed only as
  optional regulatory color, and `confidence` never enters the email content.

The model is then told to weave in the details that matter and ignore the rest,
rather than restating fields mechanically.
