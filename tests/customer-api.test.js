// Unit tests for supabase/functions/customer-api (the customer app's server), with Supabase REST mocked.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const src = fs.readFileSync(path.join(__dirname, "..", "supabase", "functions", "customer-api", "index.ts"), "utf8");
const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "capi-")), "index.mjs");
fs.writeFileSync(tmp, src);
const load = () => import(tmp).then((m) => m.handle);
const ENV = { SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "svc" };
const SHOP = "shop-1";

function world() {
  const settings = { prices: { thob_cotton_washiron: 0.5, thob_cotton_iron: 0.2, shirt_washiron: 0.4 }, garmentActive: { agal: false }, serviceActive: {},
    packageDefs: [{ id: "p50", name: "غسيل وكوي 50 قطعة", serviceType: "washiron", pieceCount: 50, price: 16.9, validDays: 60, dlvTrips: 4, dlvPeriod: "total", bonus: "", garments: [] },
      { id: "bs", name: "B-spc", serviceType: "iron", pieceCount: 150, price: 30, garments: [], private: true }],
    delivery: { on: true, fee: 0.5, pkgFree: 4, pkgFee: 0.5, freeOver: 0 }, urgentHours: 6, normalHours: 24 };
  const recs = [
    { collection: "settings", record_id: "_", data: settings },
    { collection: "profile", record_id: "_", data: { nameAr: "مغسلة 997", phone: "39599902" } },
    { collection: "customers", record_id: "c1", data: { id: "c1", name: "Ali", phone: "97333111111", balance: -1.2, area: "الرفاع", address: "مجمع 901" } },
    { collection: "customers", record_id: "c2", data: { id: "c2", name: "Other", phone: "97333222222", balance: 0 } },
    { collection: "orders", record_id: "o1", data: { id: "o1", number: "00007", customerId: "c1", status: "ready", items: [{ clothingId: "thob_cotton", serviceId: "washiron", qty: 3, total: 1.5 }, { clothingId: "shirt", serviceId: "washiron", qty: 2, total: 0, unit: 0, listUnit: 0.4, fromPackageId: "cp1" }], payment: { total: 1.5, paid: 0.5, subtotal: 1.5 }, paymentConfirmed: true, createdAt: "2026-11-01T10:00:00Z", statusHistory: [{ status: "received", at: "2026-11-01T10:00:00Z" }, { status: "ready", at: "2026-11-02T10:00:00Z" }], receiptPub: { token: "TOK" } } },
    { collection: "orders", record_id: "o2", data: { id: "o2", number: "00008", customerId: "c2", status: "received", items: [{ clothingId: "thob_cotton", serviceId: "washiron", qty: 9, total: 4.5 }], payment: { total: 4.5, paid: 0 }, createdAt: "2026-11-02T10:00:00Z" } },
    { collection: "customer_packages", record_id: "cp1", data: { id: "cp1", customerId: "c1", name: "باقة 50", serviceType: "washiron", totalPieces: 50, remainingPieces: 48, expiresAt: "2099-01-01", dlvTrips: 4, dlvPeriod: "total" } },
  ].map((r) => ({ shop_id: SHOP, deleted: false, ...r }));
  const msgs = [], threads = [];
  const q = (url) => { const u = new URL(url); const o = {}; u.searchParams.forEach((v, k) => { o[k] = v; }); return { table: u.pathname.split("/rest/v1/")[1], o }; };
  const match = (row, o) => Object.entries(o).every(([k, v]) => {
    if (["select", "limit", "order"].includes(k)) return true;
    const [op, ...rest] = v.split("."); const val = rest.join(".");
    const cur = k.startsWith("data->>") ? (row.data || {})[k.slice(7)] : row[k];
    if (op === "eq") return String(cur) === val;
    if (op === "gte") return String(cur) >= val;
    if (op === "ilike" || op === "like") return new RegExp(val.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*"), op === "ilike" ? "i" : "").test(String(cur));
    return true;
  });
  const res = (body, status = 200) => new Response(body === undefined ? "" : JSON.stringify(body), { status });
  const f = async (url, opt = {}) => {
    const { table, o } = q(url);
    if (table === "shops") return res([{ id: SHOP }]);
    const store = table === "records" ? recs : table === "wa_messages" ? msgs : table === "wa_threads" ? threads : null;
    if (!store) return res({}, 404);
    if ((opt.method || "GET") === "GET") return res(store.filter((r) => match(r, o)).slice(0, Number(o.limit) || 1000));
    const b = JSON.parse(opt.body); store.push({ deleted: false, at: new Date().toISOString(), ...b }); return res(undefined, 201);
  };
  return { f, recs, msgs, threads };
}
const call = (handle, w, body) => handle(new Request("https://x/functions/v1/customer-api", { method: "POST", body: JSON.stringify(body) }), ENV, { fetch: w.f }).then(async (r) => ({ status: r.status, body: await r.json() }));
async function signIn(handle, w, phone) {
  const s = await call(handle, w, { action: "login_start" });
  w.msgs.push({ shop_id: SHOP, phone, dir: "in", body: s.body.text, at: new Date().toISOString() });
  return (await call(handle, w, { action: "login_check", code: s.body.code, nonce: s.body.nonce })).body;
}

test("catalog: public prices and packages — private packages and hidden items are never shown", async () => {
  const handle = await load(), w = world();
  const r = await call(handle, w, { action: "catalog" });
  assert.equal(r.status, 200);
  const thobe = r.body.items.find((x) => x.id === "thob_cotton");
  assert.deepEqual(thobe.prices, { washiron: 0.5, iron: 0.2 }); assert.equal(thobe.ar, "ثوب");
  assert.ok(!r.body.items.some((x) => x.id === "agal"), "switched-off item hidden");
  assert.deepEqual(r.body.packages.map((p) => p.name), ["غسيل وكوي 50 قطعة"]);
  assert.equal(r.body.packages[0].perPiece, 0.338);
  assert.equal(r.body.shop.phone, "97339599902");
});

test("sign-in: code → customer sends it on WhatsApp → session for THAT phone's customer only", async () => {
  const handle = await load(), w = world();
  const s = await call(handle, w, { action: "login_start" });
  assert.match(s.body.code, /^997-\d{6}$/); assert.match(s.body.link, /^https:\/\/wa\.me\/97339599902\?text=/);
  assert.deepEqual((await call(handle, w, { action: "login_check", code: s.body.code, nonce: s.body.nonce })).body, { ok: false, waiting: true });
  w.msgs.push({ shop_id: SHOP, phone: "97333111111", dir: "in", body: s.body.text, at: new Date().toISOString() });
  const ok = (await call(handle, w, { action: "login_check", code: s.body.code, nonce: s.body.nonce })).body;
  assert.equal(ok.ok, true); assert.equal(ok.customer.id, "c1"); assert.ok(ok.token.length > 40);
  const forged = await call(handle, w, { action: "login_check", code: "997-000000", nonce: s.body.nonce });
  assert.equal(forged.status, 400, "a code not issued by the server is refused");
});

test("a new phone gets a customer file automatically", async () => {
  const handle = await load(), w = world();
  const r = await signIn(handle, w, "97336666666");
  assert.equal(r.ok, true);
  const c = w.recs.find((x) => x.collection === "customers" && x.data.phone === "97336666666");
  assert.ok(c && c.data.source === "app");
});

test("home: only my orders, my package, my debt; receipts linked; other customers invisible", async () => {
  const handle = await load(), w = world();
  const { token } = await signIn(handle, w, "97333111111");
  const r = (await call(handle, w, { action: "home", token })).body;
  assert.equal(r.customer.name, "Ali"); assert.equal(r.debt, 1.2);
  assert.deepEqual(r.active.map((o) => o.number), ["00007"]);
  // o1 is ready and fully settled on confirmation (not on account) → nothing to pay on it, exactly like the customer file
  assert.equal(r.active[0].owed, 0); assert.equal(r.active[0].payState, "paid"); assert.equal(r.active[0].receipt, "https://997-laundry.github.io/r.html?t=TOK");
  assert.equal(r.owedTotal, 1.2, "owed now = the customer's debt (the system's total owed)");
  // the package's stored count says 48, but the orders used 2 → 48 (consistent); counted from the orders like the system
  assert.equal(r.packages[0].left, 48); assert.equal(r.packages[0].used, 2); assert.deepEqual(r.packages[0].uses.map((u) => u.number), ["00007"]);
  const other = await call(handle, w, { action: "order", token, id: "o2" });
  assert.equal(other.status, 404, "another customer's order is not readable");
  const mine = (await call(handle, w, { action: "order", token, id: "o1" })).body.order;
  assert.equal(mine.items.length, 2); assert.equal(mine.items[1].fromPackage, true); assert.equal(mine.items[1].value, 0.8); assert.equal(mine.packageValue, 0.8);
  assert.equal((await call(handle, w, { action: "home", token: "x.y" })).status, 401);
  assert.equal((await call(handle, w, { action: "home" })).status, 401);
});

test("pickup booking: lands on the delivery page (needs staff confirmation) — never twice", async () => {
  const handle = await load(), w = world();
  const { token } = await signIn(handle, w, "97333111111");
  const r = (await call(handle, w, { action: "book_pickup", token, area: "الرفاع", address: "مجمع 901 طريق 1", slot: "evening", drop: true, notes: "ثياب", location: "26.13,50.55" })).body;
  assert.equal(r.ok, true);
  const req = w.recs.find((x) => x.collection === "suspended_orders").data;
  assert.equal(req.kind, "pickup"); assert.equal(req.source, "app"); assert.equal(req.needsConfirm, true); assert.equal(req.customerId, "c1");
  assert.match(req.address, /maps\.google\.com\/\?q=26\.13,50\.55/);
  const again = (await call(handle, w, { action: "book_pickup", token, address: "x", slot: "morning" })).body;
  assert.equal(again.already, true);
  assert.equal(w.recs.filter((x) => x.collection === "suspended_orders").length, 1);
});

test("delivery request for my ready order (not someone else's), once only", async () => {
  const handle = await load(), w = world();
  const { token } = await signIn(handle, w, "97333111111");
  assert.equal((await call(handle, w, { action: "request_delivery", token, orderId: "o2", address: "x" })).status, 404);
  assert.equal((await call(handle, w, { action: "request_delivery", token, orderId: "o1", slot: "night" })).body.ok, true);
  assert.equal((await call(handle, w, { action: "request_delivery", token, orderId: "o1", slot: "night" })).body.already, true);
  const reqs = w.recs.filter((x) => x.collection === "suspended_orders");
  assert.equal(reqs.length, 1); assert.equal(reqs[0].data.kind, "dropreq"); assert.equal(reqs[0].data.orderNumber, "00007"); assert.equal(reqs[0].data.address, "الرفاع — مجمع 901");
});

test("rating goes to the staff inbox on the customer's chat; low ratings are flagged", async () => {
  const handle = await load(), w = world();
  const { token } = await signIn(handle, w, "97333111111");
  assert.equal((await call(handle, w, { action: "feedback", token, orderId: "o1", rating: 2, message: "تأخر" })).body.ok, true);
  const note = w.msgs.find((m) => m.dir === "note");
  assert.match(note.body, /تقييم منخفض/); assert.match(note.body, /#00007/); assert.match(note.body, /تأخر/);
  assert.equal(w.threads[0].flag, "complaint");
});

test("loyalty card: same points/tier rules as the system (paid money only, redemptions deducted)", async () => {
  const handle = await load(), w = world();
  w.recs.push({ shop_id: SHOP, deleted: false, collection: "ledger", record_id: "t1", data: { id: "t1", customerId: "c1", type: "package_purchase", amount: 0, price: 16.9, at: new Date().toISOString() } });
  w.recs.push({ shop_id: SHOP, deleted: false, collection: "ledger", record_id: "t2", data: { id: "t2", customerId: "c1", type: "adjustment", method: "loyalty", amount: 1, loyaltyPoints: 100, at: new Date().toISOString() } });
  w.recs.find((r) => r.record_id === "o1").data.status = "delivered";
  const { token } = await signIn(handle, w, "97333111111");
  const l = (await call(handle, w, { action: "home", token })).body.loyalty;
  // o1: total 1.5 paid (not on account) + package 16.9 = 18.4 BD → 184 points − 100 redeemed
  assert.equal(l.points, 84); assert.equal(l.cardNo, "997-111111"); assert.equal(l.tier, "bronze"); assert.equal(l.next.ar, "فضي");
});

// the WhatsApp assistant signs one-tap links the same way (supabase/functions/whatsapp-bot appLoginLink)
function magicLink(phone, opts = {}) {
  const crypto = require("crypto");
  const b64u = (b) => Buffer.from(b).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const body = b64u(JSON.stringify({ p: phone, exp: opts.exp || Date.now() + 30 * 60e3, n: opts.n || crypto.randomBytes(8).toString("hex") }));
  const sig = b64u(crypto.createHmac("sha256", opts.secret || "customer-api-v1:svc").update("m:" + body).digest());
  return `${body}.${sig}`;
}

test("one-tap link from WhatsApp: signs in that phone's customer, works once, expires, can't be forged", async () => {
  const handle = await load(), w = world();
  const t = magicLink("97333111111");
  const ok = await call(handle, w, { action: "link_login", t });
  assert.equal(ok.status, 200); assert.equal(ok.body.ok, true); assert.equal(ok.body.customer.id, "c1");
  const home = await call(handle, w, { action: "home", token: ok.body.token });
  assert.equal(home.status, 200); assert.equal(home.body.customer.name, "Ali");
  assert.ok(w.msgs.some((m) => m.dir === "note" && /دخل تطبيق العملاء/.test(m.body)), "staff see the sign-in on the chat");
  assert.equal((await call(handle, w, { action: "link_login", t })).status, 410, "a used link does not work again");
  assert.equal((await call(handle, w, { action: "link_login", t: magicLink("97333111111", { exp: Date.now() - 1000 }) })).status, 410, "expired");
  assert.equal((await call(handle, w, { action: "link_login", t: magicLink("97333111111", { secret: "guess" }) })).status, 400, "forged");
  const [b, sig] = t.split("."), other = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(b, "base64").toString()), p: "97333222222" })).toString("base64url");
  assert.equal((await call(handle, w, { action: "link_login", t: `${other}.${sig}` })).status, 400, "changing the phone breaks the signature");
  assert.equal((await call(handle, w, { action: "link_login", t: magicLink("97333111111", { exp: Date.now() + 365 * 86400e3 }) })).status, 400, "a link can't be made to live longer than 7 days");
  const fresh = await call(handle, w, { action: "link_login", t: magicLink("97333999999") });
  assert.equal(fresh.body.ok, true); assert.ok(w.recs.some((r) => r.collection === "customers" && r.data.phone === "97333999999"), "a new number becomes a customer");
});

