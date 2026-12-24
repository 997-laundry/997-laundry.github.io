// Unit tests for supabase/functions/bank-feed (Al Salam Bank e-mails → records/bank_tx) and the matching engine.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const FIN = require("../src/finance.js");

const src = fs.readFileSync(path.join(__dirname, "..", "supabase", "functions", "bank-feed", "index.ts"), "utf8");
const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "bank-")), "index.mjs");
fs.writeFileSync(tmp, src);
const mod = () => import(tmp);
const KEY = "k".repeat(40);
const ENV = { SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "svc", BANK_FEED_KEY: KEY };

const MAILS = {
  fawriPlus: "Transaction Notification Fawri+ BHD 1.000 ref ALS103TEST0001AA from IBAN BH00ALSAXXXXXXXXXXXX00 credited to acct XXX77110000. Bal: BHD 22.200 on 24/12/26 at 10:50. Tel 17005500 If you don&#39;t recognize or expect this email, you can always report",
  fawri: "Transaction Notification Fawri BHD 35.838 Ref. POS104TEST0002BB from credited to Acc. XXXX88330100. Bal: BHD 35.838 on 27/10/26 at 13:19. Tel",
  payment: "Dear Client, Fawri+ payment BHD 50.000 ref BPA2500000000001 received from IBAN BH00BBKUXXXXXXXXXXXX00 credited to your account XXXXXX990100. Your Balance is BHD 50.000 on 30/05/25 at 21:57.",
  credit: "Dear Client, BHD 54.640 has been credited to your account XXXX88330101. Your balance is BHD 54.640 on 24/12/26 at 15:06. Thank you, Al Salam Bank.",
  debit: "Dear Client, BHD 1,250.500 has been debited from your account XXXX55220000. Your balance is BHD 4.666 on 24/12/26 at 19:32. Thank you, Al Salam Bank.",
};

test("parses every Al Salam Bank notification format", async () => {
  const { parseAlSalam } = await mod();
  const a = parseAlSalam(MAILS.fawriPlus);
  assert.deepStrictEqual({ dir: a.dir, amount: a.amount, account: a.account, ref: a.ref, fromBank: a.fromBank, balanceAfter: a.balanceAfter, at: a.at, kind: a.kind },
    { dir: "in", amount: 1, account: "77110000", ref: "ALS103TEST0001AA", fromBank: "ALSA", balanceAfter: 22.2, at: "2026-12-24T07:50:00.000Z", kind: "fawri+" });
  assert.ok(!/recognize/.test(a.text), "bank footer removed");
  const b = parseAlSalam(MAILS.fawri);
  assert.strictEqual(b.dir, "in"); assert.strictEqual(b.amount, 35.838); assert.strictEqual(b.account, "88330100"); assert.strictEqual(b.ref, "POS104TEST0002BB"); assert.strictEqual(b.kind, "fawri");
  const c = parseAlSalam(MAILS.payment);
  assert.strictEqual(c.dir, "in"); assert.strictEqual(c.amount, 50); assert.strictEqual(c.account, "990100"); assert.strictEqual(c.fromBank, "BBKU"); assert.strictEqual(c.at, "2025-05-30T18:57:00.000Z");
  const d = parseAlSalam(MAILS.credit);
  assert.strictEqual(d.dir, "in"); assert.strictEqual(d.kind, "credit"); assert.strictEqual(d.ref, "");
  const e = parseAlSalam(MAILS.debit);
  assert.strictEqual(e.dir, "out"); assert.strictEqual(e.amount, 1250.5); assert.strictEqual(e.balanceAfter, 4.666); assert.strictEqual(e.account, "55220000");
  assert.strictEqual(parseAlSalam("Your OTP is 123456"), null);
  assert.strictEqual(parseAlSalam("BHD 5.000 something without account or direction"), null);
});

