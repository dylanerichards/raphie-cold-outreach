// Validates that an email includes the elements Raphie requires (the "must
// include" list), as opposed to EmailConstraints which bans unwanted content.
//
// Matching is intentionally lenient to avoid false positives that would trigger
// needless regeneration: emails greet by first name ("Hi Jane,") and refer to a
// company possessively ("Riverline's"), so we match on the first name token and
// on the company's distinctive leading token, not the full strings.
//
// The same criteria power two views: `validate` reports which required elements
// are missing, and `locate` reports where each present element sits (its first
// match range) so the UI can highlight it. Both iterate one ordered list of
// criteria, so the rules can never drift between the check and the annotation.

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const CALL_TO_ACTION = /\b(call|chat|meet|meeting|conversation|connect|talk|sync)\b/i;

// Returns the [start, end) range of a regex's first match in `text`, measured
// over `length` characters from the match start, or null when there's no match.
function firstMatchRange(regex, text, length) {
  const m = regex.exec(text);
  return m ? [m.index, m.index + length] : null;
}

// The required criteria, in the order they're reported. Each entry can decide
// whether it applies to a given input (name/company only when supplied) and
// locate its first occurrence in the text.
const CRITERIA = [
  {
    key: 'name',
    label: 'Recipient name',
    firstName: (ctx) => (ctx.name ?? '').trim().split(/\s+/)[0],
    applies(ctx) {
      return Boolean(this.firstName(ctx));
    },
    missing(ctx) {
      return `Missing the recipient's name ("${this.firstName(ctx)}").`;
    },
    find(text, ctx) {
      const firstName = this.firstName(ctx);
      return firstMatchRange(
        new RegExp(`\\b${escapeRegExp(firstName)}`, 'i'),
        text,
        firstName.length,
      );
    },
  },
  {
    key: 'company',
    label: 'Company',
    applies: (ctx) => Boolean(ctx.company),
    missing: (ctx) => `Missing the company name ("${ctx.company}").`,
    find(text, ctx) {
      const company = ctx.company;
      const idx = text.toLowerCase().indexOf(company.toLowerCase());
      if (idx >= 0) return [idx, idx + company.length];
      const firstToken = company.trim().split(/\s+/)[0];
      if (firstToken.length < 3) return null;
      return firstMatchRange(
        new RegExp(`\\b${escapeRegExp(firstToken)}`, 'i'),
        text,
        firstToken.length,
      );
    },
  },
  {
    key: 'cta',
    label: 'Call to action',
    applies: () => true,
    missing: () => 'Missing a suggestion to meet or hop on a call.',
    find: (text) => {
      const m = CALL_TO_ACTION.exec(text);
      return m ? [m.index, m.index + m[0].length] : null;
    },
  },
  {
    key: 'automation',
    label: 'Automation value',
    applies: () => true,
    missing: () => 'Missing commentary on automation (the value proposition).',
    find: (text) => {
      const m = /\bautomat/i.exec(text);
      return m ? [m.index, m.index + m[0].length] : null;
    },
  },
  {
    key: 'raphie',
    label: 'Raphie',
    applies: () => true,
    missing: () => 'Missing mention of Raphie.',
    find: (text) => {
      const m = /raphie/i.exec(text);
      return m ? [m.index, m.index + m[0].length] : null;
    },
  },
];

export class RequiredContent {
  // Returns a human-readable message for each applicable criterion the text is
  // missing, in the fixed criterion order.
  validate(text, ctx = {}) {
    const violations = [];
    for (const c of CRITERIA) {
      if (c.applies(ctx) && c.find(text, ctx) === null) violations.push(c.missing(ctx));
    }
    return violations;
  }

  // Returns one entry per applicable criterion describing where it appears:
  // { key, label, present, range }. `range` is a half-open [start, end) pair
  // when present, or null when the criterion is absent.
  locate(text, ctx = {}) {
    const found = [];
    for (const c of CRITERIA) {
      if (!c.applies(ctx)) continue;
      const range = c.find(text, ctx);
      found.push({ key: c.key, label: c.label, present: range !== null, range });
    }
    return found;
  }
}
