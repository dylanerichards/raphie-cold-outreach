# Raphie Cold Outreach CLI

A command-line tool that generates cold outreach emails for Raphie, aimed at
companies in the iGaming / sports betting ecosystem that could benefit from
customer service automation. It combines user-provided context with hints from
a go-to-market helper endpoint and the OpenAI API.

## Status

Working end to end: the CLI collects input, enriches it with GTM hints (when the
helper responds confidently), generates a tailored email via the OpenAI API, and
enforces the "must not feel AI-generated" output rules, regenerating when a draft
breaks them.

## Setup

```bash
npm install
cp .env.example .env   # then add your OPENAI_API_KEY
```

## Usage

### CLI

```bash
npm start
```

The CLI will prompt for:

- Recipient's name (e.g. "Alex Gould")
- Company name (e.g. "Big Bet Sports")
- Short company description
- Tone: `direct` or `warm`

### Web console (for testing)

```bash
npm run web   # then open http://127.0.0.1:4317
```

A small Tailwind dashboard for exercising the pipeline without the terminal. The
sidebar switches between three request types:

- **Generate email** — the full pipeline (GTM lookup → generation → checks), with
  the email, a pass/fail badge, the output checks, and the hints it used.
- **GTM lookup** — a company name → the raw helper hints and confidence.
- **Constraint check** — paste any text → which output rules it breaks.

The server (`web/server.js`) is zero-dependency Node `http`, reuses the exact same
pipeline classes as the CLI, and binds to `127.0.0.1` so the OpenAI key never
leaves the machine.

## Structure

| File                  | Responsibility                                            |
| --------------------- | --------------------------------------------------------- |
| `src/index.js`        | Entry point; orchestrates the flow                        |
| `src/cli.js`          | `readline` prompts for input parameters                   |
| `src/gtm.js`          | Go-to-market helper endpoint client (timeout/retry/503)   |
| `src/generator.js`    | Prompt construction + OpenAI call                         |
| `src/constraints.js`  | Enforces the "must not feel AI-generated" output rules    |
| `src/required-content.js` | Checks the required ("must include") elements are present |
| `src/config.js`       | Environment/config                                        |
| `web/`                | Zero-dependency local dashboard for testing the pipeline  |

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

### Output constraints ("must not feel AI-generated")

`src/constraints.js` (`EmailConstraints`) enforces Raphie's output rules:

- **Hard bans:** em dashes; sentences starting with "Furthermore"/"Additionally";
  the word "fantastic".
- **Structural:** at most one exclamation mark; no two consecutive sentences
  starting with the same word; no sentence longer than 30 words.

`validate(text)` returns a list of human-readable violations (empty when clean).
Enforcement is two-layered:

1. **Proactive** — the rules are stated up front in the prompt. `describe()` is
   the single source of truth, so the prompt and the validator can't drift apart.
2. **Reactive (regeneration)** — after each draft, `EmailGenerator` validates the
   output; if it breaks any rule it regenerates (up to 3 attempts), feeding the
   specific violations back to the model as corrective guidance. If the cap is
   reached, the best-effort draft is returned and the CLI warns about what's left.

### Required content ("must include")

`src/required-content.js` (`RequiredContent`) is the positive counterpart to the
bans: it checks that the email actually contains the required elements — the
recipient's name, the company name, a call-to-action, the automation value
proposition, and a mention of Raphie. The generator runs it in the same
regeneration loop, so a draft that drops a required element is regenerated too.

Matching is intentionally lenient to avoid needless regeneration: the recipient is
matched on first name (emails greet "Hi Jane,"), and the company on its distinctive
leading token (emails use possessives like "Riverline's").

## Testing

```bash
npm test
```

Uses the Node built-in test runner (no extra dependencies). The prompt builder,
constraint validator, GTM client, and regeneration loop are all unit-tested with
injected fakes, so the suite runs fast and never calls the real OpenAI or helper
APIs.

## A note on the live helper endpoint

At the time of writing, the helper endpoint returns `503` for every request
because its own backend model was retired upstream (`model:
claude-sonnet-4-5-20250929 ... retired on 2026-11-30`). This is a server-side
failure, not a client bug — and it exercises exactly the reliability path the
challenge describes: the client retries, then falls back to `null`, and the email
is still generated from the user's input. The tailoring logic was verified by
feeding hand-built hint payloads straight to the generator.

## With more time

- **Enforce the "must include" requirements**, not just the bans: validate that
  the recipient name, company name, and a call-to-action actually appear, and
  regenerate if they don't — reusing the existing regeneration loop.
- **Tone-specific sign-off** ("Warm regards" for warm, "Best" for direct) to match
  the sample emails more closely.
- **Few-shot prompting** using the two provided examples to pull output style even
  closer to what Raphie wants.
- **Non-interactive mode** (CLI flags or piped JSON) for scripting and easier
  end-to-end testing without the TTY select.
- **Tooling**: ESLint + Prettier and a CI workflow running `npm test`.
- **Sturdier sentence tokenizer** for the constraint checker (handle abbreviations
  and edge punctuation beyond the current line/punctuation split).
- **Config surface**: make the confidence threshold, model, and retry policy
  env-configurable, and cache GTM responses per company name.