function world() {
  const rows = [], keys = [];
  const fetch = async (url, opt) => {
    const u = new URL(url); const table = u.pathname.split("/rest/v1/")[1];
    const res = (b, s = 200) => new Response(b === undefined ? "" : JSON.stringify(b), { status: s });
    if (table === "shops") return res([{ id: "shop-1" }]);
    if (table === "bank_feed_keys") return res(keys);
    if (table === "records" && (!opt || !opt.method || opt.method === "GET")) {
      const ids = (u.searchParams.get("record_id") || "").replace(/^in\.\(|\)$/g, "").split(",").map((s) => s.replace(/"/g, ""));
      return res(rows.filter((r) => ids.includes(r.record_id)).map((r) => ({ record_id: r.record_id })));
    }
    if (table === "records" && opt.method === "POST") { JSON.parse(opt.body).forEach((r) => rows.push(r)); return res(undefined, 201); }
    return res({ error: "unexpected " + table }, 500);
  };
  return { rows, keys, fetch };
}
const post = (body, key) => new Request("https://f/bank-feed", { method: "POST", headers: { "content-type": "application/json", ...(key ? { "x-bank-key": key } : {}) }, body: JSON.stringify(body) });

test("refuses requests without the key, and refuses to run without a configured key", async () => {
  const { handle } = await mod(); const w = world();
  assert.strictEqual((await handle(post({ messages: [] }), ENV, { fetch: w.fetch })).status, 401);
  assert.strictEqual((await handle(post({ messages: [] }, "wrong"), ENV, { fetch: w.fetch })).status, 401);
  assert.strictEqual((await handle(post({ messages: [] }, KEY), { ...ENV, BANK_FEED_KEY: "" }, { fetch: w.fetch })).status, 503);
  // key kept only as a SHA-256 in bank_feed_keys
  const hash = require("crypto").createHash("sha256").update(KEY).digest("hex");
  w.keys.push({ key_sha256: hash });
  const NOENV = { ...ENV, BANK_FEED_KEY: "" };
  assert.strictEqual((await handle(post({ messages: [] }, KEY), NOENV, { fetch: w.fetch })).status, 200);
  assert.strictEqual((await handle(post({ messages: [] }, KEY.slice(1) + "x"), NOENV, { fetch: w.fetch })).status, 401);
  assert.strictEqual((await handle(post({ messages: [] }), NOENV, { fetch: w.fetch })).status, 401);
  assert.strictEqual((await handle(new Request("https://f/bank-feed"), ENV, { fetch: w.fetch })).status, 405);
});

test("adds bank e-mails once (repeats are ignored), skips other senders and unreadable mail", async () => {
  const { handle } = await mod(); const w = world();
  const msgs = [
    { id: "18a1", date: "2026-12-24T07:50:41Z", from: "Al Salam Bank <no-reply@alsalambank.com>", subject: "Al Salam Bank - Transaction Notification", body: MAILS.fawriPlus },
    { id: "18a2", date: "2026-12-24T16:41:00Z", from: "no-reply@alsalambank.com", subject: "Al Salam Bank - Transaction Notification", body: MAILS.debit },
    { id: "18a2", date: "2026-12-24T16:41:00Z", from: "no-reply@alsalambank.com", subject: "x", body: MAILS.debit },
    { id: "18a3", date: "2026-12-24T16:41:00Z", from: "scam@evil.com", subject: "Transaction Notification", body: MAILS.credit },
    { id: "18a4", date: "2026-12-24T16:41:00Z", from: "no-reply@alsalambank.com", subject: "Al Salam Bank - Login", body: "You logged in" },
  ];
  let r = await (await handle(post({ messages: msgs }, KEY), ENV, { fetch: w.fetch })).json();
  assert.deepStrictEqual(r, { ok: true, added: 2, duplicate: 1, skipped: 2 });
  assert.deepStrictEqual(w.rows.map((x) => [x.collection, x.record_id, x.data.dir, x.data.amount]), [["bank_tx", "als_18a1", "in", 1], ["bank_tx", "als_18a2", "out", 1250.5]]);
  assert.strictEqual(w.rows[0].shop_id, "shop-1"); assert.strictEqual(w.rows[0].data.source, "gmail"); assert.strictEqual(w.rows[0].data.msgId, "18a1");
  r = await (await handle(post({ messages: msgs.slice(0, 2) }, KEY), ENV, { fetch: w.fetch })).json();
  assert.deepStrictEqual(r, { ok: true, added: 0, duplicate: 2, skipped: 0 });
  assert.strictEqual(w.rows.length, 2);
});

test("matching: reference, amount+time, one transfer for several orders, late payment, manual link", () => {
  const T = (h) => new Date(Date.UTC(2026, 11, 20, 10) + h * 3600e3).toISOString();
  const bank = [
    { id: "b1", at: T(0), amount: 2.8, ref: "ABCO260000000001" },
    { id: "b2", at: T(1), amount: 1.96 },          // = 0.56 + 1.4
    { id: "b3", at: T(2), amount: 6 },             // order recorded 5 days later
    { id: "b4", at: T(3), amount: 9 },             // customer underpaid 9.3 → must NOT match
    { id: "b5", at: T(4), amount: 12.2, link: { keys: ["o:x"] } },
    { id: "b6", at: T(5), amount: 0.5 },
  ];
  const pays = [
    { key: "o:ref", at: T(30), amount: 2.8, ref: "000001" },
    { key: "o:a", at: T(1.1), amount: 0.56 }, { key: "o:b", at: T(1.2), amount: 1.4 },
    { key: "o:late", at: T(120), amount: 6 },
    { key: "o:c", at: T(3), amount: 2.8 }, { key: "o:d", at: T(3), amount: 1.8 }, { key: "l:e", at: T(3), amount: 4.7 },
    { key: "o:x", at: T(-40), amount: 11 },
    { key: "o:near", at: T(5.2), amount: 0.5 }, { key: "o:far", at: T(20), amount: 0.5 },
  ];
  const r = FIN.bankMatch(bank, pays);
  const by = Object.fromEntries(r.matches.map((m) => [m.bank.id, [m.how, m.pays.map((p) => p.key).sort().join("+")]]));
  assert.deepStrictEqual(by.b1, ["ref", "o:ref"]);
  assert.deepStrictEqual(by.b2, ["combo", "o:a+o:b"]);
  assert.deepStrictEqual(by.b3, ["late", "o:late"]);
  assert.deepStrictEqual(by.b5, ["manual", "o:x"]);
  assert.deepStrictEqual(by.b6, ["amount", "o:near"]);
  assert.strictEqual(by.b4, undefined, "9.000 vs 9.300 stays unmatched for review");
  assert.deepStrictEqual(r.unmatchedBank.map((b) => b.id), ["b4"]);
  assert.deepStrictEqual(r.unmatchedPays.map((p) => p.key).sort(), ["l:e", "o:c", "o:d", "o:far"]);
});
