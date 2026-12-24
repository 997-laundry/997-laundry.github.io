/**
 * 997 Laundry — Gmail → system bank feed (Google Apps Script, runs inside the owner's Gmail account).
 * Every 5 minutes it sends new Al Salam Bank "Transaction Notification" e-mails to the Supabase function
 * bank-feed, which adds them to the system (Reports → 🏦 Bank). It only READS those bank e-mails; it never
 * sends, deletes or changes mail.
 *
 * Setup (once, from a computer):
 *  1) script.google.com → New project → delete the sample code → paste this file.
 *  2) Put the key in FEED_KEY (the owner receives a ready copy with the key filled in; the same key is saved
 *     in Supabase → Edge Functions → Secrets → BANK_FEED_KEY).
 *  3) Choose the function «setup» at the top → Run → allow access to Gmail. It sends the last 120 days and
 *     turns on the 5-minute check. Done.
 */
const FEED_URL = 'https://szlfvwzuyllitqkdysju.supabase.co/functions/v1/bank-feed';
const FEED_KEY = 'PUT-THE-KEY-HERE';
const QUERY = 'from:alsalambank.com subject:"Transaction Notification"';

function setup() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'sync') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('sync').timeBased().everyMinutes(5).create();
  const r = send_(120);
  Logger.log('Done: ' + JSON.stringify(r));
}

function sync() { send_(3); }

function send_(days) {
  const props = PropertiesService.getScriptProperties();
  let sent = {};
  try { sent = JSON.parse(props.getProperty('sent') || '{}'); } catch (e) { sent = {}; }
  const batch = [];
  for (let start = 0; start < 2000; start += 100) {
    const threads = GmailApp.search(QUERY + ' newer_than:' + days + 'd', start, 100);
    if (!threads.length) break;
    threads.forEach(function (th) {
      th.getMessages().forEach(function (m) {
        const id = m.getId();
        if (sent[id]) return;
        if (!/alsalambank/i.test(m.getFrom())) return;
        batch.push({ id: id, date: m.getDate().toISOString(), from: m.getFrom(), subject: m.getSubject(), body: m.getPlainBody().slice(0, 3000) });
      });
    });
    if (threads.length < 100) break;
  }
  const total = { added: 0, duplicate: 0, skipped: 0 };
  for (let i = 0; i < batch.length; i += 100) {
    const part = batch.slice(i, i + 100);
    const res = UrlFetchApp.fetch(FEED_URL, { method: 'post', contentType: 'application/json', headers: { 'x-bank-key': FEED_KEY }, payload: JSON.stringify({ messages: part }), muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) throw new Error('bank-feed ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 200));
    const out = JSON.parse(res.getContentText());
    total.added += out.added || 0; total.duplicate += out.duplicate || 0; total.skipped += out.skipped || 0;
    const keepAfter = Date.now() - 7 * 86400000; // remember only the last week (the server ignores repeats anyway)
    part.forEach(function (m) { if (new Date(m.date).getTime() > keepAfter) sent[m.id] = 1; });
  }
  const ids = Object.keys(sent);
  if (ids.length > 400) { sent = {}; ids.slice(-400).forEach(function (k) { sent[k] = 1; }); }
  props.setProperty('sent', JSON.stringify(sent));
  return total;
}