test("sessions renew while the app is used: home hands back a fresh year-long token when the old one is older than a week", async () => {
  const handle = await load(), w = world();
  const s = await signIn(handle, w, "97333111111");
  const h1 = await call(handle, w, { action: "home", token: s.token });
  assert.equal(h1.body.renew, undefined, "a new session is not renewed");
  const crypto = require("crypto"), b64u = (b) => Buffer.from(b).toString("base64url");
  const body = b64u(JSON.stringify({ c: "c1", p: "97333111111", exp: Date.now() + 20 * 86400e3 }));
  const old = `${body}.${b64u(crypto.createHmac("sha256", "customer-api-v1:svc").update("s:" + body).digest())}`;
  const h2 = await call(handle, w, { action: "home", token: old });
  assert.equal(h2.status, 200); assert.ok(h2.body.renew, "renewed");
  const exp = JSON.parse(Buffer.from(h2.body.renew.split(".")[0], "base64url").toString()).exp;
  assert.ok(exp > Date.now() + 360 * 86400e3, "for a year");
  assert.equal((await call(handle, w, { action: "home", token: h2.body.renew })).status, 200);
});

test("catalog: an item a staff member added carries its own price; the owner's price list wins when set", async () => {
  const handle = await load(), w = world();
  w.recs.push({ shop_id: SHOP, deleted: false, collection: "custom_garments", record_id: "custom_a1", data: { id: "custom_a1", name: "دشداشة أطفال", cat: "men", prices: { washiron: 0.3, iron: 0.15 } } });
  w.recs.push({ shop_id: SHOP, deleted: false, collection: "custom_garments", record_id: "custom_b2", data: { id: "custom_b2", name: "شماغ", cat: "men", prices: { iron: 0.2 } } });
  w.recs[0].data.prices.custom_b2_iron = 0.25;
  const r = await call(handle, w, { action: "catalog" });
  assert.deepEqual(r.body.items.find((x) => x.id === "custom_a1").prices, { washiron: 0.3, iron: 0.15 });
  assert.deepEqual(r.body.items.find((x) => x.id === "custom_b2").prices, { iron: 0.25 });
});

