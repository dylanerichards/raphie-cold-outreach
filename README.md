# Raphie Cold Outreach CLI

A command-line tool that generates cold outreach emails for Raphie, aimed at
companies in the iGaming / sports betting ecosystem that could benefit from
customer service automation. It combines user-provided context with hints from
a go-to-market helper endpoint and the OpenAI API.

## Status

Project scaffold only — module structure and dependencies are in place.
Implementation is pending (see `TODO`s in `src/`).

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

- **Confidence handling**: the helper's `confidence` field will gate how much
  the generated email leans on its hints. (Threshold and behavior to be
  documented here once implemented.)
