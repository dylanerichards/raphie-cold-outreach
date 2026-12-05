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

// Pure prompt builder. Returns the chat messages for the OpenAI call.
export function buildMessages({ input }) {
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

  const user = [
    `Recipient's name: ${name}`,
    `Company: ${company}`,
    `Company description: ${description}`,
    '',
    'Write the cold outreach email now. Return only the email body.',
  ].join('\n');

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

export async function generateEmail({ input, client, model } = {}) {
  const openai = client ?? new OpenAI({ apiKey: config.openaiApiKey });
  const resolvedModel = model ?? config.openaiModel;

  const response = await openai.chat.completions.create({
    model: resolvedModel,
    messages: buildMessages({ input }),
  });

  return response.choices[0].message.content.trim();
}
