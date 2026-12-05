// OpenAI integration: builds the prompt and generates the email.
//
// Combines the CLI input (recipient, company, description, tone) and — when
// confident enough — the GTM hints into a tailored cold outreach email from
// Raphie, a customer-service automation product for the iGaming space.

import OpenAI from 'openai';

import { config } from './config.js';

const TONE_GUIDANCE = {
  direct: 'Direct: concise and to the point. Lead with the value, skip pleasantries.',
  warm: 'Warm: friendly and personable, while staying professional and brief.',
};

export class EmailGenerator {
  // Confidence gate for GTM hints. The helper's `confidence` (0.0-1.0) says how
  // much it actually knows about the company. At/above this line we trust the
  // hints and let them tailor the email; below it we ignore them entirely and
  // rely only on the user's own description, so a wild low-confidence guess
  // never shapes the outreach. 0.5 is the midpoint: "more likely right than not".
  static CONFIDENCE_THRESHOLD = 0.5;

  #client;
  #model;
  #confidenceThreshold;

  constructor({
    client,
    model = config.openaiModel,
    confidenceThreshold = EmailGenerator.CONFIDENCE_THRESHOLD,
  } = {}) {
    this.#client = client;
    this.#model = model;
    this.#confidenceThreshold = confidenceThreshold;
  }

  // Maps the helper's companyType to an audience + likely-support-challenge
  // framing, so the email reads like the writer understands what kind of company
  // the recipient works at. Returns null for unrecognized types (we then fall
  // back to passing the raw companyType through).
  #companyProfile(companyType) {
    const t = (companyType ?? '').toLowerCase();

    if (t.includes('operator')) {
      return 'a B2C operator that supports players directly, so expect high player-facing volume: account verification and KYC, withdrawals and payout status, and promo or bonus eligibility disputes, with spikes around big events';
    }
    if (t.includes('affiliate')) {
      return 'an affiliate focused on marketing and acquisition, so expect lighter direct support, with more partner, payout, and tracking questions than consumer tickets';
    }
    if (t.includes('platform') || t.includes('b2b')) {
      return 'a B2B platform serving business clients, so expect client-facing integration, API, and configuration questions and technical escalations rather than high-volume consumer tickets';
    }
    if (t.includes('supplier') || t.includes('provider') || t.includes('payment')) {
      return 'a supplier serving operators and often their end users, so expect two-sided demand: operators needing fast answers and end users asking about payout status and settlement timing';
    }
    return null;
  }

  // Renders trusted GTM hints as prompt text, or null when they should be
  // ignored. Applies judgment about which fields add value: the companyType is
  // turned into a support-challenge framing, obvious noise (confidence, and
  // isCryptoRelated when false) is dropped, and crypto context is only included
  // when the company is actually crypto-related.
  #hintsSection(gtm) {
    if (!gtm || typeof gtm.confidence !== 'number' || gtm.confidence < this.#confidenceThreshold) {
      return null;
    }

    const profile = this.#companyProfile(gtm.companyType);

    const lines = [
      profile
        ? `- This looks like ${profile}.`
        : gtm.companyType && `- Company type: ${gtm.companyType}`,
      gtm.vertical && `- Vertical: ${gtm.vertical}`,
      gtm.supportMotion && `- Support motion: ${gtm.supportMotion}`,
      gtm.kycAmlIntensity && `- KYC/AML intensity: ${gtm.kycAmlIntensity}`,
      gtm.operatingRegions?.length &&
        `- Operating regions: ${gtm.operatingRegions.join(', ')} (reference regional/regulatory complexity only if it strengthens the message)`,
      gtm.isCryptoRelated === true &&
        '- Crypto and wallet flows add payout-status, settlement-timing, and wallet-related tickets.',
    ].filter(Boolean);

    if (lines.length === 0) return null;

    return [
      'Go-to-market context. Use the details that matter for this company and ignore the rest; do not list these fields mechanically:',
      ...lines,
    ].join('\n');
  }

  // Pure prompt builder. Returns the chat messages for the OpenAI call.
  buildMessages({ input, gtm }) {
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
      'When go-to-market context is provided, write like someone who understands',
      'what kind of company this is (operator vs. platform vs. supplier vs.',
      "affiliate) and the support challenges they likely face. Weave in only the",
      'details that add value; leave out the rest.',
      '',
      `Tone — ${TONE_GUIDANCE[tone] ?? tone}`,
    ].join('\n');

    const hints = this.#hintsSection(gtm);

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

  async generate({ input, gtm }) {
    const openai = this.#client ?? new OpenAI({ apiKey: config.openaiApiKey });

    const response = await openai.chat.completions.create({
      model: this.#model,
      messages: this.buildMessages({ input, gtm }),
    });

    return response.choices[0].message.content.trim();
  }
}
