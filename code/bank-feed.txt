// 997 Laundry — bank feed (Supabase Edge Function "bank-feed").
// Al Salam Bank e-mails every transaction to the owner's Gmail. A small Google Apps Script in that Gmail
// (tools/gmail-bank-feed.gs) forwards each "Transaction Notification" here every 5 minutes; this function reads
// the amount, direction, account, reference and balance and ADDS it to records/bank_tx (insert only — it never
// changes or deletes anything). The system then matches every transfer with its order / payment
// (Reports → 🏦 Bank) and lets the owner classify money that left the account (expense, personal, transfer…).
// Deploy: Supabase → Edge Functions → bank-feed → paste → Deploy. Verify JWT: OFF.
// Key: the Gmail script sends a long random key in the x-bank-key header; requests without it are refused.
// The server keeps only its SHA-256 (table bank_feed_keys, readable by the service role only), or — optionally —
// the key itself in Supabase → Edge Functions → Secrets → BANK_FEED_KEY. To revoke a key, delete its row.
// Needs supabase/bank_feed.sql (registers the bank_tx collection + the key table).

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const r3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;
const num = (s) => r3(String(s || "").replace(/,/g, ""));
const MAX_MESSAGES = 200;

function db(env, f) {
  const base = env.SUPABASE_URL, key = env.SUPABASE_SERVICE_ROLE_KEY;
  const call = async (path, opt) => {
    const r = await f(`${base}/rest/v1/${path}`, { ...(opt || {}), headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...((opt && opt.headers) || {}) } });
    const t = await r.text();
    let body = null; try { body = t ? JSON.parse(t) : null; } catch (e) { body = t; }
    if (!r.ok) { const err = new Error(`db ${r.status}: ${typeof body === "string" ? body : JSON.stringify(body)}`.slice(0, 300)); err.status = r.status; throw err; }
    return body;
  };
  return { get: (path) => call(path), post: (path, body) => call(path, { method: "POST", body: JSON.stringify(body), headers: { Prefer: "return=minimal" } }) };
}
async function shopId(env, D) {
  if (env.WA_SHOP_ID) return env.WA_SHOP_ID;
  const rows = await D.get("shops?select=id&limit=1");
  return rows && rows[0] ? rows[0].id : null;
}
async function sha256(text) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function sameText(a, b) { // constant-time compare of the shared key
  const x = new TextEncoder().encode(String(a || "")), y = new TextEncoder().encode(String(b || ""));
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] || 0) ^ (y[i] || 0);
  return d === 0;
}

