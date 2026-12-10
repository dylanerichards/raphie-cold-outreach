#!/usr/bin/env node

// Tiny local server for the testing dashboard. It reuses the exact same pipeline
// classes as the CLI, so the UI exercises the real logic rather than a copy.
//
// Bound to localhost only: the OpenAI key stays on this machine and is never
// exposed to the browser. The browser talks to these JSON endpoints instead.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { config } from '../src/config.js';
import { GtmClient } from '../src/gtm.js';
import { EmailGenerator } from '../src/generator.js';
import { EmailConstraints } from '../src/constraints.js';
import { RequiredContent } from '../src/required-content.js';

const here = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 4317;
// Localhost by default (keeps the API key on the machine). A hosted deploy
// (e.g. Heroku) sets HOST=0.0.0.0 so the dyno can accept external traffic; the
// terminal mock it serves there is fully client-side and needs no key.
const HOST = process.env.HOST || '127.0.0.1';

const gtmClient = new GtmClient();
const constraints = new EmailConstraints();
const requiredContent = new RequiredContent();
const generator = new EmailGenerator({ constraints, requiredContent });

const STATIC = {
  '/': { file: 'index.html', type: 'text/html; charset=utf-8' },
  '/app.js': { file: 'app.js', type: 'text/javascript; charset=utf-8' },
  // Solarized terminal mock of the CLI — pure front end, no backend calls.
  '/terminal': { file: 'terminal.html', type: 'text/html; charset=utf-8' },
  '/terminal.js': { file: 'terminal.js', type: 'text/javascript; charset=utf-8' },
};

function sendJson(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

const routes = {
  'POST /api/gtm': async (req, res) => {
    const { name } = await readJson(req);
    if (!name) return sendJson(res, 400, { error: 'Enter a company name to look up.' });
    const { hints, status, error, attempts } = await gtmClient.analyze(name);
    sendJson(res, 200, {
      hints,
      diagnostics: { status, error, attempts },
      confidenceThreshold: EmailGenerator.CONFIDENCE_THRESHOLD,
    });
  },

  'POST /api/validate': async (req, res) => {
    const { text = '', name, company } = await readJson(req);
    const constraintViolations = constraints.validate(text);
    const requiredViolations =
      name || company ? requiredContent.validate(text, { name, company }) : [];
    sendJson(res, 200, { constraintViolations, requiredViolations, rules: constraints.describe() });
  },

  'POST /api/generate': async (req, res) => {
    if (!config.openaiApiKey) {
      return sendJson(res, 500, {
        error: 'The server has no OPENAI_API_KEY. Add it to .env and restart.',
      });
    }
    const { name, company, description, tone } = await readJson(req);
    if (!name || !company || !description || !tone) {
      return sendJson(res, 400, { error: 'Fill in name, company, description, and tone.' });
    }
    const input = { name, company, description, tone };
    const { hints: gtm, status, error, attempts } = await gtmClient.analyze(company);
    const email = await generator.generate({ input, gtm });
    const violations = [...constraints.validate(email), ...requiredContent.validate(email, input)];
    const usedHints = Boolean(
      gtm &&
      typeof gtm.confidence === 'number' &&
      gtm.confidence >= EmailGenerator.CONFIDENCE_THRESHOLD,
    );
    sendJson(res, 200, {
      email,
      gtm,
      usedHints,
      violations,
      annotations: requiredContent.locate(email, input),
      diagnostics: { status, error, attempts },
      confidenceThreshold: EmailGenerator.CONFIDENCE_THRESHOLD,
    });
  },
};

const server = createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && STATIC[req.url]) {
      const { file, type } = STATIC[req.url];
      const content = await readFile(join(here, file));
      res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
      return res.end(content);
    }

    const handler = routes[`${req.method} ${req.url}`];
    if (handler) return await handler(req, res);

    sendJson(res, 404, { error: 'Not found.' });
  } catch (err) {
    sendJson(res, 500, { error: err?.message ?? 'Something went wrong on the server.' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Raphie console running at http://${HOST}:${PORT}`);
});
