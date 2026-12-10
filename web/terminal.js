// Terminal front end for the Raphie cold-outreach CLI, styled Solarized Dark.
//
// Fully wired: it POSTs to the same /api/gtm and /api/generate endpoints the web
// console uses, so the GTM lookup, the generated email, and the output checks
// are all produced by the real server-side pipeline (GtmClient, EmailGenerator,
// EmailConstraints, RequiredContent). No pipeline logic is duplicated here; this
// file only reads input and renders the terminal session.

(function () {
  const screen = document.getElementById('screen');
  const stdin = document.getElementById('stdin');

  const focusInput = () => stdin.focus({ preventScroll: true });

  // On touch devices the on-screen keyboard only opens from a real tap on a
  // focusable element, so we overlay a transparent full-size input (see CSS) and
  // let the tap focus it natively. On desktop we keep programmatic focus.
  const isTouch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  if (isTouch) document.body.classList.add('touch');

  document.getElementById('win').addEventListener('mousedown', () => {
    if (window.getSelection().toString() === '') focusInput();
  });
  // Keep focus on the overlay as the session advances (new prompts).
  if (isTouch) {
    document
      .getElementById('win')
      .addEventListener('touchend', () => focusInput(), { passive: true });
  }

  const scrollDown = () => {
    screen.scrollTop = screen.scrollHeight;
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // Append a line built from [className, text] segments.
  function line(...segments) {
    const el = document.createElement('span');
    el.className = 'line';
    for (const seg of segments) {
      if (seg == null) continue;
      const [cls, text] = Array.isArray(seg) ? seg : ['info', seg];
      const s = document.createElement('span');
      s.className = cls;
      s.textContent = text;
      el.appendChild(s);
    }
    screen.appendChild(el);
    scrollDown();
    return el;
  }

  function blank() {
    line(['info', '']);
  }

  // Type text out character by character into a fresh line.
  async function type(cls, text, cps = 420) {
    const el = line();
    const s = document.createElement('span');
    s.className = cls;
    el.appendChild(s);
    for (const ch of text) {
      s.textContent += ch;
      scrollDown();
      await sleep(1000 / cps + (ch === ' ' ? 4 : 0));
    }
    return el;
  }

  // Render a prompt and read one line of real user input.
  function ask(label, hint) {
    return new Promise((resolve) => {
      const el = line(['q', label], hint ? ['q-hint', ' ' + hint] : null, ['q', ' ']);
      const typed = document.createElement('span');
      typed.className = 'answer';
      const cursor = document.createElement('span');
      cursor.className = 'cursor';
      el.append(typed, cursor);
      focusInput();

      const onInput = () => {
        typed.textContent = stdin.value;
        scrollDown();
      };
      const onKey = (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const value = stdin.value;
          stdin.value = '';
          cursor.remove();
          stdin.removeEventListener('input', onInput);
          stdin.removeEventListener('keydown', onKey);
          resolve(value.trim());
        }
      };
      stdin.addEventListener('input', onInput);
      stdin.addEventListener('keydown', onKey);
    });
  }

  // POST JSON to a local endpoint; throw with the server's error message on !ok.
  async function postJSON(url, body) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({ error: 'Unreadable server response.' }));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  // Animate a braille spinner next to a label until `promise` settles.
  const FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
  async function withSpinner(label, promise) {
    const el = line(['accent', ''], ['info', ' ' + label]);
    const sp = el.firstChild;
    let settled = false;
    let value;
    let error;
    promise
      .then(
        (v) => {
          value = v;
        },
        (e) => {
          error = e;
        },
      )
      .finally(() => {
        settled = true;
      });
    let i = 0;
    while (!settled) {
      sp.textContent = FRAMES[i++ % FRAMES.length];
      await sleep(80);
    }
    el.remove();
    if (error) throw error;
    return value;
  }

  const SIGNOFFS = new Set(['Best,', 'Warm regards,', 'Raphie']);

  async function finishAndLoop() {
    line(['prompt-sym', '➜'], ['path', '  raphie-cold-outreach'], ['cmd', ' '], ['dim', '❯ ']);
    line(['dim', 'Press Enter to run it again.']);
    await ask('');
    run();
  }

  async function run() {
    screen.innerHTML = '';
    line(
      ['prompt-sym', '➜'],
      ['path', '  raphie-cold-outreach'],
      ['cmd', ' git:('],
      ['bad', 'demo'],
      ['cmd', ') '],
      ['dim', '❯ '],
    );
    await type('cmd', 'npm start', 520);
    blank();
    line(['dim', '> raphie-cold-outreach@1.0.0 start']);
    line(['dim', '> node src/index.js']);
    blank();
    await sleep(200);

    const name = await ask('Recipient’s name:');
    const company = await ask('Company name:');
    const description = await ask('Short company description:');
    let tone = (await ask('Tone', '(direct/warm)')).toLowerCase();
    if (tone !== 'warm') tone = 'direct';

    // Phase 1 — real GTM lookup.
    blank();
    line(['info', 'Looking up go-to-market hints...']);
    try {
      const gtm = await withSpinner(
        'contacting helper endpoint',
        postJSON('/api/gtm', { name: company }),
      );
      if (gtm.hints) {
        const c = gtm.hints.confidence;
        line(
          ['ok', 'Hints retrieved.'],
          typeof c === 'number'
            ? ['dim', `  (confidence ${c.toFixed(2)}, threshold ${gtm.confidenceThreshold})`]
            : null,
        );
      } else {
        const d = gtm.diagnostics || {};
        const status = d.status ? `HTTP ${d.status}` : 'no response';
        line(['warn', `No hints available (${status}) — continuing without them.`]);
      }
    } catch (e) {
      line(['warn', `GTM lookup failed (${e.message}) — continuing without hints.`]);
    }

    // Phase 2 — real generation + checks.
    blank();
    line(['info', 'Generating email...']);
    let gen;
    try {
      gen = await withSpinner(
        'calling the model',
        postJSON('/api/generate', { name, company, description, tone }),
      );
    } catch (e) {
      blank();
      line(['bad', '✗ ' + e.message]);
      if (/OPENAI_API_KEY/i.test(e.message)) {
        line(['dim', 'The server has no OpenAI key set. Add OPENAI_API_KEY and retry.']);
      }
      blank();
      return finishAndLoop();
    }

    blank();
    line(['divider', '----- EMAIL -----']);
    blank();
    for (const row of gen.email.split('\n')) {
      line([SIGNOFFS.has(row.trim()) ? 'email sig' : 'email', row]);
      await sleep(55);
    }
    blank();
    line(['divider', '-----------------']);
    blank();

    const violations = gen.violations || [];
    if (violations.length === 0) {
      line(['rule', ' PASS '], ['ok', '  Clean on every output rule and required element.']);
    } else {
      line(['rule fail', ' FAIL '], ['bad', `  ${violations.length} issue(s).`]);
      for (const v of violations) line(['bad', '  ✗ ' + v]);
    }
    blank();
    for (const a of gen.annotations || []) {
      line([a.present ? 'ok' : 'bad', (a.present ? '✓' : '✗') + ' '], ['dim', a.label]);
    }
    blank();
    return finishAndLoop();
  }

  run();
})();
