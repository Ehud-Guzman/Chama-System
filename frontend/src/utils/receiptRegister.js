// What the Receipts tab says about each receipt the office has issued, and what the screen says right
// after a payment issues one.
//
// Pure and free of React, so the wording is covered by test/receiptRegister.test.js: "Emailed" must
// never stand in for a send that failed, and a payment whose documents could not be filed has to say
// so rather than look like an ordinary one.

import { money, shortDate } from './format.js';

// One line describing what the payment was, in the order a person reads it: the number they may be
// holding, what it was for, and when.
export function receiptLine(row) {
  const record = row || {};
  const parts = [
    record.receiptNo || 'No number',
    record.typeName || 'Contribution',
    Number(record.amount) ? money(record.amount) : '',
    record.paidAt ? shortDate(record.paidAt) : '',
  ].filter(Boolean);
  return parts.join(' · ');
}

// The search, as typed. A number ("R-00012"), a name, a register number and a fund are all plain text
// here — the list is already in memory, so matching is a substring test rather than a pattern.
export function matchesReceipt(row, term) {
  const needle = String(term || '').trim().toLowerCase();
  if (!needle) return true;
  const record = row || {};
  const hay = [record.receiptNo, record.memberName, record.regNumber, record.typeName, record.note]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return hay.includes(needle);
}

export function searchReceipts(rows = [], term = '') {
  return rows.filter((row) => matchesReceipt(row, term));
}

// The heading over the list: how many receipts this is, and whether there are more behind it.
// "100 receipts" and "the newest 100 of 340" are different facts about the same screen.
export function receiptHeading({ shown = 0, total = 0 } = {}) {
  const count = Number(shown) || 0;
  const all = Number(total) || count;
  const word = all === 1 ? 'receipt' : 'receipts';
  if (count > 0 && all > count) return `The newest ${count} of ${all} ${word}`;
  return `${all} ${word}`;
}

// What happened to the statement that went with a payment, in one sentence.
//
//   sending  — the send has started and has not finished; nobody has been asked anything yet
//   sent     — the provider accepted it
//   failed   — the provider was asked and refused (so the document exists, but nobody has it)
//   not_sent — nobody was asked: no address, emails switched off, or no mail set up
//
// `tone` is the colour the line uses for it, so the four cannot be read as one another.
export function statementDelivery(email) {
  const delivery = email || {};
  const status = delivery.status || 'not_sent';
  const to = String(delivery.to || '').trim();
  if (status === 'sending') {
    return { label: to ? `Statement being emailed to ${to}` : 'Statement being emailed', tone: 'muted' };
  }
  if (status === 'sent') {
    return { label: to ? `Statement emailed to ${to}` : 'Statement emailed', tone: 'ok' };
  }
  if (status === 'failed') {
    return {
      label: `Statement could not be emailed${delivery.error ? `: ${delivery.error}` : ''}. It is filed in Reports.`,
      tone: 'alert',
    };
  }
  // `not_sent`, with the reason when there is one: no address on his record is the ordinary case and
  // the office can fix it, so it is named rather than hidden behind "not emailed".
  return {
    label: delivery.error ? `Statement filed, not emailed — ${delivery.error}` : 'Statement filed, not emailed.',
    tone: 'muted',
  };
}