// Reads one Al Salam Bank notification. Formats seen:
//  "Fawri+ BHD 1.000 ref ALS103TEST… from IBAN BH00ALSA…00 credited to acct XXX77110000. Bal: BHD 22.200 on 24/12/26 at 10:50."
//  "Fawri BHD 35.838 Ref. POS104TEST… from credited to Acc. XXXX88330100. Bal: BHD 35.838 on 27/10/26 at 13:19"
//  "Dear Client, Fawri+ payment BHD 50.000 ref BPA25TEST… received from IBAN BH00BBKU…00 credited to your account XXXXXX990100. Your Balance is BHD 50.000 on 30/05/25 at 21:57"
//  "Dear Client, BHD 54.640 has been credited to your account XXXX88330101. Your balance is BHD 54.640 on 24/12/26 at 15:06."
//  "Dear Client, BHD 0.600 has been debited from your account XXXX55220000. Your balance is BHD 4.666 on 24/12/26 at 19:32."
export function parseAlSalam(raw) {
  const text = String(raw || "").replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const amt = text.match(/BHD\s*([\d,]+\.\d{1,3}|[\d,]+)/i);
  const acct = text.match(/(?:acct|account|acc)\.?\s*(?:no\.?\s*)?([X*]*\d{4,})/i);
  const dir = /\bdebited\b/i.test(text) ? "out" : /\b(credited|received)\b/i.test(text) ? "in" : "";
  if (!amt || !acct || !dir) return null;
  const amount = num(amt[1]);
  if (!(amount > 0)) return null;
  const ref = (text.match(/\bref\.?\s*([A-Z0-9]{6,})/i) || [])[1] || "";
  const fromBank = (text.match(/IBAN\s*BH\d\d([A-Z]{4})/i) || [])[1] || "";
  const bal = text.match(/Bal(?:ance)?(?:\s+is)?:?\s*BHD\s*([\d,]+\.\d{1,3}|[\d,]+)/i);
  const when = text.match(/\bon\s+(\d{1,2})\/(\d{1,2})\/(\d{2,4})\s+at\s+(\d{1,2}):(\d{2})/i);
  let at = "";
  if (when) {
    const y = when[3].length === 2 ? "20" + when[3] : when[3];
    const p2 = (v) => String(v).padStart(2, "0");
    const d = new Date(`${y}-${p2(when[2])}-${p2(when[1])}T${p2(when[4])}:${when[5]}:00+03:00`);
    if (!isNaN(d.getTime())) at = d.toISOString();
  }
  const kind = /fawri\+/i.test(text) ? "fawri+" : /fawri/i.test(text) ? "fawri" : dir === "in" ? "credit" : "debit";
  return { dir, amount, account: acct[1].replace(/\D/g, "").slice(-8), ref: ref.toUpperCase(), fromBank: fromBank.toUpperCase(), balanceAfter: bal ? num(bal[1]) : null, at, kind, text: text.replace(/If you don't recognize[\s\S]*$/i, "").replace(/^Transaction Notification\s*/i, "").slice(0, 400) };
}

export async function handle(req, env, deps) {
  const f = (deps && deps.fetch) || fetch;
  if (req.method !== "POST") return json(405, { error: "POST only" });
  const D = db(env, f);
  const given = String(req.headers.get("x-bank-key") || "");
  if (env.BANK_FEED_KEY && String(env.BANK_FEED_KEY).length >= 24) {
    if (!sameText(given, env.BANK_FEED_KEY)) return json(401, { error: "unauthorized" });
  } else {
    const keys = ((await D.get("bank_feed_keys?select=key_sha256").catch(() => [])) || []).map((k) => String(k.key_sha256 || "").toLowerCase()).filter((k) => k.length === 64);
    if (!keys.length) return json(503, { error: "no bank feed key configured" });
    const h = given.length >= 24 ? await sha256(given) : "";
    if (!h || !keys.some((k) => sameText(k, h))) return json(401, { error: "unauthorized" });
  }
  let body;
  try { body = await req.json(); } catch (e) { return json(400, { error: "bad json" }); }
  const list = Array.isArray(body && body.messages) ? body.messages.slice(0, MAX_MESSAGES) : [];
  if (!list.length) return json(200, { ok: true, added: 0, duplicate: 0, skipped: 0 });
  const shop = await shopId(env, D);
  if (!shop) return json(500, { error: "no shop" });
  const now = new Date().toISOString();
  const rows = [];
  let skipped = 0;
  for (const m of list) {
    const from = String((m && m.from) || ""), subject = String((m && m.subject) || "");
    if (!/alsalambank/i.test(from) && !/al\s*salam\s*bank/i.test(subject)) { skipped++; continue; }
    const p = parseAlSalam((m && m.body) || "");
    const msgId = String((m && m.id) || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 80);
    if (!p || !msgId) { skipped++; continue; }
    const id = "als_" + msgId;
    const received = m.date && !isNaN(new Date(m.date).getTime()) ? new Date(m.date).toISOString() : now;
    rows.push({ shop_id: shop, collection: "bank_tx", record_id: id, data: { id, bank: "alsalam", msgId, ...p, at: p.at || received, receivedAt: received, createdAt: now, source: "gmail" } });
  }
  const uniq = [...new Map(rows.map((r) => [r.record_id, r])).values()];
  let have = new Set();
  for (let i = 0; i < uniq.length; i += 80) {
    const ids = uniq.slice(i, i + 80).map((r) => `"${r.record_id}"`).join(",");
    const ex = await D.get(`records?shop_id=eq.${shop}&collection=eq.bank_tx&record_id=in.(${encodeURIComponent(ids)})&select=record_id`);
    (ex || []).forEach((r) => have.add(r.record_id));
  }
  const fresh = uniq.filter((r) => !have.has(r.record_id));
  for (let i = 0; i < fresh.length; i += 100) await D.post("records", fresh.slice(i, i + 100));
  return json(200, { ok: true, added: fresh.length, duplicate: uniq.length - fresh.length + (rows.length - uniq.length), skipped });
}

if (typeof Deno !== "undefined" && Deno.serve) {
  Deno.serve((req) => handle(req, { SUPABASE_URL: Deno.env.get("SUPABASE_URL"), SUPABASE_SERVICE_ROLE_KEY: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), BANK_FEED_KEY: Deno.env.get("BANK_FEED_KEY"), WA_SHOP_ID: Deno.env.get("WA_SHOP_ID") }).catch((e) => json(500, { error: String(e && e.message || e).slice(0, 200) })));
}
