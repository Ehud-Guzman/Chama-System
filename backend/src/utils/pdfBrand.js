const fs = require('fs');
const path = require('path');
const { CHAMA_NAME } = require('../data/branding');

// The group's mark on paper: one letterhead for every PDF the system writes (the statements, the
// fine, spending and meeting reports), so they all read as the same group's documents.
//
// The mark is the three-figures emblem cropped out of the group's logo (src/assets/wazo-moja-emblem.png).
// The group's name beside it is live text from Settings, not part of the picture, so renaming the
// group in Settings renames the paper too.

// The system's own colours (the same green and gold as the screens). The red that marks money owed
// stays red, because it is a warning and not a decoration.
const BRAND = { green: '#166534', gold: '#a16207' };

const EMBLEM = path.join(__dirname, '..', 'assets', 'wazo-moja-emblem.png');
// Read once. If the file were ever missing from a deploy, the letterhead drops to text rather than
// every report failing over a picture.
const HAS_EMBLEM = fs.existsSync(EMBLEM);
const MARK = 46;

// The standard PDF fonts hold Latin-1 and little else, and a name is the one thing on a page that
// cannot be reworded: "Gĩkũyũ" would print with holes in it. Letters the font lacks are printed as
// their plain base letter, and curly quotes and dashes as the straight ones, so the name still
// reads as the name rather than as a row of boxes.
const SPELLING = { '‘': "'", '’': "'", '“': '"', '”': '"', '–': '-', '—': '-' };
// One code point above Latin-1. Two copies: the `g` one is for `replace`, and `.test` must not
// use it, because a global regex remembers where it last matched and answers wrongly next time.
const BEYOND_LATIN1 = /[\u{100}-\u{10FFFF}]/gu;
const HAS_BEYOND_LATIN1 = /[\u{100}-\u{10FFFF}]/u;
function printable(value) {
  return String(value ?? '').replace(BEYOND_LATIN1, (ch) => {
    if (SPELLING[ch]) return SPELLING[ch];
    const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
    return base && !HAS_BEYOND_LATIN1.test(base) ? base : '?';
  });
}

// Every string a report draws or measures goes through `printable`, so a name or a note with a letter
// the standard font lacks prints as its plain letter instead of as garbage. Done once, on the
// document, because the builders draw names in dozens of places and one forgotten call prints a
// member's name wrongly. Applying it twice changes nothing, so a renderer that already does its own
// is not harmed.
function makeTextSafe(doc) {
  if (doc.__textSafe) return;
  doc.__textSafe = true;
  const draw = doc.text.bind(doc);
  const measure = doc.heightOfString.bind(doc);
  doc.text = (text, ...rest) => draw(typeof text === 'string' ? printable(text) : text, ...rest);
  doc.heightOfString = (text, ...rest) => measure(typeof text === 'string' ? printable(text) : text, ...rest);
}

// The emblem very faintly across the middle of the sheet, so a photocopy or a screenshot still says
// whose paper it is.
const WATERMARK_SHARE = 0.55; // of the shorter side of the sheet
const WATERMARK_OPACITY = 0.06;

function dressPage(doc) {
  if (!HAS_EMBLEM) return;
  // Drawing must leave no trace the report could trip over: where it is writing, and in which font.
  const { x, y, _font: font, _fontSize: fontSize } = doc;
  const side = Math.min(doc.page.width, doc.page.height) * WATERMARK_SHARE;
  doc.save();
  doc.opacity(WATERMARK_OPACITY);
  doc.image(EMBLEM, (doc.page.width - side) / 2, (doc.page.height - side) / 2, { fit: [side, side] });
  doc.restore();
  doc._font = font;
  doc._fontSize = fontSize;
  doc.x = x;
  doc.y = y;
}

// Dresses the page the document is on and every page it adds from here on. It is done as each page
// is added, because the watermark has to go down BEFORE the report's text to sit behind it, and that
// way it works for documents that buffer their pages to number them as well as for streamed ones.
function dressPages(doc) {
  makeTextSafe(doc);
  dressPage(doc);
  doc.on('pageAdded', () => dressPage(doc));
}

// Draws the letterhead at the top of the first page and leaves the cursor below it, ready for the
// report's own content: the emblem on the left, the group's name beside it, then the report's title
// and a smaller line of detail, over a gold rule the width of the page. It is also where the
// document's pages are dressed (the watermark), so a renderer that has the letterhead has the
// whole of the group's paper. Returns the y the content can start from.
function drawLetterhead(doc, { name, title = '', detail = '' } = {}) {
  dressPages(doc);
  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const top = doc.y;
  const textX = HAS_EMBLEM ? left + MARK + 12 : left;
  const textWidth = width - (textX - left);

  if (HAS_EMBLEM) doc.image(EMBLEM, left, top, { fit: [MARK, MARK] });

  doc
    .font('Helvetica-Bold')
    .fontSize(17)
    .fillColor(BRAND.green)
    .text(name || CHAMA_NAME, textX, top + 1, { width: textWidth });
  if (title) {
    doc.font('Helvetica').fontSize(10).fillColor('#666').text(title, textX, doc.y + 1, { width: textWidth });
  }
  if (detail) {
    doc.font('Helvetica').fontSize(9).fillColor('#888').text(detail, textX, doc.y + 1, { width: textWidth });
  }

  const rule = Math.max(doc.y, top + (HAS_EMBLEM ? MARK : 0)) + 8;
  doc.save().moveTo(left, rule).lineTo(left + width, rule).lineWidth(1.5).strokeColor(BRAND.gold).stroke().restore();

  doc.font('Helvetica').fontSize(10).fillColor('#000');
  doc.x = left;
  doc.y = rule + 14;
  return doc.y;
}

module.exports = { BRAND, MARK, HAS_EMBLEM, EMBLEM, printable, dressPages, drawLetterhead };
