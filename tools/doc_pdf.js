#!/usr/bin/env node
// מפיק הצעת מחיר / חשבון עסקה / קבלה כ-PDF בלי דפדפן, עם אותו קוד בדיוק שהאפליקציה מריצה
// (הבלוק ==PDF-GEN== ב-index.html). כך הקובץ זהה למה שעמית מפיק בטלפון.
//
// שימוש:
//   npm i jspdf@2.5.1            (פעם אחת, באותה תיקייה או עם JSPDF=<נתיב>)
//   node tools/doc_pdf.js <data.json> <quoteId> <quote|invoice|receipt> <out.pdf>
//
// data.json = תוכן התא A1 בגיליון ({quotes, clients}).
// invoice: אם החשבון עוד לא הוצא, מחשב את פרטיו כמו מסך החשבון באפליקציה (מספר הבא, תאריך היום,
//          תשלום עד +30, הערת נסיעות). לא כותב לגיליון: מדפיס ל-stdout JSON {quote, file} עם ההצעה
//          המעודכנת, ומי שמריץ אחראי לכתוב אותה (רק אותה) לגיליון.
// receipt: מפיק את הקבלה מהנתונים שכבר שמורים בהצעה (recNum, recItems וכו').
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');

const [dataFile, qid, mode, out] = process.argv.slice(2);
if (!dataFile || !qid || !['quote', 'invoice', 'receipt'].includes(mode) || !out) {
  console.error('usage: node tools/doc_pdf.js <data.json> <quoteId> <quote|invoice|receipt> <out.pdf>');
  process.exit(1);
}
const { jsPDF } = require(process.env.JSPDF || 'jspdf');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const a = html.indexOf('// ==PDF-GEN-START=='), b = html.indexOf('// ==PDF-GEN-END==');
if (a < 0 || b < a) { console.error('PDF generator block not found in index.html'); process.exit(2); }
const ctx = vm.createContext({});
const { buildDocPdf, buildReceiptPdf, invoiceFromQuote } = vm.runInContext(
  html.slice(a, b) + '\n;({ buildDocPdf, buildReceiptPdf, invoiceFromQuote })', ctx);

const data = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
let q = (data.quotes || []).find(x => String(x.id) === String(qid));
if (!q) { console.error('quote not found: ' + qid); process.exit(3); }

let doc;
if (mode === 'quote') {
  doc = buildDocPdf(jsPDF, q, 'quote');
} else if (mode === 'invoice') {
  q = invoiceFromQuote(q, data.quotes, new Date());
  doc = buildDocPdf(jsPDF, q, 'invoice');
} else {
  if (!q.recItems || !q.recItems.length) { console.error('no receipt data on this quote'); process.exit(4); }
  const recItems = q.recItems;
  doc = buildReceiptPdf(jsPDF, q, {
    recDate: q.recDate, recNum: q.recNum, recRef: q.recRef, recMethod: q.recMethod,
    recPayDate: q.recPayDate, recRefNum: q.recRefNum, recNotes: q.recNotes, recItems,
    recGrand: recItems.reduce((s, i) => s + i.qty * i.price, 0),
  });
}
fs.writeFileSync(out, Buffer.from(doc.output('arraybuffer')));
console.log(JSON.stringify({ quote: q, file: out }));
