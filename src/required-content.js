// Validates that an email includes the elements Raphie requires (the "must
// include" list), as opposed to EmailConstraints which bans unwanted content.
//
// Matching is intentionally lenient to avoid false positives that would trigger
// needless regeneration: emails greet by first name ("Hi Jane,") and refer to a
// company possessively ("Riverline's"), so we match on the first name token and
// on the company's distinctive leading token, not the full strings.

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const CALL_TO_ACTION = /\b(call|chat|meet|meeting|conversation|connect|talk|sync)\b/i;

export class RequiredContent {
  validate(text, { name, company } = {}) {
    const violations = [];

    const firstName = (name ?? '').trim().split(/\s+/)[0];
    if (firstName && !new RegExp(`\\b${escapeRegExp(firstName)}`, 'i').test(text)) {
      violations.push(`Missing the recipient's name ("${firstName}").`);
    }

    if (company) {
      const firstToken = company.trim().split(/\s+/)[0];
      const hasFull = text.toLowerCase().includes(company.toLowerCase());
      const hasToken =
        firstToken.length >= 3 && new RegExp(`\\b${escapeRegExp(firstToken)}`, 'i').test(text);
      if (!hasFull && !hasToken) {
        violations.push(`Missing the company name ("${company}").`);
      }
    }

    if (!CALL_TO_ACTION.test(text)) {
      violations.push('Missing a suggestion to meet or hop on a call.');
    }

    if (!/\bautomat/i.test(text)) {
      violations.push('Missing commentary on automation (the value proposition).');
    }

    if (!/raphie/i.test(text)) {
      violations.push('Missing mention of Raphie.');
    }

    return violations;
  }
}
