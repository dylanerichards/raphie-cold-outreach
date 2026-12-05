// OpenAI integration: builds the prompt and generates the email.
//
// Combines the CLI input (recipient, company, description, tone) with the
// GTM helper hints to produce a tailored cold outreach email.
//
// TODO:
//   - Build system/user prompts that encode Raphie's value proposition,
//     the tone, and the GTM-derived tailoring.
//   - Condition prompt on `confidence` (trust high-confidence hints,
//     downweight / ignore low-confidence ones).
//   - Call the OpenAI SDK and return the generated email text.

export async function generateEmail({ input, gtm }) {
  throw new Error('Not implemented');
}
