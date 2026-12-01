const PDFDocument = require('pdfkit');
// Swaps the standard PDF fonts for an embedded one with every Kenyan letter, so names print as written (pdfFonts.js).
require('./pdfFonts');
const { CHAMA_NAME } = require('../data/branding');
const { BRAND, drawLetterhead } = require('./pdfBrand');
const { money, shortDate } = require('./memberStatement');

// A payment's receipt as a page: the numbered paper the member is given, and the copy the office
// keeps in the register.
//
// One page on purpose. A receipt answers one question — what did he hand over, when, and for what —
// and a second page would invite it to answer questions it cannot (what he holds, what he owes).
// Those belong to the statement, which says so on its own face.
//
// Drawn from a plain object rather than from a mongoose document, so the bytes filed here can be
// rendered from the payment just written, and the same function can be tested without a database.

const MARGIN = 50;
const CONTENT_WIDTH = 495;
const GREY = '#666';
const RULE = '#ccc';

const METHOD_LABELS = {
  cash: 'Cash',
  bank: 'Bank',
  mobile: 'M-Pesa / mobile money',
  other: 'Other',
};

// 'Cash' rather than 'cash'. An unknown method is printed as it was stored instead of guessed at.
function methodLabel(method) {
  return METHOD_LABELS[method] || String(method || '').trim() || '—';
}

// One label/value line, the value right-aligned against the margin so a column of them can be read
// down without hunting for where each one starts.
function row(doc, y, label, value, { strong = false } = {}) {
  doc.font(strong ? 'Helvetica-Bold' : 'Helvetica').fontSize(strong ? 10 : 9.5).fillColor('#000');
  const height = Math.max(doc.heightOfString(String(value ?? ''), { width: 300 }), 14);
  doc.font('Helvetica').fillColor(GREY).text(label, MARGIN, y, { width: 200 });
  doc
    .font(strong ? 'Helvetica-Bold' : 'Helvetica')
    .fillColor('#000')
    .text(String(value ?? ''), MARGIN + 200, y, { width: CONTENT_WIDTH - 200, align: 'right' });
  doc.moveTo(MARGIN, y + height + 3).lineTo(MARGIN + CONTENT_WIDTH, y + height + 3).strokeColor(RULE).lineWidth(0.5).stroke();
  return y + height + 9;
}

// Streams the receipt as a PDF. `compress: false` is for the tests, which read the page's own text.
//
// `receipt` is { receiptNo, memberName, regNumber, typeName, amount, grossAmount, fineDeducted,
// method, note, paidAt, issuedByName }.
function renderContributionReceiptPdf(res, receipt, chamaName, { compress = true } = {}) {
  const fileName = `receipt-${String(receipt.receiptNo || 'receipt').replace(/[^a-z0-9]+/gi, '-')}.pdf`;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);

  const doc = new PDFDocument({ margin: MARGIN, size: 'A4', compress });
  doc.pipe(res);

  const name = chamaName || CHAMA_NAME;
  const paid = receipt.paidAt ? new Date(receipt.paidAt) : new Date();

  drawLetterhead(doc, {
    name,
    title: 'Receipt',
    detail: `${receipt.receiptNo || ''}  ·  ${shortDate(paid)}`,
  });

  // ------------------------------------------------------------------ the number
  // Set large and boxed, because it is the one thing on the page somebody will read out over the
  // phone and type into the Reports search.
  const boxTop = doc.y;
  const boxWidth = 190;
  const boxX = MARGIN + CONTENT_WIDTH - boxWidth;
  doc.roundedRect(boxX, boxTop, boxWidth, 62, 6).lineWidth(1).strokeColor(BRAND.gold).stroke();
  doc.font('Helvetica').fontSize(8).fillColor(GREY).text('RECEIPT NO.', boxX + 12, boxTop + 10, { width: boxWidth - 24 });
  doc
    .font('Helvetica-Bold')
    .fontSize(20)
    .fillColor(BRAND.green)
    .text(receipt.receiptNo || '—', boxX + 12, boxTop + 24, { width: boxWidth - 24 });
  doc.fillColor('#000');

  // -------------------------------------------------------------------- the sum
  let y = boxTop + 6;
  doc.font('Helvetica-Bold').fontSize(13).fillColor('#000');
  doc.text(money(receipt.amount), MARGIN, y, { width: CONTENT_WIDTH - boxWidth - 20 });
  doc.font('Helvetica').fontSize(9).fillColor(GREY);
  doc.text(receipt.typeName || 'Contribution', MARGIN, y + 18, { width: CONTENT_WIDTH - boxWidth - 20 });
  doc.fillColor('#000');

  y = boxTop + 78;
  return finishReceipt(doc, y, receipt, { paid, name });
}

