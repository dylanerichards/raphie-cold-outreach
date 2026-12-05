// OpenAI integration: builds the prompt and generates the email.
//
// Combines the CLI input (recipient, company, description, tone) into a
// tailored cold outreach email from Raphie, a customer-service automation
// product aimed at the iGaming / sports-betting space.

import OpenAI from 'openai';

import { config } from './config.js';

const TONE_GUIDANCE = {
  direct: 'Direct: concise and to the point. Lead with the value, skip pleasantries.',
  warm: 'Warm: friendly and personable, while staying professional and brief.',
};

// Confidence gate for GTM hints. The helper's `confidence` (0.0-1.0) says how
// much it actually knows about the company. At/above this line we trust the
// hints and let them tailor the email; below it we ignore them entirely and
// rely only on the user's own description, so a wild low-confidence guess never
// shapes the outreach. 0.5 is the midpoint: "more likely right than not".
export const CONFIDENCE_THRESHOLD = 0.5;

// Renders trusted GTM hints as prompt text, or null when they should be ignored.
function hintsSection(gtm) {
  if (!gtm || typeof gtm.confidence !== 'number' || gtm.confidence < CONFIDENCE_THRESHOLD) {
    return null;
  }

  const lines = [
    gtm.vertical && `- Vertical: ${gtm.vertical}`,
    gtm.companyType && `- Company type: ${gtm.companyType}`,
    gtm.operatingRegions?.length && `- Operating regions: ${gtm.operatingRegions.join(', ')}`,
    gtm.supportMotion && `- Support motion: ${gtm.supportMotion}`,
    typeof gtm.isCryptoRelated === 'boolean' && `- Crypto-related: ${gtm.isCryptoRelated}`,
    gtm.kycAmlIntensity && `- KYC/AML intensity: ${gtm.kycAmlIntensity}`,
  ].filter(Boolean);

  if (lines.length === 0) return null;

  return ['Verified go-to-market context (use it to tailor the email):', ...lines].join('\n');
}

// Pure prompt builder. Returns the chat messages for the OpenAI call.
export function buildMessages({ input, gtm }) {
  const { name, company, description, tone } = input;

  const system = [
    'You are Raphie, a customer-service automation product for companies in the',
    'iGaming and sports-betting space. You write short, human cold outreach emails.',
    'The email must read like a real person wrote it, never like AI.',
    '',
    'Every email must include:',
    "- The recipient's name and their company's name.",
    "- Commentary on why this company's space (from its description) is a strong",
    '  candidate for customer-service automation.',
    '- A clear value proposition for Raphie: automating support workflows,',
    '  improving resolution time, deflecting repetitive tickets, helping agents.',
    '- A suggestion to meet up or hop on a short call.',
    '',
    `Tone — ${TONE_GUIDANCE[tone] ?? tone}`,
  ].join('\n');

  const hints = hintsSection(gtm);

  const user = [
    `Recipient's name: ${name}`,
    `Company: ${company}`,
    `Company description: ${description}`,
    ...(hints ? ['', hints] : []),
    '',
    'Write the cold outreach email now. Return only the email body.',
  ].join('\n');

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

export async function generateEmail({ input, gtm, client, model } = {}) {
  const openai = client ?? new OpenAI({ apiKey: config.openaiApiKey });
  const resolvedModel = model ?? config.openaiModel;

  const response = await openai.chat.completions.create({
    model: resolvedModel,
    messages: buildMessages({ input, gtm }),
  });

  return response.choices[0].message.content.trim();
}
