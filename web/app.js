// Dashboard logic: switch request types, call the local pipeline endpoints,
// and render results. All dynamic/user text is set via textContent, never
// interpolated into HTML.

const PANELS = {
  generate: {
    title: 'Generate email',
    subtitle: 'Run the full pipeline: GTM lookup, generation, and output checks.',
  },
  gtm: {
    title: 'GTM lookup',
    subtitle: 'Fetch structured go-to-market hints for a company.',
  },
  constraints: {
    title: 'Constraint check',
    subtitle: "Validate any text against Raphie's output rules.",
  },
};

let tone = 'direct';

// ---------- helpers ----------

function $(selector, root = document) {
  return root.querySelector(selector);
}

async function postJSON(url, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res
    .json()
    .catch(() => ({ error: 'The server sent a response I could not read.' }));
  if (!res.ok) throw new Error(data.error || 'The request failed.');
  return data;
}

function card(inner) {
  const el = document.createElement('div');
  el.className = 'card';
  el.innerHTML = inner;
  return el;
}

function escapeHtml(s) {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
}

// Recursively turn embedded JSON strings into real objects, so a nested payload
// (e.g. an error message that itself contains JSON) prints readably.
function deepParse(value) {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        return deepParse(JSON.parse(trimmed));
      } catch {
        /* not JSON */
      }
    }
    const brace = value.indexOf('{');
    if (brace > 0) {
      try {
        const detail = JSON.parse(value.slice(brace));
        return { text: value.slice(0, brace).trim(), detail: deepParse(detail) };
      } catch {
        /* no embedded JSON */
      }
    }
    return value;
  }
  if (Array.isArray(value)) return value.map(deepParse);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, deepParse(v)]));
  }
  return value;
}

// Wraps JSON tokens in spans for syntax highlighting. Structural characters
// ({ } [ ] , : whitespace) are safe to leave as-is; token text is escaped.
function highlightJson(json) {
  return json.replace(
    /"(?:\\.|[^"\\])*"(?:\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g,
    (match) => {
      let cls = 'tok-num';
      if (match[0] === '"') cls = match.trimEnd().endsWith(':') ? 'tok-key' : 'tok-str';
      else if (match === 'true' || match === 'false') cls = 'tok-bool';
      else if (match === 'null') cls = 'tok-null';
      return `<span class="${cls}">${escapeHtml(match)}</span>`;
    },
  );
}

// Splits an error like `503 Service Unavailable: {json}` into a heading and a
// pretty-printed JSON body. Falls back to the raw string when there's no JSON.
function formatError(raw) {
  if (!raw) return { text: '' };
  const brace = raw.indexOf('{');
  if (brace === -1) return { text: raw };
  try {
    const json = JSON.stringify(deepParse(JSON.parse(raw.slice(brace))), null, 2);
    return { heading: raw.slice(0, brace).replace(/[:\s]+$/, ''), json };
  } catch {
    return { text: raw };
  }
}

const MAX_WORDS = 30;

// Splits text into sentence units with their character offsets, mirroring the
// server's rule (split by lines, then by sentence-ending punctuation). Only used
// for visual feedback, so it doesn't need to be byte-identical to the validator.
function splitSentences(text) {
  const out = [];
  let start = 0;
  const push = (s, e) => {
    if (text.slice(s, e).trim()) out.push({ start: s, end: e });
  };
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\n') {
      push(start, i);
      while (i < text.length && text[i] === '\n') i += 1;
      start = i;
      continue;
    }
    if (ch === '.' || ch === '!' || ch === '?') {
      let j = i + 1;
      while (j < text.length && '.!?'.includes(text[j])) j += 1;
      if (j >= text.length || /\s/.test(text[j])) {
        push(start, j);
        while (j < text.length && /[^\S\n]/.test(text[j])) j += 1;
        start = j;
        i = j;
        continue;
      }
      i = j;
      continue;
    }
    i += 1;
  }
  push(start, text.length);
  return out;
}

