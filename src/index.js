#!/usr/bin/env node

// Entry point: collect input, enrich with GTM hints, generate the email, print.
//
// The output constraint validator is a separate piece and not wired in yet.

import { InputCollector } from './cli.js';
import { GtmClient } from './gtm.js';
import { EmailGenerator } from './generator.js';

async function main() {
  const collector = new InputCollector();
  const gtmClient = new GtmClient();
  const generator = new EmailGenerator();

  const input = await collector.collect();

  console.log('\nLooking up go-to-market hints...');
  const gtm = await gtmClient.fetchCompanyAnalysis(input.company);
  console.log(gtm ? 'Hints retrieved.' : 'No hints available — continuing without them.');

  console.log('\nGenerating email...\n');
  const email = await generator.generate({ input, gtm });

  console.log('----- EMAIL -----\n');
  console.log(email);
  console.log('\n-----------------');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
