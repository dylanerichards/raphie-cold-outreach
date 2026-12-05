import 'dotenv/config';

// Central place for configuration and environment-derived values.
// TODO: validate OPENAI_API_KEY presence before running the generator.

export const config = {
  openaiApiKey: process.env.OPENAI_API_KEY,
  openaiModel: process.env.OPENAI_MODEL || 'gpt-4o-mini',
  gtmEndpoint:
    process.env.GTM_ENDPOINT ||
    'https://code-challenge-basic-463015353641.us-central1.run.app/company-analysis',
};