// Character ranges of the words beyond the 30th in each over-length sentence.
function overLengthRanges(text) {
  const ranges = [];
  for (const { start, end } of splitSentences(text)) {
    const words = [...text.slice(start, end).matchAll(/\S+/g)];
    if (words.length > MAX_WORDS) {
      const first = words[MAX_WORDS];
      const last = words[words.length - 1];
      ranges.push([start + first.index, start + last.index + last[0].length]);
    }
  }
  return ranges;
}

// Character ranges of the other rule violations (everything except sentence
// length, which is shown live). Mirrors `EmailConstraints` so the field marks
// match the reported issues.
function computeViolationRanges(text) {
  const ranges = [];

  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '—') ranges.push([i, i + 1]);
  }
  for (const m of text.matchAll(/\bfantastic\b/gi)) {
    ranges.push([m.index, m.index + m[0].length]);
  }
  const bangs = [...text.matchAll(/!/g)];
  if (bangs.length > 1) {
    for (const m of bangs) ranges.push([m.index, m.index + 1]);
  }

  const BANS = ['furthermore', 'additionally'];
  const openers = splitSentences(text).map(({ start, end }) => {
    const m = text.slice(start, end).match(/[A-Za-z']+/);
    if (!m) return null;
    return { word: m[0].toLowerCase(), range: [start + m.index, start + m.index + m[0].length] };
  });
  openers.forEach((o) => {
    if (o && BANS.includes(o.word)) ranges.push(o.range);
  });
  for (let i = 1; i < openers.length; i += 1) {
    const prev = openers[i - 1];
    const curr = openers[i];
    if (prev && curr && prev.word === curr.word) ranges.push(prev.range, curr.range);
  }

  return ranges;
}

// Renders text into the highlight backdrop. Over-length words get one shade,
// the other rule violations another, so the two kinds of marks stay distinct.
// A per-character class map keeps overlapping ranges from producing broken HTML.
function renderHighlightBackdrop(backdrop, text, violations = []) {
  const cls = new Array(text.length).fill(null);
  for (const [s, e] of overLengthRanges(text)) {
    for (let k = s; k < e; k += 1) cls[k] = 'hl-over';
  }
  for (const [s, e] of violations) {
    for (let k = s; k < e; k += 1) cls[k] = 'hl-violation';
  }

  let html = '';
  let i = 0;
  while (i < text.length) {
    const c = cls[i];
    let j = i + 1;
    while (j < text.length && cls[j] === c) j += 1;
    const chunk = escapeHtml(text.slice(i, j));
    html += c ? `<mark class="${c}">${chunk}</mark>` : chunk;
    i = j;
  }
  // Trailing newline needs a trailing char so the backdrop keeps the line.
  if (text.endsWith('\n')) html += ' ';
  backdrop.innerHTML = html;
}

// The five required criteria, by key, that the server locates in the email.
// Keys gate which classes we emit so a class attribute can never carry anything
// but a known value.
const RC_KEYS = new Set(['name', 'company', 'cta', 'automation', 'raphie']);

// Maps each present criterion to the sentence that contains its first match, so
// the annotation highlights a whole sentence rather than a single token. Returns
// a Map of sentence index -> Set of criterion keys that sentence satisfies.
// Sentence boundaries reuse splitSentences (the same split the length rule uses).
function criteriaBySentence(text, annotations) {
  const sentences = splitSentences(text);
  const bySentence = new Map();
  for (const a of annotations) {
    if (!a.present || !a.range || !RC_KEYS.has(a.key)) continue;
    const [start] = a.range;
    const idx = sentences.findIndex((s) => start >= s.start && start < s.end);
    if (idx === -1) continue;
    if (!bySentence.has(idx)) bySentence.set(idx, new Set());
    bySentence.get(idx).add(a.key);
  }
  return { sentences, bySentence };
}

// Wraps each criterion-bearing sentence in <mark class="rc-sentence"> tagged with
// the space-separated criterion keys it satisfies (data-keys, read by the
// spotlight CSS). Text between/around those sentences stays plain. Everything is
// escaped; with no annotations this returns the plain escaped email.
function paintSentences(text, annotations) {
  const { sentences, bySentence } = criteriaBySentence(text, annotations);

  // Per-character sentence id, set only for criterion-bearing sentences.
  const sid = new Array(text.length).fill(-1);
  sentences.forEach((s, idx) => {
    if (!bySentence.has(idx)) return;
    for (let k = s.start; k < s.end; k += 1) sid[k] = idx;
  });

  let html = '';
  let i = 0;
  while (i < text.length) {
    const id = sid[i];
    let j = i + 1;
    while (j < text.length && sid[j] === id) j += 1;
    const chunk = escapeHtml(text.slice(i, j));
    if (id === -1) {
      html += chunk;
    } else {
      const keys = [...RC_KEYS].filter((k) => bySentence.get(id).has(k));
      // data-primary (the first criterion) drives the resting tint; data-keys
      // (all of them) drives the spotlight and the chip links.
      html += `<mark class="rc-sentence" data-primary="${keys[0]}" data-keys="${keys.join(' ')}">${chunk}</mark>`;
    }
    i = j;
  }
  return html;
}

// A row of color chips mapping each criterion to its highlight color. Present
// chips carry data-key and are interactive (see wireAnnotationFocus); a
// criterion the generator left out is shown muted with a "(not found)" note.
function annotationLegend(annotations) {
  const wrap = document.createElement('div');
  wrap.className = 'mb-4 flex flex-wrap gap-x-3 gap-y-1.5';
  for (const a of annotations) {
    const chip = document.createElement('span');
    chip.className = `rc-chip inline-flex items-center gap-1.5 text-xs ${
      a.present ? 'text-ink' : 'rc-chip--missing text-muted'
    }`;
    if (a.present) chip.dataset.key = a.key;
    const dot = document.createElement('span');
    dot.className = `rc-dot rc-${a.key}`;
    if (!a.present) dot.style.opacity = '0.35';
    const label = document.createElement('span');
    label.textContent = a.present ? a.label : `${a.label} (not found)`;
    chip.append(dot, label);
    wrap.appendChild(chip);
  }
  return wrap;
}

// Links the legend and the email in both directions:
//  - hovering a criterion chip spotlights that criterion's sentence(s) (via
//    data-focus on the email, read by CSS) and dims the rest; clicking a chip
//    locks that spotlight until it (or another) is clicked again. mouseleave
//    falls back to whatever is locked, or clears it.
//  - hovering a sentence (its CSS :hover deepens its own tint) emphasizes every
//    legend chip for the criteria that sentence satisfies, via is-linked.
function wireAnnotationFocus(emailEl, legendEl) {
  const chips = [...legendEl.querySelectorAll('.rc-chip[data-key]')];
  const chipByKey = new Map(chips.map((c) => [c.dataset.key, c]));
  let locked = null;

  const apply = (key) => {
    if (key) emailEl.dataset.focus = key;
    else delete emailEl.dataset.focus;
    for (const c of chips) c.classList.toggle('is-active', c.dataset.key === key);
  };

  for (const chip of chips) {
    const key = chip.dataset.key;
    chip.addEventListener('mouseenter', () => apply(key));
    chip.addEventListener('mouseleave', () => apply(locked));
    chip.addEventListener('click', () => {
      locked = locked === key ? null : key;
      apply(locked);
    });
  }

  for (const mark of emailEl.querySelectorAll('mark.rc-sentence')) {
    const keys = (mark.dataset.keys ?? '').split(' ').filter(Boolean);
    const linked = keys.map((k) => chipByKey.get(k)).filter(Boolean);
    mark.addEventListener('mouseenter', () => linked.forEach((c) => c.classList.add('is-linked')));
    mark.addEventListener('mouseleave', () =>
      linked.forEach((c) => c.classList.remove('is-linked')),
    );
    // Clicking a sentence locks the spotlight on it, mirroring a chip click.
    // Each criterion maps to a single sentence, so locking the sentence's
    // primary criterion spotlights exactly this sentence.
    mark.addEventListener('click', () => {
      const primary = mark.dataset.primary;
      locked = locked === primary ? null : primary;
      apply(locked);
    });
  }
}

function errorCard(message) {
  const el = card('<h2 class="mb-1 text-sm font-semibold text-fail">Something went wrong</h2>');
  const p = document.createElement('p');
  p.className = 'text-sm text-muted';
  p.textContent = message;
  el.appendChild(p);
  return el;
}

function checkRow(ok, text) {
  const row = document.createElement('div');
  row.className = 'flex items-start gap-2.5 text-sm';
  const mark = document.createElement('span');
  mark.className = `mt-px font-semibold ${ok ? 'text-pass' : 'text-fail'}`;
  mark.textContent = ok ? '✓' : '✕';
  const label = document.createElement('span');
  label.className = ok ? 'text-ink' : 'text-fail';
  label.textContent = text;
  row.append(mark, label);
  return row;
}

function confidenceMeter(confidence, threshold) {
  const pct = Math.round((confidence ?? 0) * 100);
  const applied = (confidence ?? 0) >= threshold;
  const wrap = document.createElement('div');
  wrap.innerHTML = `
    <div class="mb-1.5 flex items-center justify-between text-sm">
      <span class="font-medium">Confidence</span>
      <span class="font-mono text-xs text-muted">${(confidence ?? 0).toFixed(2)}</span>
    </div>
    <div class="h-2 w-full overflow-hidden rounded-full bg-line">
      <div class="h-full rounded-full ${applied ? 'bg-accent' : 'bg-warn'}" style="width:${pct}%"></div>
    </div>
    <p class="mt-2 text-xs ${applied ? 'text-accent-ink' : 'text-warn'}">
      ${applied ? `At or above the ${threshold} threshold — hints applied.` : `Below the ${threshold} threshold — hints ignored.`}
    </p>`;
  return wrap;
}

function hintsCard(gtm, threshold, diagnostics) {
  if (!gtm) {
    const el = card('<h2 class="mb-1 text-sm font-semibold">Go-to-market hints</h2>');
    const p = document.createElement('p');
    p.className = 'text-sm text-muted';
    p.textContent = 'No hints returned, so the email used your description alone.';
    el.appendChild(p);

    if (diagnostics) {
      const diag = document.createElement('div');
      diag.className = 'mt-4 space-y-1.5 rounded-lg bg-canvas p-4 text-[13px]';
      const statusLabel = diagnostics.status ? `HTTP ${diagnostics.status}` : 'No response';
      diag.innerHTML = `
        <div class="flex items-center gap-2">
          <span class="font-medium">Request status</span>
          <span class="rounded-full bg-warn/10 px-2 py-0.5 font-mono text-xs text-warn" data-diag-status></span>
          <span class="text-xs text-muted" data-diag-attempts></span>
        </div>`;
      $('[data-diag-status]', diag).textContent = statusLabel;
      $('[data-diag-attempts]', diag).textContent =
        `${diagnostics.attempts} attempt${diagnostics.attempts === 1 ? '' : 's'}`;
      if (diagnostics.error) {
        const fmt = formatError(diagnostics.error);
        if (fmt.heading) {
          const h = document.createElement('div');
          h.className = 'mt-1 text-xs font-medium text-ink';
          h.textContent = fmt.heading;
          diag.appendChild(h);
        }
        const err = document.createElement('pre');
        err.className =
          'mt-1 overflow-x-auto whitespace-pre-wrap break-words rounded-md border border-line bg-white p-3 font-mono text-[12px] leading-relaxed text-muted';
        if (fmt.json) {
          err.innerHTML = highlightJson(fmt.json);
        } else {
          err.textContent = fmt.text;
        }
        diag.appendChild(err);
      }
      el.appendChild(diag);
    }
    return el;
  }

  const el = card('<h2 class="mb-4 text-sm font-semibold">Go-to-market hints</h2>');
  el.appendChild(confidenceMeter(gtm.confidence, threshold));

  const pre = document.createElement('pre');
  pre.className =
    'mt-4 overflow-x-auto rounded-lg bg-canvas p-4 font-mono text-[12px] leading-relaxed text-ink';
  pre.textContent = JSON.stringify(gtm, null, 2);
  el.appendChild(pre);
  return el;
}

// ---------- renderers ----------

function renderGenerate(data) {
  const box = $('[data-result="generate"]');
  box.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.className = 'space-y-6';

  const passed = data.violations.length === 0;

  // Email card
  const emailCard = card(`
    <div class="mb-4 flex items-center justify-between gap-3">
      <h2 class="text-sm font-semibold">Generated email</h2>
      <span class="shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${
        passed ? 'bg-pass/10 text-pass' : 'bg-fail/10 text-fail'
      }">${passed ? 'Passed all checks' : `${data.violations.length} issue${data.violations.length > 1 ? 's' : ''}`}</span>
    </div>
    <div data-legend></div>
    <div class="relative">
      <button data-copy class="absolute right-0 top-0 rounded-md border border-line px-2 py-1 text-xs text-muted transition hover:bg-canvas">Copy</button>
      <div data-email class="max-w-[62ch] whitespace-pre-wrap pr-16 text-[15px] leading-relaxed"></div>
    </div>`);
  const annotations = data.annotations ?? [];
  const emailEl = $('[data-email]', emailCard);
  // innerHTML is safe here: every text chunk is escaped by paintSentences and
  // the only tags it emits are <mark class="rc-sentence"> with data-keys drawn
  // from the known RC_KEYS set.
  emailEl.innerHTML = paintSentences(data.email, annotations);
  if (annotations.length) {
    const legend = annotationLegend(annotations);
    $('[data-legend]', emailCard).replaceWith(legend);
    wireAnnotationFocus(emailEl, legend);
  }
  $('[data-copy]', emailCard).addEventListener('click', async (e) => {
    await navigator.clipboard.writeText(data.email);
    e.target.textContent = 'Copied';
    setTimeout(() => (e.target.textContent = 'Copy'), 1200);
  });
  wrap.appendChild(emailCard);

  // Checks card
  const checks = card('<h2 class="mb-3 text-sm font-semibold">Output checks</h2>');
  const list = document.createElement('div');
  list.className = 'space-y-2';
  if (passed) {
    list.appendChild(checkRow(true, 'All output rules and required elements are satisfied.'));
  } else {
    for (const v of data.violations) list.appendChild(checkRow(false, v));
  }
  checks.appendChild(list);
  wrap.appendChild(checks);

  // Hints card
  wrap.appendChild(hintsCard(data.gtm, data.confidenceThreshold, data.diagnostics));

  box.appendChild(wrap);
}

function renderGtm(data) {
  const box = $('[data-result="gtm"]');
  box.innerHTML = '';
  box.appendChild(hintsCard(data.hints, data.confidenceThreshold, data.diagnostics));
}

function renderConstraints(data) {
  const box = $('[data-result="constraints"]');
  box.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.className = 'space-y-6';

  const violations = data.constraintViolations ?? [];
  const clear = violations.length === 0;

  const summary = card(`
    <div class="flex items-center justify-between">
      <h2 class="text-sm font-semibold">Result</h2>
      <span class="rounded-full px-2.5 py-1 text-xs font-medium ${
        clear ? 'bg-pass/10 text-pass' : 'bg-fail/10 text-fail'
      }">${clear ? 'All clear' : `${violations.length} issue${violations.length > 1 ? 's' : ''}`}</span>
    </div>`);
  const list = document.createElement('div');
  list.className = 'mt-4 space-y-2';
  if (clear) {
    list.appendChild(checkRow(true, 'This text breaks none of the output rules.'));
  } else {
    for (const v of violations) list.appendChild(checkRow(false, v));
  }
  summary.appendChild(list);
  wrap.appendChild(summary);

  // Rules reference
  const rules = card('<h2 class="mb-3 text-sm font-semibold">Rules checked</h2>');
  const rl = document.createElement('ul');
  rl.className = 'space-y-1.5 text-sm text-muted';
  for (const rule of data.rules ?? []) {
    const li = document.createElement('li');
    li.className = 'flex gap-2';
    const dot = document.createElement('span');
    dot.textContent = '·';
    const t = document.createElement('span');
    t.textContent = rule;
    li.append(dot, t);
    rl.appendChild(li);
  }
  rules.appendChild(rl);
  wrap.appendChild(rules);

  box.appendChild(wrap);
}

// ---------- wiring ----------

function withLoading(button, label, fn) {
  const original = button.innerHTML;
  button.disabled = true;
  button.textContent = label;
  return fn().finally(() => {
    button.disabled = false;
    button.innerHTML = original;
  });
}

// Submit a form with Cmd+Enter (mac) or Ctrl+Enter, from any field within it.
function enableShortcutSubmit(form) {
  form.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      form.requestSubmit();
    }
  });
}

