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

**Live demo:** <https://peaceful-basin-33408-182c0bf5878d.herokuapp.com/> (hosted on
Heroku). The `/terminal` mock there is fully client-side; the live-pipeline
endpoints need an `OPENAI_API_KEY` configured on the dyno.

A small Tailwind dashboard for exercising the pipeline without the terminal. The
sidebar switches between three request types:

- **Generate email:** the full pipeline (GTM lookup, generation, then checks),
  showing the email, a pass/fail badge, the output checks, and the hints it used.
- **GTM lookup:** takes a company name and shows the raw helper hints and
  confidence.
- **Constraint check:** paste any text to see which output rules it breaks, with
  the offending spans highlighted in the field as you type.

The server (`web/server.js`) is zero-dependency Node `http`, reuses the same
pipeline classes as the CLI, and binds to `127.0.0.1` so the OpenAI key never
leaves the machine.

## Structure

| File                      | Responsibility                                            |
| ------------------------- | --------------------------------------------------------- |
| `src/index.js`            | Entry point; orchestrates the flow                        |
| `src/cli.js`              | `readline` prompts for input parameters                   |
| `src/gtm.js`              | Go-to-market helper endpoint client (timeout/retry/503)   |
| `src/generator.js`        | Prompt construction + OpenAI call                         |
| `src/constraints.js`      | Enforces the "must not feel AI-generated" output rules    |
| `src/required-content.js` | Checks the required ("must include") elements are present |
| `src/config.js`           | Environment/config                                        |
| `web/`                    | Zero-dependency local dashboard for testing the pipeline  |

## How it fits together

`src/index.js` is the whole pipeline in one place: collect input, look up hints,
generate, then warn if anything slipped through.

```js
const input = await collector.collect();

const { hints: gtm, status, error } = await gtmClient.analyze(input.company);
// ... logs whether hints were retrieved, or why not ...

const email = await generator.generate({ input, gtm });

const remaining = [...constraints.validate(email), ...requiredContent.validate(email, input)];
if (remaining.length > 0) {
  console.warn('\nWarning: the email still breaks some output rules after regeneration:');
  for (const violation of remaining) console.warn(`  - ${violation}`);
}
```

Every collaborator is injected through the constructor (the OpenAI client, the
GTM client's `fetch`, the validators), which is what lets the tests run the real
logic against fakes without touching the network.

## Notes / design decisions

### GTM helper reliability

`src/gtm.js` wraps the helper endpoint defensively.

Each attempt is abandoned after a timeout, so one slow response can't hang the
CLI:

```js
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
```

`analyze()` retries on `503` and on timeout/network errors with exponential
backoff (300ms, then 600ms), and any persistent failure resolves to `null`
instead of throwing, so generation can still proceed from the user's own input:

```js
for (let attempt = 0; attempt <= this.#retries; attempt++) {
  const retriable = attempt < this.#retries;
  try {
    const response = await this.#postOnce(companyName);
    status = response.status;

    if (response.status === 503) {
      const error = `503 Service Unavailable${await this.#bodySnippet(response)}`;
      if (retriable) {
        await this.#sleep(this.#backoffMs * 2 ** attempt); // 300ms, 600ms, ...
        continue;
      }
      return { hints: null, attempts, status, error };
    }

    const hints = await response.json();
    return { hints, attempts, status, error: null };
  } catch (err) {
    const error =
      err?.name === 'AbortError' ? `Timed out after ${this.#timeoutMs}ms` : err?.message;
    if (retriable) {
      await this.#sleep(this.#backoffMs * 2 ** attempt);
      continue;
    }
    return { hints: null, attempts, status: null, error };
  }
}
```

`analyze()` also returns `{ status, attempts, error }` alongside the hints, which
is what the CLI and the dashboard surface when a lookup fails.

### Confidence handling

The helper's `confidence` (0.0 to 1.0) reflects how much it actually knows about
the company. We gate on a single threshold, **0.5**: at or above it the hints
tailor the email; below it they are ignored entirely and we rely only on the
user's own description.

```js
// src/generator.js
static CONFIDENCE_THRESHOLD = 0.5;

