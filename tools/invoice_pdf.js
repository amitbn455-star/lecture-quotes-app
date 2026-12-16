// מפיק חשבון עסקה כ-PDF בדיוק כמו האפליקציה (אותו HTML, אותה לוגיקה של "הפק PDF").
// שימוש: node tools/invoice_pdf.js <data.json> <quoteId> <out.pdf>
// data.json = {quotes, clients} (תוכן A1 בגיליון). מדפיס ל-stdout JSON של ההצעה המעודכנת (invoiced, invNum, invDate...).
// לא כותב לגיליון: את הכתיבה עושה המשימה אחרי שה-PDF נוצר.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
(async () => {
  const [dataFile, qid, out] = process.argv.slice(2);
  const data = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
  const b = await chromium.launch();
  const ctx = await b.newContext({ timezoneId: 'Asia/Jerusalem', locale: 'he-IL' });
  const page = await ctx.newPage();
  await page.route('**/*', r => {
    const u = r.request().url();
    return u.startsWith('file:') || u.startsWith('data:') || u.includes('fonts.g') ? r.continue() : r.abort();
  });
  await page.goto('file://' + path.resolve(__dirname, '..', 'index.html'));
  // גוגל פונטס חסום בסביבת המשימה: טוענים את Assistant מקבצים מקומיים (npm i @fontsource/assistant ב-FONT_DIR)
  if (process.env.FONT_DIR) {
    const dir = path.join(process.env.FONT_DIR, 'node_modules/@fontsource/assistant/files');
    let css = '';
    for (const sub of ['hebrew', 'latin'])
      for (const w of [300, 400, 600, 700, 800]) {
        const f = path.join(dir, `assistant-${sub}-${w}-normal.woff2`);
        if (fs.existsSync(f)) css += `@font-face{font-family:'Assistant';font-weight:${w};src:url('file://${f}') format('woff2');unicode-range:${sub==='hebrew'?'U+0590-05FF,U+200C-2010,U+20AA,U+25CC,U+FB1D-FB4F':'U+0000-00FF,U+2000-206F,U+20AC'};}`;
      }
    await page.addStyleTag({ content: css });
    await page.evaluate(() => document.fonts.ready);
  }
  const res = await page.evaluate(({ data, qid }) => {
    quotes = data.quotes; clients = data.clients || [];
    const q = quotes.find(x => String(x.id) === String(qid));
    if (!q) return { error: 'quote not found' };
    currentQ = q;
    openInvoiceFlow();           // אותם ברירות מחדל כמו באפליקציה: מספר הבא, תאריך היום, תשלום עד +30
    printMode = 'invoice';
    fillPdfInvoice();            // מסמן invoiced, invNum, invDate, invDue, invGrand, status
    return { quote: quotes.find(x => String(x.id) === String(qid)), name: 'חשבון עסקה - ' + safeFileName(q.client) };
  }, { data, qid });
  if (res.error) { console.error(res.error); process.exit(2); }
  await page.evaluate(() => { document.getElementById('toast').style.display = 'none'; });
  await page.emulateMedia({ media: 'print' });
  await page.pdf({ path: out, format: 'A4', margin: { top: '15mm', bottom: '15mm', left: '18mm', right: '18mm' }, printBackground: true });
  await b.close();
  console.log(JSON.stringify(res));
})();