const PANEL_STORAGE_KEY = 'raphie-active-panel';

function setPanel(name) {
  for (const nav of document.querySelectorAll('[data-nav]')) {
    nav.classList.toggle('is-active', nav.dataset.nav === name);
  }
  for (const body of document.querySelectorAll('[data-panel-body]')) {
    body.classList.toggle('is-active', body.dataset.panelBody === name);
  }
  $('[data-title]').textContent = PANELS[name].title;
  $('[data-subtitle]').textContent = PANELS[name].subtitle;
  try {
    localStorage.setItem(PANEL_STORAGE_KEY, name);
  } catch {
    /* storage unavailable; ignore */
  }
}

function setTone(value) {
  tone = value;
  for (const btn of document.querySelectorAll('[data-tone]')) {
    btn.classList.toggle('is-active', btn.dataset.tone === value);
  }
}

function init() {
  for (const nav of document.querySelectorAll('[data-nav]')) {
    nav.addEventListener('click', () => setPanel(nav.dataset.nav));
  }

  // The wordmark is "home" — it returns to the Generate email tab.
  const home = $('[data-home]');
  if (home) home.addEventListener('click', () => setPanel('generate'));

  // Keyboard shortcuts: 1/2/3 pick a tab in sidebar order, H goes home
  // (Generate). Ignored while typing in a field or when a modifier is held, so
  // they never clash with text entry or Cmd/Ctrl browser shortcuts.
  const SHORTCUTS = { 1: 'generate', 2: 'gtm', 3: 'constraints', h: 'generate' };
  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName))) return;
    const panel = SHORTCUTS[e.key.toLowerCase()];
    if (!panel) return;
    e.preventDefault();
    setPanel(panel);
  });

  for (const btn of document.querySelectorAll('[data-tone]')) {
    btn.addEventListener('click', () => setTone(btn.dataset.tone));
  }
  let savedPanel = 'generate';
  try {
    savedPanel = localStorage.getItem(PANEL_STORAGE_KEY) ?? 'generate';
  } catch {
    /* storage unavailable; ignore */
  }
  setPanel(PANELS[savedPanel] ? savedPanel : 'generate');
  setTone('direct');

  for (const form of document.querySelectorAll('form[data-form]')) {
    enableShortcutSubmit(form);
  }

  // The constraint checker validates automatically as you type (debounced), with
  // in-field highlights: over-length words in one shade, other violations another.
  const field = $('#c-text');
  const backdrop = $('[data-hl-backdrop]');
  const resultBox = $('[data-result="constraints"]');
  let activeViolations = [];

  const syncHighlight = () => {
    // Grow the field to fit its content so nothing is cut off. borderY accounts
    // for the border under box-sizing: border-box; min-height keeps a floor.
    field.style.height = 'auto';
    const borderY = field.offsetHeight - field.clientHeight;
    field.style.height = `${field.scrollHeight + borderY}px`;
    renderHighlightBackdrop(backdrop, field.value, activeViolations);
    backdrop.scrollTop = field.scrollTop;
    backdrop.scrollLeft = field.scrollLeft;
  };

  const runCheck = async () => {
    const text = field.value;
    if (!text.trim()) {
      resultBox.innerHTML =
        '<div class="placeholder">Start typing or load a sample to check it against the output rules.</div>';
      activeViolations = [];
      syncHighlight();
      return;
    }
    try {
      renderConstraints(await postJSON('/api/validate', { text }));
      activeViolations = computeViolationRanges(text);
    } catch (err) {
      resultBox.innerHTML = '';
      resultBox.appendChild(errorCard(err.message));
      activeViolations = [];
    }
    syncHighlight();
  };

  let checkTimer;
  const scheduleCheck = () => {
    clearTimeout(checkTimer);
    checkTimer = setTimeout(runCheck, 350);
  };

  field.addEventListener('input', () => {
    activeViolations = []; // clear stale marks now; refreshed after the debounce
    syncHighlight();
    scheduleCheck();
  });
  field.addEventListener('scroll', () => {
    backdrop.scrollTop = field.scrollTop;
    backdrop.scrollLeft = field.scrollLeft;
  });
  syncHighlight();
  runCheck();

  // Sample emails that each break different output rules, for quick testing.
  const SAMPLES = {
    hype: `Hi Jane,

I came across Big Bet Sports — and I think we can help. Your support team is fantastic, but volume spikes hurt! Raphie automates the repetitive tickets — withdrawals, KYC, promo questions — so agents can focus on the hard cases!

Worth a quick call?

Best,
Raphie`,
    long: `Hi Marcus,

Running player support at a sportsbook during a major event means your team is fielding a huge wave of withdrawal checks, KYC escalations, and promo disputes all at once while trying to keep response times low. Furthermore, that pressure only grows as you scale into new markets.

Raphie can take the repetitive load off your agents. Can I show you how next week?

Best,
Raphie`,
    repeat: `Hi Priya,

Your team handles a lot. Your agents answer the same questions every day. Your players still wait too long. Raphie automates those repetitive tickets so the team can focus on cases that actually need a human.

Want to see a quick demo?

Best,
Raphie`,
  };
  for (const btn of document.querySelectorAll('[data-sample]')) {
    btn.addEventListener('click', () => {
      field.value = SAMPLES[btn.dataset.sample] ?? '';
      field.focus();
      activeViolations = [];
      syncHighlight();
      runCheck();
    });
  }

  $('[data-form="generate"]').addEventListener('submit', (e) => {
    e.preventDefault();
    const form = e.target;
    const body = {
      name: form.name.value.trim(),
      company: form.company.value.trim(),
      description: form.description.value.trim(),
      tone,
    };
    const box = $('[data-result="generate"]');
    withLoading(form.querySelector('button[type="submit"]'), 'Generating…', async () => {
      try {
        renderGenerate(await postJSON('/api/generate', body));
      } catch (err) {
        box.innerHTML = '';
        box.appendChild(errorCard(err.message));
      }
    });
  });

  $('[data-form="gtm"]').addEventListener('submit', (e) => {
    e.preventDefault();
    const form = e.target;
    const box = $('[data-result="gtm"]');
    withLoading(form.querySelector('button[type="submit"]'), 'Looking up…', async () => {
      try {
        renderGtm(await postJSON('/api/gtm', { name: form.name.value.trim() }));
      } catch (err) {
        box.innerHTML = '';
        box.appendChild(errorCard(err.message));
      }
    });
  });

  // Validation is automatic, but Cmd/Ctrl+Enter still forces an immediate check.
  $('[data-form="constraints"]').addEventListener('submit', (e) => {
    e.preventDefault();
    clearTimeout(checkTimer);
    runCheck();
  });
}

init();