#hintsSection(gtm) {
  if (!gtm || typeof gtm.confidence !== 'number' || gtm.confidence < this.#confidenceThreshold) {
    return null; // ignore the hints; build from the description alone
  }
  // ... otherwise turn the hints into prompt text ...
}
```

Reasoning: below the midpoint a hint is "more likely wrong than right." A
confident-sounding email built on a bad guess is worse than one built only on
what the user told us. 0.5 is a deliberately simple, defensible line, and the
constant is easy to tune.

### Which fields add value vs. noise

When the hints are trusted, we don't dump them into the prompt as a flat list.
`companyType` is mapped to the audience and the support challenges that type of
company actually faces, so the email reads like the writer understands the
recipient's world:

```js
// src/generator.js
#companyProfile(companyType) {
  const t = (companyType ?? '').toLowerCase();
  if (t.includes('operator'))
    return 'a B2C operator that supports players directly, so expect high player-facing volume: account verification and KYC, withdrawals and payout status, and promo or bonus eligibility disputes, with spikes around big events';
  if (t.includes('affiliate'))
    return 'an affiliate focused on marketing and acquisition, so expect lighter direct support, with more partner, payout, and tracking questions than consumer tickets';
  if (t.includes('platform') || t.includes('b2b'))
    return 'a B2B platform serving business clients, so expect client-facing integration, API, and configuration questions and technical escalations rather than high-volume consumer tickets';
  if (t.includes('supplier') || t.includes('provider') || t.includes('payment'))
    return 'a supplier serving operators and often their end users, so expect two-sided demand: operators needing fast answers and end users asking about payout status and settlement timing';
  return null;
}
```

Obvious noise is dropped: crypto framing appears only when the company is
actually crypto-related, and `confidence` never enters the email content.

```js
const lines = [
  profile ? `- This looks like ${profile}.` : gtm.companyType && `- Company type: ${gtm.companyType}`,
  gtm.vertical && `- Vertical: ${gtm.vertical}`,
  gtm.supportMotion && `- Support motion: ${gtm.supportMotion}`,
  // crypto only when relevant; isCryptoRelated:false is dropped as noise
  gtm.isCryptoRelated === true &&
    '- Crypto and wallet flows add payout-status, settlement-timing, and wallet-related tickets.',
].filter(Boolean);
```

The model is then told to weave in the details that matter and ignore the rest,
rather than restating fields mechanically.

### Tone and sign-off

The tone picks both the writing guidance and the sign-off, so a warm email closes
differently from a direct one, matching Raphie's sample emails:

```js
// src/generator.js
const TONE_SIGNOFF = { direct: 'Best', warm: 'Warm regards' };

const signoff = TONE_SIGNOFF[tone] ?? TONE_SIGNOFF.direct;
// ... system prompt ...
`Sign off with "${signoff}," on its own line, then "Raphie" on the next line.`;
```

### Output constraints ("must not feel AI-generated")

`src/constraints.js` (`EmailConstraints`) enforces Raphie's output rules. Hard
bans: em dashes, sentences starting with "Furthermore"/"Additionally", the word
"fantastic". Structural rules: at most one exclamation mark, no two consecutive
sentences starting with the same word, no sentence longer than 30 words.

```js
// src/constraints.js
validate(text) {
  const violations = [];

  if (text.includes('—')) {
    violations.push('Contains an em dash (—); use a comma, period, or rephrase.');
  }
  if (/\bfantastic\b/i.test(text)) {
    violations.push('Contains the banned word "fantastic".');
  }
  const exclamations = (text.match(/!/g) ?? []).length;
  if (exclamations > MAX_EXCLAMATIONS) {
    violations.push(`Contains ${exclamations} exclamation marks; use at most ${MAX_EXCLAMATIONS}.`);
  }
  // ... per-sentence checks: length, banned openers, repeated openers ...
  return violations;
}
```

Enforcement is two-layered. **Proactive:** the rules are stated up front in the
prompt, and `describe()` is the single source of truth so the prompt and the
validator can't drift apart. **Reactive:** after each draft, `EmailGenerator`
re-validates and regenerates (up to 3 attempts), feeding the specific violations
back to the model as corrective guidance:

```js
// src/generator.js
for (let attempt = 1; attempt <= this.#maxAttempts; attempt++) {
  const response = await openai.chat.completions.create({
    model: this.#model,
    messages: this.buildMessages({ input, gtm, violations }), // violations fed back in
  });

  email = response.choices[0].message.content.trim();
  violations = this.#review(email, input);

  if (violations.length === 0) return email;
}
return email; // best effort after maxAttempts; the CLI warns about leftovers
```

### Required content ("must include")

`src/required-content.js` (`RequiredContent`) is the positive counterpart to the
bans. It checks that the email contains the recipient's name, the company name, a
call-to-action, the automation value proposition, and a mention of Raphie.

Matching is intentionally lenient to avoid needless regeneration: the recipient
is matched on first name (emails greet "Hi Jane,"), and the company on its
distinctive leading token (emails use possessives like "Riverline's").

```js
// src/required-content.js
const firstName = (name ?? '').trim().split(/\s+/)[0];
if (firstName && !new RegExp(`\\b${escapeRegExp(firstName)}`, 'i').test(text)) {
  violations.push(`Missing the recipient's name ("${firstName}").`);
}

