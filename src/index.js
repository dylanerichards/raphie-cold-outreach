#!/usr/bin/env node

// Entry point: collect input, enrich with GTM hints, generate the email, print.
//
// Generation enforces the output rules itself (regenerating on violations);
// this then re-validates the final draft and warns if anything slipped through.

import { config } from './config.js';
import { InputCollector } from './cli.js';
import { GtmClient } from './gtm.js';
import { EmailGenerator } from './generator.js';
import { EmailConstraints } from './constraints.js';
import { RequiredContent } from './required-content.js';

async function main() {
  if (!config.openaiApiKey) {
    console.error('Missing OPENAI_API_KEY. Copy .env.example to .env and add your key.');
    process.exit(1);
  }

  const collector = new InputCollector();
  const gtmClient = new GtmClient();
  const constraints = new EmailConstraints();
  const requiredContent = new RequiredContent();
  const generator = new EmailGenerator({ constraints, requiredContent });

  const input = await collector.collect();

  console.log('\nLooking up go-to-market hints...');
  const { hints: gtm, status, error } = await gtmClient.analyze(input.company);
  if (gtm) {
    console.log('Hints retrieved.');
  } else {
    const reason = error ? ` (${status ? `HTTP ${status}` : 'no response'}: ${error})` : '';
    console.log(`No hints available${reason} — continuing without them.`);
  }

  console.log('\nGenerating email...\n');
  const email = await generator.generate({ input, gtm });

  console.log('----- EMAIL -----\n');
  console.log(email);
  console.log('\n-----------------');

  const remaining = [...constraints.validate(email), ...requiredContent.validate(email, input)];
  if (remaining.length > 0) {
    console.warn('\nWarning: the email still breaks some output rules after regeneration:');
    for (const violation of remaining) console.warn(`  - ${violation}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