// Everything below the first panel. Split out only so the drawing above reads as one page: the
// figure and its number first, then the facts behind them.
function finishReceipt(doc, startY, receipt, { paid, name }) {
  let y = startY;

  // ------------------------------------------------------------------- the facts
  y = row(doc, y, 'Received from', receipt.memberName || 'Member');
  if (receipt.regNumber) y = row(doc, y, 'Member number', receipt.regNumber);
  y = row(doc, y, 'On account of', receipt.typeName || 'Contribution');
  y = row(doc, y, 'Amount', money(receipt.amount), { strong: true });
  y = row(doc, y, 'Method', methodLabel(receipt.method));
  y = row(doc, y, 'Date received', shortDate(paid));
  y = row(doc, y, 'Receipt number', receipt.receiptNo || '—');
  if (receipt.issuedByName) y = row(doc, y, 'Received by', receipt.issuedByName);
  return finishReceiptTail(doc, y, receipt, { paid, name });
}

// The fine split, the payment's own reference, the sentence that makes it a receipt, and the
// letterhead's small print. Kept together because all four are about what the page *means*, not
// what it holds.
function finishReceiptTail(doc, startY, receipt, { paid, name }) {
  let y = startY;

  // A payment that paid down a fine first is two facts under one figure, and the receipt has to say
  // so: the member handed over the gross, and only part of it went into the fund named above. Said
  // here rather than left to be worked out from the statement a month later.
  if (Number(receipt.fineDeducted) > 0) {
    y += 4;
    doc.font('Helvetica').fontSize(9).fillColor('#b3261e');
    doc.text(
      `Of the ${money(receipt.grossAmount ?? receipt.amount)} handed over, ${money(
        receipt.fineDeducted
      )} was applied to fines he owed; ${money(receipt.amount)} is credited to ${
        receipt.typeName || 'his contribution'
      }.`,
      MARGIN,
      y,
      { width: CONTENT_WIDTH }
    );
    doc.fillColor('#000');
    y = doc.y + 8;
  }

  // The M-Pesa or bank line the payment came with, when one was pasted in — the evidence sits with
  // the receipt that quotes it.
  const note = String(receipt.note || '').trim();
  if (note) {
    y += 2;
    doc.font('Helvetica').fontSize(8.5).fillColor(GREY).text('Payment reference', MARGIN, y, { width: 200 });
    doc.fillColor('#000').fontSize(9).text(note, MARGIN, y + 12, { width: CONTENT_WIDTH });
    y = doc.y + 10;
  }

  // ------------------------------------------------------------------ the promise
  y += 6;
  doc.moveTo(MARGIN, y).lineTo(MARGIN + CONTENT_WIDTH, y).strokeColor(RULE).lineWidth(0.5).stroke();
  y += 10;
  doc.font('Helvetica').fontSize(10).fillColor('#000');
  doc.text(
    `Received with thanks from ${receipt.memberName || 'the member'} the sum of ${money(
      receipt.amount
    )} being his payment into ${receipt.typeName || 'the group'} on ${shortDate(paid)}.`,
    MARGIN,
    y,
    { width: CONTENT_WIDTH }
  );

  // --------------------------------------------------------------------- footer
  const bottom = doc.page.height - doc.page.margins.bottom - 60;
  doc.font('Helvetica').fontSize(8).fillColor(GREY);
  doc.text(
    `${name}  ·  Receipt ${receipt.receiptNo || ''}. This receipt acknowledges money the group has ` +
      'received. It is not a statement of what is held for him — that is the member’s statement.',
    MARGIN,
    Math.max(doc.y + 16, bottom),
    { width: CONTENT_WIDTH }
  );

  doc.end();
}

// The same receipt as bytes, for filing. Drives the streamer with a stand-in for the response, so
// the page that is filed is the page that is downloaded, not a second implementation.
function contributionReceiptPdfBuffer(receipt, chamaName) {
  const { Writable } = require('stream');
  return new Promise((resolve, reject) => {
    const chunks = [];
    const sink = new Writable({
      write(chunk, _enc, done) {
        chunks.push(chunk);
        done();
      },
    });
    sink.setHeader = () => {};
    sink.on('finish', () => resolve(Buffer.concat(chunks)));
    sink.on('error', reject);
    try {
      renderContributionReceiptPdf(sink, receipt, chamaName);
    } catch (err) {
      reject(err);
    }
  });
}

module.exports = { renderContributionReceiptPdf, contributionReceiptPdfBuffer, methodLabel };

