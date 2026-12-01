// What the "Statements" tab says about each statement the office has issued.
//
// Pure and free of React, so the wording and the filtering are covered by
// test/statementRegister.test.js: a row that claims a statement was emailed when the send failed
// is exactly the kind of thing the office would rely on and be wrong about.

// How the email went, in the words of the list.
//
//   sent     — the provider accepted it
//   failed   — the provider was asked and refused (so the document exists, but nobody has it)
//   not_sent — nobody was asked: no address, emails switched off, or no mail set up
//
// `tone` is the colour the row uses for it, so the three cannot be read as one another.
export function emailStatus(record) {
  const status = (record && record.email && record.email.status) || 'not_sent';
  if (status === 'sent') return { label: 'Emailed', tone: 'ok' };
  if (status === 'failed') return { label: 'Email failed', tone: 'alert' };
  return { label: 'Not emailed', tone: 'muted' };
}

// One line saying why, when it did not go — the reason is what the office acts on, so it is shown
// rather than a bare "not emailed".
export function emailReason(record) {
  const email = (record && record.email) || {};
  if (email.status === 'sent') return email.to ? `Sent to ${email.to}` : '';
  return String(email.error || '').trim();
}

// The search, as typed. A register number ("E/1") and a name are both plain text here — the list
// is already in memory, so matching is a substring test rather than a pattern.
export function matchesStatement(record, term) {
  const needle = String(term || '').trim().toLowerCase();
  if (!needle) return true;
  const hay = [record.memberName, record.regNumber, record.periodLabel, record.issuedByName]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return hay.includes(needle);
}

export function searchStatements(rows = [], term = '') {
  return rows.filter((row) => matchesStatement(row, term));
}

// The heading over the list: how many statements this is, and whether there are more behind it.
// "100 statements" and "the newest 100 of 340" are different facts about the same screen.
export function statementHeading({ shown = 0, total = 0 } = {}) {
  const count = Number(shown) || 0;
  const all = Number(total) || count;
  const word = all === 1 ? 'statement' : 'statements';
  if (count > 0 && all > count) return `The newest ${count} of ${all} ${word}`;
  return `${all} ${word}`;
}