test("🎉 catalog: live and soon offers for the app, the package shows its offer; ended, paused and far-off offers are left out", async () => {
  const handle = await load(), w = world();
  const day = (n) => new Date(Date.now() + 3 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
  const s = w.recs.find((r) => r.collection === "settings").data;
  s.offers = [
    { id: "a", title: "عرض العيد الوطني", titleEn: "National Day", kind: "bonus", value: 16, scope: "all", from: day(-1), to: day(3), active: true },
    { id: "b", title: "قديم", kind: "bonus", value: 3, from: day(-9), to: day(-1), active: true },
    { id: "c", title: "موقوف", kind: "bonus", value: 3, from: day(-1), to: day(3), active: false },
    { id: "d", title: "قريب", kind: "discount", value: 10, scope: "iron", from: day(4), to: day(9), active: true },
    { id: "e", title: "بعيد", kind: "bonus", value: 3, from: day(30), to: day(40), active: true },
  ];
  const r = await call(handle, w, { action: "catalog" });
  assert.deepEqual(r.body.offers.map((o) => [o.title, o.live]), [["عرض العيد الوطني", true], ["قريب", false]]);
  for (const p of r.body.packages) { assert.equal(p.offer.title, "عرض العيد الوطني"); assert.equal(p.offer.bonusPieces, 16); assert.equal(p.offer.price, p.price); }
});

// ---- the app's money = the system's money (src/finance.js customerSummary / packageUsage / customerStats) ----
const FIN = require("../src/finance.js");
test("money: every figure the app shows equals the system's customer file (debt, due now, in progress, per order)", async () => {
  const handle = await load(), w = world();
  const add = (o) => w.recs.push({ shop_id: SHOP, deleted: false, collection: "orders", record_id: o.id, data: o });
  // ready, to pay on pickup
  add({ id: "o3", number: "00009", customerId: "c1", status: "ready", paymentConfirmed: false, items: [{ clothingId: "shirt", serviceId: "washiron", qty: 3, total: 1.2 }], payment: { total: 1.2, paid: 0 }, createdAt: "2026-11-05T10:00:00Z" });
  // still being cleaned, not paid
  add({ id: "o4", number: "00010", customerId: "c1", status: "received", items: [{ clothingId: "thob_cotton", serviceId: "washiron", qty: 4, total: 2 }], payment: { total: 2, paid: 0 }, createdAt: "2026-11-06T10:00:00Z" });
  // delivered on account (pay later): 1.2 of debt, part paid by a targeted payment
  add({ id: "o5", number: "00011", customerId: "c1", status: "delivered", paymentConfirmed: true, debtRecorded: true, items: [{ clothingId: "thob_cotton", serviceId: "washiron", qty: 4, total: 2 }], payment: { total: 2, paid: 0, outstanding: 2, method: "unpaid" }, paidAt: "2026-11-03T10:00:00Z", createdAt: "2026-11-03T09:00:00Z" });
  w.recs.push({ shop_id: SHOP, deleted: false, collection: "ledger", record_id: "t9", data: { id: "t9", customerId: "c1", type: "payment", amount: 0.8, settles: true, orderId: "o5", method: "cash", at: "2026-11-04T10:00:00Z" } });
  const { token } = await signIn(handle, w, "97333111111");
  const h = (await call(handle, w, { action: "home", token })).body;
  const cust = w.recs.find((r) => r.record_id === "c1").data, orders = w.recs.filter((r) => r.collection === "orders").map((r) => r.data), ledger = w.recs.filter((r) => r.collection === "ledger").map((r) => r.data);
  const sys = FIN.customerSummary(cust, orders, ledger);
  assert.deepEqual([h.debt, h.dueNow, h.inProgress, h.owedTotal, h.credit], [sys.debt, sys.dueNow, sys.inProgress, sys.totalOwed, sys.prepaid]);
  assert.deepEqual([h.debt, h.dueNow, h.inProgress, h.owedTotal], [1.2, 1.2, 2, 2.4]);
  const all = (await call(handle, w, { action: "orders", token })).body.orders;
  for (const row of sys.rows.filter((r) => r.state !== "cancelled")) {
    const o = all.find((x) => x.id === row.order.id);
    assert.equal(o.owed, row.remaining, `order ${row.order.number}: same amount left as the customer file`); assert.equal(o.payState, row.state);
  }
  assert.equal(all.find((o) => o.number === "00011").owed, 1.2, "debt sits on the on-account order");
  assert.equal(all.find((o) => o.number === "00010").payState, "in_progress");
  const one = (await call(handle, w, { action: "order", token, id: "o3" })).body.order;
  assert.equal(one.owed, 1.2); assert.equal(one.payState, "due_now");
});

test("loyalty card = the system's loyalty page (FIN.customerStats), with the tier ladder and points to the next reward", async () => {
  const handle = await load(), w = world();
  w.recs.find((r) => r.record_id === "o1").data.status = "delivered";
  w.recs.push({ shop_id: SHOP, deleted: false, collection: "ledger", record_id: "t1", data: { id: "t1", customerId: "c1", type: "package_purchase", amount: 0, price: 16.9, packageId: "cp1", at: new Date().toISOString() } });
  const { token } = await signIn(handle, w, "97333111111");
  const l = (await call(handle, w, { action: "home", token })).body.loyalty;
  const st = FIN.customerStats([w.recs.find((r) => r.record_id === "c1").data], w.recs.filter((r) => r.collection === "orders").map((r) => r.data), w.recs.filter((r) => r.collection === "ledger").map((r) => r.data), w.recs.filter((r) => r.collection === "customer_packages").map((r) => r.data), w.recs[0].data, FIN.todayStr()).c1;
  assert.deepEqual([l.points, l.value, l.tier, l.commitment, l.spent90], [st.points, st.pointsValue, st.tier, st.commitment, st.spent90]);
  assert.equal(l.toNextReward, l.redeemPoints - l.points);
  assert.deepEqual(l.tiers.map((t) => t.id), ["bronze", "silver", "gold", "platinum"]);
});

test("personal app link (?k=) from the system's WhatsApp messages / shop QR: signs in that customer; reset or old keys stop working", async () => {
  const handle = await load(), w = world();
  const c1 = w.recs.find((r) => r.record_id === "c1").data;
  c1.appKey = "Kx9_aBcDeFgHiJkLmNoPqR"; c1.appKeyAt = new Date().toISOString();
  const ok = await call(handle, w, { action: "key_login", k: c1.appKey });
  assert.equal(ok.status, 200); assert.equal(ok.body.customer.id, "c1");
  assert.equal((await call(handle, w, { action: "home", token: ok.body.token })).body.customer.name, "Ali");
  assert.ok(w.msgs.some((m) => m.dir === "note" && /برابطه الشخصي/.test(m.body)), "staff see it on the chat");
  assert.equal((await call(handle, w, { action: "key_login", k: c1.appKey })).status, 200, "the same link works again (it is the customer's own)");
  assert.equal((await call(handle, w, { action: "key_login", k: "Kx9_aBcDeFgHiJkLmNoPqZ" })).status, 410, "a wrong / reset key");
  assert.equal((await call(handle, w, { action: "key_login", k: "short" })).status, 400);
  assert.equal((await call(handle, w, { action: "key_login", k: "a*b" })).status, 400);
  c1.appKeyAt = new Date(Date.now() - 121 * 86400e3).toISOString();
  assert.equal((await call(handle, w, { action: "key_login", k: c1.appKey })).status, 410, "older than 120 days");
});

test("WhatsApp footer links (7 days) still work after 30 minutes, once", async () => {
  const handle = await load(), w = world();
  const t = magicLink("97333111111", { exp: Date.now() + 7 * 86400e3 });
  assert.equal((await call(handle, w, { action: "link_login", t })).status, 200);
  assert.equal((await call(handle, w, { action: "link_login", t })).status, 410);
});

test("⚡ urgent: pickup and delivery requests marked urgent for today (staff see it), catalog says hours & price", async () => {
  const handle = await load(), w = world();
  const { token } = await signIn(handle, w, "97333111111");
  const cat = (await call(handle, w, { action: "catalog" })).body;
  assert.equal(cat.urgent.on, true); assert.ok(cat.urgent.hours > 0); assert.equal(typeof cat.urgent.percent, "number");
  const tomorrow = new Date(Date.now() + 3 * 86400e3).toISOString().slice(0, 10);
  const r = (await call(handle, w, { action: "book_pickup", token, address: "مجمع 901", slot: "noon", date: tomorrow, urgent: true })).body;
  assert.equal(r.ok, true); assert.equal(r.request.urgent, true);
  const req = w.recs.find((x) => x.collection === "suspended_orders" && x.data.kind === "pickup").data;
  assert.equal(req.urgent, true); assert.match(req.notes, /⚡ مستعجل/);
  assert.notEqual(req.date, tomorrow, "urgent = today, at the earliest time");
  const d = (await call(handle, w, { action: "request_delivery", token, orderId: "o1", address: "مجمع 901", urgent: true })).body;
  assert.equal(d.ok, true);
  const dr = w.recs.find((x) => x.collection === "suspended_orders" && x.data.kind === "dropreq").data;
  assert.equal(dr.urgent, true); assert.match(dr.notes, /توصيل مستعجل/);
  const h = (await call(handle, w, { action: "home", token })).body;
  assert.ok(h.requests.every((x) => x.urgent === true));
});
