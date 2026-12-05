#!/usr/bin/env node

// Entry point: collect input, enrich with GTM hints, generate the email, print.
//
// The output constraint validator is a separate piece and not wired in yet.

import { collectInput } from './cli.js';
import { fetchCompanyAnalysis } from './gtm.js';
import { generateEmail } from './generator.js';

async function main() {
  const input = await collectInput();

  console.log('\nLooking up go-to-market hints...');
  const gtm = await fetchCompanyAnalysis(input.company);
  console.log(gtm ? 'Hints retrieved.' : 'No hints available — continuing without them.');

  console.log('\nGenerating email...\n');
  const email = await generateEmail({ input, gtm });

  console.log('----- EMAIL -----\n');
  console.log(email);
  console.log('\n-----------------');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
