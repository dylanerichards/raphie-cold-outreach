// Front-end mock of the Raphie cold-outreach CLI, styled Solarized Dark.
//
// This is a *simulation* for the hosted demo: there is no backend call and no
// API key. It reproduces the real CLI session (the four prompts, the live GTM
// 503 fallback, a generated email, the output checks) entirely in the browser.
// The generator is a template; the checks below are a faithful browser port of
// src/constraints.js and src/required-content.js, so the pass/fail you see is
// the real rule logic running on the mock email.

(function () {
  const screen = document.getElementById('screen');
  const stdin = document.getElementById('stdin');

  const focusInput = () => stdin.focus({ preventScroll: true });
  document.getElementById('win').addEventListener('mousedown', () => {
    // Let people select text; only grab focus on a plain click.
    if (window.getSelection().toString() === '') setTimeout(focusInput, 0);
  });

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

  // ---- faithful browser port of the real validators ----

  function sentences(text) {
    return text
      .split(/\n+/)
      .flatMap((l) => l.split(/(?<=[.!?])\s+/))
      .map((s) => s.trim())
      .filter(Boolean);
  }
  function firstWord(s) {
    const m = s.match(/[A-Za-z']+/);
    return m ? m[0].toLowerCase() : null;
  }
  const BANS = ['furthermore', 'additionally'];
  function constraintViolations(text) {
    const out = [];
    const ss = sentences(text);
    if (text.includes('—')) out.push('Contains an em dash.');
    if (/\bfantastic\b/i.test(text)) out.push('Contains the banned word "fantastic".');
    const bangs = (text.match(/!/g) || []).length;
    if (bangs > 1) out.push(`Contains ${bangs} exclamation marks; use at most 1.`);
    for (const s of ss) {
      const fw = firstWord(s);
      if (fw && BANS.includes(fw)) out.push(`A sentence starts with "${fw}".`);
      const wc = s.split(/\s+/).filter(Boolean).length;
      if (wc > 30) out.push(`A sentence is ${wc} words long (max 30).`);
    }
    for (let i = 1; i < ss.length; i++) {
      if (firstWord(ss[i - 1]) && firstWord(ss[i - 1]) === firstWord(ss[i]))
        out.push(`Two consecutive sentences start with "${firstWord(ss[i])}".`);
    }
    return out;
  }
  function requiredChecks(text, name, company) {
    const first = (name || '').trim().split(/\s+/)[0];
    const token = (company || '').trim().split(/\s+/)[0];
    return [
      ['Recipient name', !!first && new RegExp('\\b' + first, 'i').test(text)],
      [
        'Company',
        !!company &&
          (text.toLowerCase().includes(company.toLowerCase()) ||
            (token.length >= 3 && new RegExp('\\b' + token, 'i').test(text))),
      ],
      [
        'Call to action',
        /\b(call|chat|meet|meeting|conversation|connect|talk|sync|minutes)\b/i.test(text),
      ],
      ['Automation value', /\bautomat/i.test(text)],
      ['Raphie', /raphie/i.test(text)],
    ];
  }

  // ---- the mock generator (a template, kept within the output rules) ----

  function generateEmail({ name, company, description, tone }) {
    const first = (name || '').trim().split(/\s+/)[0] || 'there';
    const co = company || 'your team';
    // Use the whole description when it's short enough to keep the sentence
    // under the 30-word rule; otherwise a generic phrase, never a mid-phrase cut.
    const descWords = (description || '').trim().split(/\s+/).filter(Boolean);
    const descPhrase =
      descWords.length === 0
        ? 'player support'
        : descWords.length <= 16
          ? description.trim()
          : 'the day-to-day support load';
    const opener =
      tone === 'warm'
        ? `I have been following ${co} for a while and really like what you are building.`
        : `I have been reading about ${co} lately.`;
    const signoff = tone === 'warm' ? 'Warm regards,' : 'Best,';
    return [
      `Hi ${first},`,
      '',
      opener,
      `Teams buried in ${descPhrase} tend to field the same questions on repeat.`,
      'That steady queue is exactly what Raphie was built to automate.',
      '',
      'Most of the teams we work with cut response time before they ever add headcount.',
      'If that sounds useful, I would love to show you a quick win.',
      '',
      'Could we grab fifteen minutes this week for a short call?',
      '',
      signoff,
      'Raphie',
    ].join('\n');
  }

  async function spinner(label, ms) {
    const frames = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
    const el = line(['accent', ''], ['info', ' ' + label]);
    const sp = el.firstChild;
    const end = Date.now() + ms;
    let i = 0;
    while (Date.now() < end) {
      sp.textContent = frames[i++ % frames.length];
      await sleep(70);
    }
    el.remove();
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
    await sleep(250);

    const name = await ask('Recipient’s name:');
    const company = await ask('Company name:');
    const description = await ask('Short company description:');
    let tone = (await ask('Tone', '(direct/warm)')).toLowerCase();
    if (tone !== 'warm') tone = 'direct';

    blank();
    line(['info', 'Looking up go-to-market hints...']);
    await spinner('contacting helper endpoint', 1600);
    line([
      'warn',
      'No hints available (HTTP 503: upstream model retired) — continuing without them.',
    ]);
    blank();
    line(['info', 'Generating email...']);
    await spinner('calling the model', 1700);
    blank();

    const input = { name, company, description, tone };
    const email = generateEmail(input);

    line(['divider', '----- EMAIL -----']);
    blank();
    for (const row of email.split('\n')) {
      const cls =
        row === 'Best,' || row === 'Warm regards,' || row === 'Raphie' ? 'email sig' : 'email';
      line([cls, row]);
      await sleep(55);
    }
    blank();
    line(['divider', '-----------------']);
    blank();

    const violations = constraintViolations(email);
    const required = requiredChecks(email, name, company);
    const passed = violations.length === 0 && required.every(([, ok]) => ok);

    await sleep(200);
    if (passed) {
      line(['rule', ' PASS '], ['ok', '  Clean on every output rule and required element.']);
    } else {
      line(['rule fail', ' FAIL '], ['bad', `  ${violations.length} rule issue(s).`]);
      for (const v of violations) line(['bad', '  ✗ ' + v]);
    }
    blank();
    for (const [label, ok] of required) {
      line([ok ? 'ok' : 'bad', (ok ? '✓' : '✗') + ' '], ['dim', label]);
    }
    blank();
    line(['prompt-sym', '➜'], ['path', '  raphie-cold-outreach'], ['cmd', ' '], ['dim', '❯ ']);
    line(['dim', 'Press Enter to run it again.']);
    await ask('');
    run();
  }

  run();
})();
