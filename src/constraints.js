// Enforces Raphie's "must not feel AI-generated" output constraints.
//
// Hard bans (must never appear):
//   - Em dashes
//   - "Furthermore" / "Additionally" at the start of a sentence
//   - The word "fantastic"
//
// Structural constraints:
//   - At most one exclamation mark in the whole email
//   - No two consecutive sentences starting with the same word
//   - No sentence longer than 30 words
//
// validate() returns a list of human-readable violation messages (empty when
// the email passes), so callers can reject/regenerate until it is clean and can
// feed the messages back to the model as corrective guidance.

const MAX_EXCLAMATIONS = 1;
const MAX_WORDS_PER_SENTENCE = 30;
const SENTENCE_INITIAL_BANS = ['furthermore', 'additionally'];

export class EmailConstraints {
  // Human-readable statement of the rules, for use as proactive prompt guidance.
  // Kept here so the prompt and the validator never drift apart.
  describe() {
    return [
      'Do not use em dashes (—).',
      'Do not start a sentence with "Furthermore" or "Additionally".',
      'Do not use the word "fantastic".',
      `Use at most ${MAX_EXCLAMATIONS} exclamation mark in the whole email.`,
      'Do not start two consecutive sentences with the same word.',
      `Keep every sentence to ${MAX_WORDS_PER_SENTENCE} words or fewer.`,
    ];
  }

  // Splits into sentence-sized units: first by line (so greetings and the
  // signature stand alone), then by sentence-ending punctuation within a line.
  #sentences(text) {
    return text
      .split(/\n+/)
      .flatMap((line) => line.split(/(?<=[.!?])\s+/))
      .map((s) => s.trim())
      .filter(Boolean);
  }

  #firstWord(sentence) {
    const match = sentence.match(/[A-Za-z']+/);
    return match ? match[0].toLowerCase() : null;
  }

  validate(text) {
    const violations = [];
    const sentences = this.#sentences(text);

    if (text.includes('—')) {
      violations.push('Contains an em dash (—); use a comma, period, or rephrase.');
    }

    if (/\bfantastic\b/i.test(text)) {
      violations.push('Contains the banned word "fantastic".');
    }

    const exclamations = (text.match(/!/g) ?? []).length;
    if (exclamations > MAX_EXCLAMATIONS) {
      violations.push(
        `Contains ${exclamations} exclamation marks; use at most ${MAX_EXCLAMATIONS}.`,
      );
    }

    for (const sentence of sentences) {
      const firstWord = this.#firstWord(sentence);

      if (firstWord && SENTENCE_INITIAL_BANS.includes(firstWord)) {
        violations.push(`A sentence starts with the banned word "${firstWord}".`);
      }

      const wordCount = sentence.split(/\s+/).filter(Boolean).length;
      if (wordCount > MAX_WORDS_PER_SENTENCE) {
        violations.push(
          `A sentence is ${wordCount} words long; keep sentences to ${MAX_WORDS_PER_SENTENCE} words or fewer.`,
        );
      }
    }

    for (let i = 1; i < sentences.length; i++) {
      const prev = this.#firstWord(sentences[i - 1]);
      const curr = this.#firstWord(sentences[i]);
      if (prev && curr && prev === curr) {
        violations.push(`Two consecutive sentences both start with "${curr}".`);
      }
    }

    return violations;
  }
}
