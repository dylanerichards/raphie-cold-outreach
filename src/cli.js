// Collects input parameters from the user via the readline module.
//
// Prompts for:
//   - Recipient's name
//   - Company name
//   - Short company description
//   - Tone flag: "direct" | "warm"

import readline from 'node:readline/promises';
import { stdin, stdout } from 'node:process';

const TONES = ['direct', 'warm'];

// Builds a default `ask` backed by readline. Injectable for testing.
function createReadlineAsker() {
  const rl = readline.createInterface({ input: stdin, output: stdout });
  const ask = (question) => rl.question(question);
  ask.close = () => rl.close();
  return ask;
}

export async function collectInput({ ask } = {}) {
  const asker = ask ?? createReadlineAsker();
  try {
    const name = (await asker("Recipient's name: ")).trim();
    const company = (await asker('Company name: ')).trim();
    const description = (await asker('Short company description: ')).trim();

    let tone;
    while (!TONES.includes(tone)) {
      tone = (await asker('Tone (direct/warm): ')).trim().toLowerCase();
    }

    return { name, company, description, tone };
  } finally {
    asker.close?.();
  }
}
