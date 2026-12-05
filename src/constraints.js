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
// TODO: implement a validator that returns the list of violations, so the
//       generator can reject/regenerate until the email passes.

export function validateEmail(text) {
  throw new Error('Not implemented');
}
