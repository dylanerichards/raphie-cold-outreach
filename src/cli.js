// Collects input parameters from the user.
//
// Prompts for:
//   - Recipient's name       (text)
//   - Company name           (text)
//   - Short company desc.    (text)
//   - Tone                   (arrow-key select: "direct" | "warm")

import readline from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { select } from '@inquirer/prompts';

const TONE_CHOICES = [
  { name: 'Direct', value: 'direct' },
  { name: 'Warm', value: 'warm' },
];

// Builds a default `ask` backed by readline.
function createReadlineAsker() {
  const rl = readline.createInterface({ input: stdin, output: stdout });
  const ask = (question) => rl.question(question);
  ask.close = () => rl.close();
  return ask;
}

export class InputCollector {
  #ask;
  #selectTone;

  // `ask` and `selectTone` are injectable for testing; both default to the
  // real readline / inquirer implementations.
  constructor({ ask, selectTone = select } = {}) {
    this.#ask = ask;
    this.#selectTone = selectTone;
  }

  async collect() {
    const asker = this.#ask ?? createReadlineAsker();
    try {
      const name = (await asker("Recipient's name: ")).trim();
      const company = (await asker('Company name: ')).trim();
      const description = (await asker('Short company description: ')).trim();
      const tone = await this.#selectTone({ message: 'Tone', choices: TONE_CHOICES });

      return { name, company, description, tone };
    } finally {
      asker.close?.();
    }
  }
}
