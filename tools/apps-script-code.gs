const SHEET_ID = '1_IpABKqY1toacX3Au1hu7T_G5lLzhxY0X1tvanoFeqQ';
// יומן "הרצאות"
const LECTURES_CAL_ID = '6f1e52d16abc56f988c855fb0a76ddd25f747950ca318c7336765e58ab126e2c@group.calendar.google.com';

// הסיסמה לא נכתבת כאן. היא נשמרת ב: Project Settings > Script Properties > QUOTES_PASSWORD (לפחות 10 תווים)

function doGet(e) {
  try {
    if (!allowed_(e && e.parameter && e.parameter.key)) return json_({error:'unauthorized'});
    return json_(readState_(dataCell_().getValue()));
  } catch(err) {
    return json_({ok:false, error:err.message});
  }
}

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents);
    if (!data || !allowed_(data.key)) return json_({error:'unauthorized'});
    if (data.action === 'calendar') return json_(addLectureToCalendar_(data));
    if (!Array.isArray(data.quotes) || !Array.isArray(data.clients)) return json_({ok:false, error:'bad data'});
    return json_(saveAll_(data));
  } catch(err) {
    return json_({ok:false, error:err.message});
  }
}

// התא היחיד שמחזיק את כל הנתונים. לפי שם הלשונית, כדי שהוספת לשוניות או הזזתן לא תשנה את המקום.
function dataCell_() {
  const sheet = SpreadsheetApp.openById(SHEET_ID).getSheetByName('גיליון1');
  if (!sheet) throw new Error('data sheet not found');
  return sheet.getRange(1, 1);
}

// מספר גרסה = טביעת אצבע של התוכן. כל שינוי בתא, גם ידני וגם של סוכן, משנה את הגרסה.
function rev_(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, text, Utilities.Charset.UTF_8)
    .map(function(b) { return ((b + 256) % 256).toString(16).padStart(2, '0'); }).join('');
}

// תוכן שאינו JSON תקין זורק שגיאה, וכך לא קוראים ולא דורסים נתונים פגומים.
function readState_(val) {
  const text = String(val || '');
  const d = text ? JSON.parse(text) : {};
  return {quotes: d.quotes || [], clients: d.clients || [], rev: rev_(text)};
}

// שמירה מתקבלת רק אם היא מבוססת על הגרסה שנמצאת עכשיו בגיליון (baseRev).
// אחרת לא נכתב כלום, והאפליקציה מקבלת את הנתונים העדכניים כדי למזג.
function saveAll_(data) {
  const text = JSON.stringify({quotes: data.quotes, clients: data.clients});
  if (text.length > 49000) return {ok:false, error:'too large'};
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    // בלי זה, קריאה שנייה באותה ריצה מחזירה ערך ישן מהזיכרון, וכותב אחר נדרס בלי שמזהים התנגשות
    SpreadsheetApp.flush();
    const cell = dataCell_();
    const current = String(cell.getValue() || '');
    if (current === text) return {ok:true, rev: rev_(text)}; // ניסיון חוזר של שמירה שכבר נקלטה
    const state = readState_(current);
    if (data.baseRev !== state.rev) {
      return {ok:false, error:'conflict', quotes: state.quotes, clients: state.clients, rev: state.rev};
    }
    if (state.quotes.length && !data.quotes.length) return {ok:false, error:'empty'};
    cell.setValue(text);
    SpreadsheetApp.flush();
    return {ok:true, rev: rev_(text)};
  } finally {
    lock.releaseLock();
  }
}

// כפתור "הוסף ליומן": יוצר ביומן "הרצאות" שלושה אירועים בלחיצה אחת:
// 1. ההרצאה בשעה שנבחרה  2. אירוע של כל היום באותו יום (לכותרת)  3. "מזכיר שיש הרצאה השבוע" בשבת שלפני.
// אירוע שכבר קיים באותו יום עם אותה כותרת לא נוצר שוב.
function addLectureToCalendar_(d) {
  const client = String(d.client || '').trim().slice(0, 100);
  const qnum = String(d.qnum || '').trim().slice(0, 30);
  const dm = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(String(d.date || ''));
  const tm = /^(\d{2}):(\d{2})$/.exec(String(d.time || ''));
  const minutes = Number(d.minutes);
  if (!client || !dm || !tm) return {ok:false, error:'bad input'};
  if (!(minutes >= 30 && minutes <= 300)) return {ok:false, error:'bad input'};
  const day = new Date(+dm[3], +dm[2] - 1, +dm[1]);
  if (day.getDate() !== +dm[1] || +tm[1] > 23 || +tm[2] > 59) return {ok:false, error:'bad input'};

  const cal = CalendarApp.getCalendarById(LECTURES_CAL_ID);
  if (!cal) return {ok:false, error:'no calendar'};

  const title = 'הרצאה — ' + client;
  const desc = qnum ? 'הצעה מס׳ ' + qnum : '';
  const start = new Date(+dm[3], +dm[2] - 1, +dm[1], +tm[1], +tm[2]);
  const end = new Date(start.getTime() + minutes * 60000);
  const sat = new Date(day);
  sat.setDate(sat.getDate() - (day.getDay() === 6 ? 7 : day.getDay() + 1));
  const today = new Date(); today.setHours(0, 0, 0, 0);

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  const done = {timed:'', allDay:'', saturday:''};
  try {
    const sameDay = cal.getEventsForDay(day).filter(function(ev) { return ev.getTitle() === title; });
    if (sameDay.some(function(ev) { return !ev.isAllDayEvent(); })) done.timed = 'exists';
    else { cal.createEvent(title, start, end, {description: desc}); done.timed = 'created'; }
    if (sameDay.some(function(ev) { return ev.isAllDayEvent(); })) done.allDay = 'exists';
    else { cal.createAllDayEvent(title, day, {description: desc}); done.allDay = 'created'; }

    const satTitle = 'מזכיר שיש הרצאה השבוע — ' + client;
    if (sat < today) done.saturday = 'past';
    else if (cal.getEventsForDay(sat).some(function(ev) { return ev.getTitle() === satTitle; })) done.saturday = 'exists';
    else { cal.createAllDayEvent(satTitle, sat); done.saturday = 'created'; }
  } finally {
    lock.releaseLock();
  }
  return {ok:true, done:done};
}

// להרצה פעם אחת מהעורך (Run) כדי לאשר לסקריפט גישה ליומן
function testCalendarAccess() {
  Logger.log(CalendarApp.getCalendarById(LECTURES_CAL_ID).getName());
}

function allowed_(given) {
  const want = (PropertiesService.getScriptProperties().getProperty('QUOTES_PASSWORD') || '').trim();
  return want.length >= 10 && typeof given === 'string' && given === want;
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o))
    .setMimeType(ContentService.MimeType.JSON);
}
