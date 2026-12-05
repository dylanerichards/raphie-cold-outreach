#!/usr/bin/env node

// Entry point: collect input, generate the email, print it.
//
// gtm enrichment and the output constraint validator are separate pieces
// and not wired in yet.

import { collectInput } from './cli.js';
import { generateEmail } from './generator.js';

async function main() {
  const input = await collectInput();

  console.log('\nGenerating email...\n');
  const email = await generateEmail({ input });

  console.log('----- EMAIL -----\n');
  console.log(email);
  console.log('\n-----------------');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