if (!CALL_TO_ACTION.test(text)) {
  violations.push('Missing a suggestion to meet or hop on a call.');
}
if (!/\bautomat/i.test(text)) {
  violations.push('Missing commentary on automation (the value proposition).');
}
```

## Testing

```bash
npm test
```

Runs the suite with [Jest](https://jestjs.io/). The project is ESM
(`"type": "module"`), so the tests run as native ES modules under
`node --experimental-vm-modules` (wired into the `test` script), which means
Jest needs no Babel transform. Because every collaborator is injected, the tests
drive the real logic against fakes. For example, a scripted OpenAI client lets
the regeneration loop be tested without the network:

```js
// test/generator.test.js
const client = scriptedClient([DIRTY_EMAIL, CLEAN_EMAIL]); // returns these in order
const generator = new EmailGenerator({ client, model: 'm', maxAttempts: 3 });

const email = await generator.generate({ input });

expect(email).toBe(CLEAN_EMAIL);
expect(client.calls).toHaveLength(2); // regenerated once
// the violation is fed back to the model on the retry
expect(client.calls[1].messages.map((m) => m.content).join('\n')).toMatch(
  /em dash|previous draft/i,
);
```

The prompt builder, constraint validator, GTM client, and regeneration loop are
all covered this way, so the suite runs fast and never calls the real OpenAI or
helper APIs.

## Development

```bash
npm run lint          # ESLint (flat config)
npm run format        # Prettier, write
npm run format:check  # Prettier, check only
```

ESLint (`eslint.config.js`) and Prettier keep the code consistent. A GitHub
Actions workflow (`.github/workflows/ci.yml`) runs the linter, the format check,
and the test suite on every push and pull request.

## A note on the live helper endpoint

At the time of writing, the helper endpoint returns `503` for every request
because its own backend model was retired upstream (`model:
claude-sonnet-4-5-20250929 ... retired on 2026-11-30`). This is a server-side
failure rather than a client bug, and it exercises exactly the reliability path
the challenge describes: the client retries, then falls back to `null`, and the
email is still generated from the user's input. The tailoring logic was verified
by feeding hand-built hint payloads straight to the generator.

## With more time

- **Sturdier sentence tokenizer** for the constraint checker (handle abbreviations
  and edge punctuation beyond the current line/punctuation split).
- **Config surface**: make the confidence threshold, model, and retry policy
  env-configurable, and cache GTM responses per company name.

## Bonus (talking points — not for evaluation)

The final commit is prefixed `BONUS:` in the git log. Everything in it was added
for discussion during the interview and is **not meant to be part of the graded
submission** — please evaluate the core work (the CLI, generator, and the
constraint / required-content checks) and treat the bonus commit as extras:

- **Test-runner migration** — moving the suite from the Node built-in test runner
  to Jest. A tooling choice worth discussing, orthogonal to the challenge itself.
- **Interactive annotation UI** — the web console's generated-email view highlights
  each required criterion at the sentence level, with an interactive legend:
  hovering a sentence or a legend chip spotlights the matching criterion, and
  clicking locks it.
