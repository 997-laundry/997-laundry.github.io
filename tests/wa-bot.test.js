// Unit tests for supabase/functions/whatsapp-bot (WhatsApp AI assistant), with Supabase REST, Meta and Claude mocked.
const test = require("node:test");
const assert = require("node:assert");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");

const src = fs.readFileSync(path.join(__dirname, "..", "supabase", "functions", "whatsapp-bot", "index.ts"), "utf8");
const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "wab-")), "index.mjs");
fs.writeFileSync(tmp, src);
const load = () => import(tmp).then((m) => m.handle);

const ENV = { SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "svc", WA_TOKEN: "tok", WA_PHONE_ID: "123", WA_APP_SECRET: "appsecret", WA_VERIFY_TOKEN: "verify-me" };
const SHOP = "shop-1";

// ---------- in-memory Supabase REST + Meta Graph ----------
function world(opts = {}) {
  const settings = { prices: { thob_cotton_washiron: 0.5, thob_cotton_iron: 0.2, shirt_washiron: 0.4, abaya_plain_washiron: 1 }, garmentActive: {}, serviceActive: {},
    packageDefs: [{ id: "p50", name: "Package 50ps", serviceType: "washiron", pieceCount: 50, price: 16.9, bonus: "لحاف مجاني", garments: [] }, { id: "bs", name: "B-spc", serviceType: "iron", pieceCount: 150, price: 30, garments: [], private: true }],
    delivery: { on: true, fee: 0.5, pkgFree: 4, pkgFee: 0.5, freeOver: 0 }, waBot: { enabled: true, staffOn: true, staffFrom: "00:00", staffTo: "23:59", ...(opts.bot || {}) },
    discountCodes: [{ code: "NAWAF", percent: 45 }] };
  const recs = [
    { collection: "settings", record_id: "_", data: settings },
    { collection: "profile", record_id: "_", data: { nameAr: "مغسلة 997", nameEn: "997 Laundry", region: "الرفاع" } },
    { collection: "customers", record_id: "c1", data: { id: "c1", name: "Ali", phone: "97333111111" } },
    { collection: "customers", record_id: "c2", data: { id: "c2", name: "Other", phone: "97333222222" } },
    { collection: "orders", record_id: "o1", data: { id: "o1", number: "00007", customerId: "c1", status: "ready", items: [{ qty: 3 }], payment: { total: 1.5, paid: 0 }, paymentConfirmed: false, createdAt: "2026-11-01T10:00:00Z" } },
    { collection: "orders", record_id: "o2", data: { id: "o2", number: "00008", customerId: "c2", status: "received", items: [{ qty: 9 }], payment: { total: 9.9, paid: 0 }, createdAt: "2026-11-02T10:00:00Z" } },
  ].map((r) => ({ shop_id: SHOP, deleted: false, ...r }));
  const threads = [], msgs = [], sent = [], reads = [], buttons = [], refs = [];
  let mid = 1;
  const q = (url) => { const u = new URL(url); const o = {}; u.searchParams.forEach((v, k) => { o[k] = v; }); return { table: u.pathname.split("/rest/v1/")[1], o }; };
  const match = (row, o) => Object.entries(o).every(([k, v]) => {
    if (["select", "limit", "order", "on_conflict"].includes(k)) return true;
    const [op, ...rest] = v.split("."); const val = rest.join(".");
    const cur = k.startsWith("data->>") ? (row.data || {})[k.slice(7)] : row[k];
    if (op === "eq") return String(cur) === val;
    if (op === "neq") return String(cur) !== val;
    if (op === "gte") return String(cur) >= val;
    if (op === "ilike") { const re = new RegExp("^" + val.split("*").map((x) => x.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$", "is"); return re.test(String(cur || "")); }
    return true;
  });
  const res = (body, status = 200) => new Response(body === undefined ? "" : JSON.stringify(body), { status });
  const f = async (url, opt = {}) => {
    const method = opt.method || "GET";
    if (url.includes("graph.facebook.com")) {
      const b = JSON.parse(opt.body);
      if (b.status === "read") { reads.push(b.message_id); return res({ success: true }); }
      if (opts.sendFails) return res({ error: { message: "(#131047) Re-engagement message" } }, 400);
      if (b.type === "interactive") { buttons.push(b); return res({ messages: [{ id: "wamid.btn" + buttons.length }] }); }
      sent.push(b); return res({ messages: [{ id: "wamid.out" + sent.length }] });
    }
    if (url.endsWith("/auth/v1/user")) return opt.headers.Authorization === "Bearer staff-jwt" ? res({ id: "u1" }) : res({}, 401);
    const { table, o } = q(url);
    if (table === "shops") return res([{ id: SHOP }]);
    if (table === "shop_members") return res(o.user_id === "eq.u1" ? [{ shop_id: SHOP, role: opts.role || "worker", display_name: "Yaseen" }] : []);
    const store = table === "records" ? recs : table === "wa_threads" ? threads : table === "wa_messages" ? msgs : table === "wa_referrals" ? refs : null;
    if (!store) return res({}, 404);
    if (method === "GET") {
      let rows = store.filter((r) => match(r, o));
      if (o.order && o.order.startsWith("at.desc")) rows = rows.slice().sort((a, b) => b.id - a.id);
      if (o.limit) rows = rows.slice(0, Number(o.limit));
      return res(rows.map((r) => ({ ...r })));
    }
    if (method === "POST") {
      const b = JSON.parse(opt.body);
      if (table === "wa_messages" && b.wa_id && msgs.some((m) => m.wa_id === b.wa_id)) return res({ code: "23505" }, 409);
      const row = { ...b, ...(table === "wa_messages" ? { id: mid++, at: new Date().toISOString() } : {}), ...(table === "wa_threads" ? { mode: b.mode || "bot", waiting: !!b.waiting, unread: b.unread || 0 } : {}), ...(table === "records" ? { deleted: false } : {}) }; // like the database default
      store.push(row); return res([row], 201);
    }
    if (method === "PATCH") {
      const b = JSON.parse(opt.body); const rows = store.filter((r) => match(r, o)); rows.forEach((r) => Object.assign(r, b)); return res(rows);
    }
    return res({}, 405);
  };
  return { f, recs, threads, msgs, sent, reads, buttons, refs, settings };
}

// ---------- fake Claude: a script of turns ----------
function fakeAI(script) {
  const calls = [];
  return { calls, beta: { messages: { create: async (p) => {
    calls.push(JSON.parse(JSON.stringify(p)));
    const step = script[Math.min(calls.length - 1, script.length - 1)];
    return typeof step === "function" ? step(p) : step;
  } } } };
}
const noApp = (b) => String(b).replace(/\n\n📱[^\n]*\nhttps:\/\/997-laundry\.github\.io\/app\/\?[kt]=\S+$/, ""); // reply without the app line
const text = (t) => ({ stop_reason: "end_turn", content: [{ type: "text", text: t }] });
const tool = (name, input, id = "t1") => ({ stop_reason: "tool_use", content: [{ type: "tool_use", id, name, input }] });

// ---------- webhook helpers ----------
function hook(body, secret = ENV.WA_APP_SECRET) {
  const raw = JSON.stringify(body);
  const sig = "sha256=" + crypto.createHmac("sha256", secret).update(raw).digest("hex");
  return new Request("https://x.supabase.co/functions/v1/whatsapp-bot", { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": sig }, body: raw });
}
let n = 0;
const inbound = (from, body, extra) => ({ entry: [{ changes: [{ value: { contacts: [{ profile: { name: "WA Name" }, wa_id: from }], messages: [{ from, id: "wamid.in" + (++n), type: "text", text: { body }, ...(extra || {}) }] } }] }] });

test("Meta webhook verification: right token echoes the challenge, wrong token is refused", async () => {
  const handle = await load(), w = world();
  const ok = await handle(new Request("https://x/functions/v1/whatsapp-bot?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=12345"), ENV, { fetch: w.f });
  assert.equal(ok.status, 200); assert.equal(await ok.text(), "12345");
  const bad = await handle(new Request("https://x/functions/v1/whatsapp-bot?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=1"), ENV, { fetch: w.f });
  assert.equal(bad.status, 403);
});

test("a webhook with a wrong signature is refused and nothing is stored or sent", async () => {
  const handle = await load(), w = world(), ai = fakeAI([text("hi")]);
  const r = await handle(hook(inbound("97333111111", "هلا"), "wrong-secret"), ENV, { fetch: w.f, ai });
  assert.equal(r.status, 401); assert.equal(w.msgs.length, 0); assert.equal(ai.calls.length, 0); assert.equal(w.sent.length, 0);
});

test("price question: Claude gets the real price list (cached), Bahraini rules, low effort, fallbacks; the reply is sent and stored", async () => {
  const handle = await load(), w = world(), ai = fakeAI([text("هلا والله 🌸 غسيل وكي الثوب 0.500 د.ب")]);
  const r = await handle(hook(inbound("97333111111", "بكم غسيل الثوب؟")), ENV, { fetch: w.f, ai });
  assert.equal(r.status, 200);
  const p = ai.calls[0];
  assert.equal(p.model, "claude-sonnet-5-5"); assert.equal(p.output_config.effort, "low"); assert.equal(p.fallbacks, "default");
  assert.deepEqual(p.betas, ["server-side-fallback-2026-07-01"]);
  assert.match(p.system[0].text, /اللهجة البحرينية/);
  assert.match(p.system[1].text, /ثوب \(Thobe\): غسيل وكي 0\.500 د\.ب · كي 0\.200 د\.ب/);
  assert.match(p.system[1].text, /Package 50ps: غسيل وكي، 50 قطعة بـ 16\.900 د\.ب/);
  assert.doesNotMatch(p.system[1].text, /B-spc/); // 🔒 private package is never offered to customers
  assert.deepEqual(p.system[1].cache_control, { type: "ephemeral" });
  assert.ok(!/NAWAF/.test(JSON.stringify(p)), "discount codes are never given to the model");
  const last = p.messages[p.messages.length - 1];
  assert.equal(last.role, "user"); assert.match(last.content[0].text, /العميل مسجّل: Ali/);
  assert.equal(w.sent.length, 1); assert.equal(w.sent[0].to, "97333111111"); assert.match(w.sent[0].text.body, /0\.500/);
  assert.deepEqual(w.msgs.map((m) => m.dir), ["in", "out"]);
  assert.equal(w.reads.length, 1, "blue ticks: the customer's message is marked as read");
});

test("the same WhatsApp message delivered twice is answered once", async () => {
  const handle = await load(), w = world(), ai = fakeAI([text("ok")]);
  const body = inbound("97333111111", "هلا");
  await handle(hook(body), ENV, { fetch: w.f, ai }); await handle(hook(body), ENV, { fetch: w.f, ai });
  assert.equal(ai.calls.length, 1); assert.equal(w.sent.length, 1);
});

test("pickup booking from a new customer: customer + pickup REQUEST created (needs staff confirmation), chat flagged", async () => {
  const handle = await load(), w = world();
  const ai = fakeAI([tool("request_pickup", { customer_name: "Sara", area: "الرفاع", address: "مجمع 905 طريق 12", day: "tomorrow", slot: "evening", deliver_back: true, notes: "5 ثياب" }),
    (p) => { const tr = p.messages[p.messages.length - 1].content[0]; assert.match(tr.content, /waiting for staff confirmation/); return text("وصل طلبك للمحل ✅ الموظف بيأكد الموعد قريباً"); }]);
  await handle(hook(inbound("97333999999", "ايه أكد")), ENV, { fetch: w.f, ai });
  const cust = w.recs.find((r) => r.collection === "customers" && r.data.phone === "97333999999");
  assert.ok(cust && cust.data.name === "Sara", "new customer created with the phone and name");
  const req = w.recs.find((r) => r.collection === "suspended_orders");
  assert.ok(req && req.data.kind === "pickup" && req.data.needsConfirm === true && req.data.source === "whatsapp" && req.data.slot === "evening" && req.data.drop === true && req.data.customerId === cust.data.id);
  assert.match(req.data.address, /الرفاع — مجمع 905/);
  assert.equal(w.threads[0].flag, "pickup"); assert.equal(w.threads[0].waiting, true);
  assert.match(w.sent[0].text.body, /بيأكد الموعد/);
});

test("'ابي اكلم الموظف' while staff are available: chat handed to staff, the assistant then stays quiet", async () => {
  const handle = await load(), w = world(), ai = fakeAI([tool("request_human", { reason: "يبي يكلم موظف" }), text("تم 👍 حولتك للموظف، بيرد عليك هنا")]);
  await handle(hook(inbound("97333111111", "ابي اكلم الموظف")), ENV, { fetch: w.f, ai });
  assert.equal(w.threads[0].mode, "human"); assert.equal(w.threads[0].flag, "human");
  assert.ok(w.msgs.some((m) => m.dir === "note" && /طلب التحدث مع موظف/.test(m.body)));
  const before = ai.calls.length, sentBefore = w.sent.length;
  await handle(hook(inbound("97333111111", "متى بتردون؟")), ENV, { fetch: w.f, ai });
  assert.equal(ai.calls.length, before, "no AI call while a person handles the chat"); assert.equal(w.sent.length, sentBefore, "no automatic reply");
  assert.equal(w.threads[0].unread, 2);
});

test("hand-off when staff are NOT available: the model is told so (no false transfer), the chat waits for a call back", async () => {
  const handle = await load(), w = world({ bot: { staffOn: false } });
  const ai = fakeAI([tool("request_human", { reason: "x" }), (p) => { const tr = JSON.parse(p.messages[p.messages.length - 1].content[0].content); assert.equal(tr.transferred, false); return text("الموظف مو متوفر الحين، تبي تخلي رسالة؟"); }]);
  await handle(hook(inbound("97333111111", "حولني للموظف")), ENV, { fetch: w.f, ai });
  assert.equal(w.threads[0].mode, "bot"); assert.equal(w.threads[0].waiting, true);
  assert.match(w.sent[0].text.body, /مو متوفر/);
});

test("order status shows only the sender's own orders (privacy)", async () => {
  const handle = await load(), w = world();
  let seen = null;
  const ai = fakeAI([tool("get_my_orders", {}), (p) => { seen = p.messages[p.messages.length - 1].content[0].content; return text("طلبك #00007 جاهز"); }]);
  await handle(hook(inbound("97333111111", "وين طلبي")), ENV, { fetch: w.f, ai });
  assert.match(seen, /00007/); assert.match(seen, /جاهز للاستلام/); assert.ok(!/00008/.test(seen), "another customer's order is never shown");
});

test("complaint is recorded for management and the chat is flagged", async () => {
  const handle = await load(), w = world(), ai = fakeAI([tool("submit_feedback", { kind: "complaint", message: "الثوب فيه بقعة", order_number: "00007" }), text("نعتذر منك 🙏 بلغنا الإدارة")]);
  await handle(hook(inbound("97333111111", "الثوب رجع فيه بقعة")), ENV, { fetch: w.f, ai });
  assert.equal(w.threads[0].flag, "complaint");
  assert.ok(w.msgs.some((m) => m.dir === "note" && /شكوى \(طلب #00007\)/.test(m.body)));
});

test("without a Claude key the assistant never pretends: first message gets a holding reply and goes to staff", async () => {
  const handle = await load(), w = world();
  await handle(hook(inbound("97333111111", "هلا")), ENV, { fetch: w.f });
  assert.match(w.sent[0].text.body, /الموظف بيرد عليك/); assert.equal(w.threads[0].waiting, true);
  await handle(hook(inbound("97333111111", "عادي سؤال")), ENV, { fetch: w.f });
  assert.equal(w.sent.length, 1, "no repeated holding message");
});

test("assistant switched off: messages are stored for the inbox but not answered", async () => {
  const handle = await load(), w = world({ bot: { enabled: false } }), ai = fakeAI([text("x")]);
  await handle(hook(inbound("97333111111", "هلا")), ENV, { fetch: w.f, ai });
  assert.equal(ai.calls.length, 0); assert.equal(w.sent.length, 0); assert.equal(w.msgs.length, 1); assert.equal(w.threads.length, 1);
});

test("a refusal or an API error gives a polite message and alerts staff", async () => {
  const handle = await load(), w = world();
  await handle(hook(inbound("97333111111", "x")), ENV, { fetch: w.f, ai: fakeAI([{ stop_reason: "refusal", content: [] }]) });
  assert.match(w.sent[0].text.body, /أحولك للموظف/);
  const w2 = world(); const broken = { beta: { messages: { create: async () => { throw Object.assign(new Error("overloaded"), { status: 529 }); } } } };
  await handle(hook(inbound("97333111111", "x")), ENV, { fetch: w2.f, ai: broken });
  assert.match(w2.sent[0].text.body, /بلغت الموظف/); assert.equal(w2.threads[0].waiting, true);
  const note = w2.msgs.find((m) => m.dir === "note");
  assert.ok(note && /Claude/.test(note.body) && /529/.test(note.body) && /overloaded/.test(note.body), "the real reason is shown to staff in the chat");
});

test("check connection makes a real call to Claude and reports a bad key with its reason", async () => {
  const handle = await load(), w = world();
  const req = (auth, body) => new Request("https://x/functions/v1/whatsapp-bot", { method: "POST", headers: { "content-type": "application/json", ...(auth ? { authorization: auth } : {}) }, body: JSON.stringify(body) });
  const good = { models: { retrieve: async (id) => ({ id }) } };
  const okPing = await (await handle(req("Bearer staff-jwt", { action: "ping" }), ENV, { fetch: w.f, ai: good })).json();
  assert.equal(okPing.ai, true); assert.equal(okPing.aiError, null);
  const bad = { models: { retrieve: async () => { throw Object.assign(new Error("invalid x-api-key"), { status: 401 }); } } };
  const badPing = await (await handle(req("Bearer staff-jwt", { action: "ping" }), ENV, { fetch: w.f, ai: bad })).json();
  assert.equal(badPing.ai, false); assert.match(badPing.aiError, /401 invalid x-api-key/);
});

test("staff reply from the system: only signed-in members; sends, stores, and takes the chat over", async () => {
  const handle = await load(), w = world();
  const req = (auth, body) => new Request("https://x/functions/v1/whatsapp-bot", { method: "POST", headers: { "content-type": "application/json", ...(auth ? { authorization: auth } : {}) }, body: JSON.stringify(body) });
  assert.equal((await handle(req("", { action: "reply", to: "97333111111", text: "هلا" }), ENV, { fetch: w.f })).status, 401);
  assert.equal((await handle(req("Bearer someone", { action: "reply", to: "97333111111", text: "هلا" }), ENV, { fetch: w.f })).status, 401);
  const r = await handle(req("Bearer staff-jwt", { action: "reply", to: "97333111111", text: "هلا، طلبك جاهز" }), ENV, { fetch: w.f });
  assert.equal(r.status, 200);
  assert.equal(w.sent[0].text.body, "هلا، طلبك جاهز");
  assert.equal(w.msgs[0].who, "Yaseen"); assert.equal(w.threads[0].mode, "human"); assert.equal(w.threads[0].waiting, false);
  const ping = await (await handle(req("Bearer staff-jwt", { action: "ping" }), ENV, { fetch: w.f })).json();
  assert.deepEqual([ping.whatsapp, ping.signature, ping.verify, ping.ai], [true, true, true, false]);
});

test("📨 approved template campaign: owner/manager only, sends the template with its values, keeps the assistant on", async () => {
  const handle = await load();
  const req = (body) => new Request("https://x/functions/v1/whatsapp-bot", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer staff-jwt" }, body: JSON.stringify(body) });
  const body = { action: "template", to: "97333111111", name: "gift_offer", lang: "ar", params: ["Ali", "25", "GIFT25", "31-01-2027"], text: "هلا والله Ali 🎁 …" };
  const ww = world();
  assert.equal((await handle(req(body), ENV, { fetch: ww.f })).status, 403); // a worker cannot run a campaign
  assert.equal(ww.sent.length, 0);
  const w = world({ role: "owner" });
  assert.equal((await handle(req({ ...body, name: "Bad Name" }), ENV, { fetch: w.f })).status, 400);
  const r = await handle(req(body), ENV, { fetch: w.f });
  assert.equal(r.status, 200);
  assert.equal(w.sent[0].type, "template"); assert.equal(w.sent[0].template.name, "gift_offer"); assert.equal(w.sent[0].template.language.code, "ar");
  assert.deepEqual(w.sent[0].template.components[0].parameters.map((p) => p.text), ["Ali", "25", "GIFT25", "31-01-2027"]);
  assert.equal(w.msgs[0].who, "bot"); assert.equal(w.msgs[0].body, "هلا والله Ali 🎁 …");
  assert.equal(w.threads[0].mode, "bot"); // the assistant still answers when the customer replies with the code
});

test("👋 welcome for a new customer: once per phone; text inside the 24-hour window, the approved template outside it", async () => {
  const handle = await load();
  const req = (body) => new Request("https://x/functions/v1/whatsapp-bot", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer staff-jwt" }, body: JSON.stringify(body) });
  const body = (to) => ({ action: "welcome", to, name: "Ali", text: "هلا والله Ali 🌸 حيّاك في مغسلة 997", template: "welcome_997", lang: "ar", params: ["Ali"], templateText: "هلا والله Ali (قالب)" });
  const w = world();
  // never wrote to us → the template (a free text would be dropped by WhatsApp)
  let r = await handle(req(body("97333111111")), ENV, { fetch: w.f });
  assert.equal(r.status, 200); assert.equal((await r.json()).via, "template");
  assert.equal(w.sent[0].type, "template"); assert.equal(w.sent[0].template.name, "welcome_997"); assert.equal(w.sent[0].template.components[0].parameters[0].text, "Ali");
  assert.ok(w.msgs.some((m) => m.dir === "out" && m.body === "هلا والله Ali (قالب)"));
  assert.equal(w.threads[0].mode, "bot");
  // a second device asks again → nothing more is sent
  r = await handle(req(body("97333111111")), ENV, { fetch: w.f });
  assert.equal((await r.json()).already, true); assert.equal(w.sent.length, 1);
  // wrote to us today → the full free text
  w.msgs.push({ id: 999, shop_id: SHOP, phone: "97333222222", dir: "in", who: "customer", body: "هلا", at: new Date().toISOString() });
  r = await handle(req(body("97333222222")), ENV, { fetch: w.f });
  assert.equal((await r.json()).via, "text"); assert.equal(w.sent[1].text.body, "هلا والله Ali 🌸 حيّاك في مغسلة 997");
  // the template is refused (not approved yet) → error, and the lock is freed so a later try can send it
  const bad = world({ sendFails: true });
  r = await handle(req(body("97333333333")), ENV, { fetch: bad.f });
  assert.equal(r.status, 502);
  assert.ok(bad.msgs.every((m) => m.wa_id !== `welcome:${SHOP}:97333333333`));
  assert.ok(bad.msgs.some((m) => /تعذّر إرسال رسالة الترحيب/.test(m.body)));
});

test("a location message becomes a map link the assistant can use as the address", async () => {
  const handle = await load(), w = world(), ai = fakeAI([text("وصلني موقعك 👍")]);
  const body = { entry: [{ changes: [{ value: { contacts: [], messages: [{ from: "97333111111", id: "wamid.loc1", type: "location", location: { latitude: 26.13, longitude: 50.55 } }] } }] }] };
  await handle(hook(body), ENV, { fetch: w.f, ai });
  assert.match(w.msgs[0].body, /maps\.google\.com\/\?q=26\.13,50\.55/);
});

test("coexistence: a reply typed on the shop phone app is logged and the assistant then stays quiet", async () => {
  const handle = await load(), w = world(), ai = fakeAI([text("رد المساعد")]);
  const echo = { entry: [{ changes: [{ field: "smb_message_echoes", value: { message_echoes: [{ from: "15556463423", to: "97333111111", id: "wamid.echo1", type: "text", text: { body: "هلا، طلبك جاهز" } }] } }] }] };
  await handle(hook(echo), ENV, { fetch: w.f, ai });
  await handle(hook(echo), ENV, { fetch: w.f, ai }); // delivered twice → logged once
  assert.equal(w.msgs.filter((m) => m.wa_id === "wamid.echo1").length, 1);
  assert.equal(w.msgs[0].dir, "out"); assert.match(w.msgs[0].who, /جوال المحل/);
  assert.equal(w.threads.length, 1); assert.equal(w.threads[0].mode, "human"); assert.ok(w.threads[0].human_at);
  assert.equal(w.sent.length, 0); assert.equal(ai.calls.length, 0);
  await handle(hook(inbound("97333111111", "شكراً")), ENV, { fetch: w.f, ai });
  assert.equal(ai.calls.length, 0, "a person is handling the chat — no assistant reply"); assert.equal(w.sent.length, 0);
});

test("an unexpected error inside the function still answers JSON with CORS (not a network error in the browser)", async () => {
  const src2 = fs.readFileSync(path.join(__dirname, "..", "supabase", "functions", "whatsapp-bot", "index.ts"), "utf8");
  assert.match(src2, /Deno\.serve\(async \(req\) => \{\s*try \{ return await handle/);
  const send = fs.readFileSync(path.join(__dirname, "..", "supabase", "functions", "whatsapp-send", "index.ts"), "utf8");
  assert.match(send, /Deno\.serve\(async \(req\) => \{\s*try \{ return await handle/);
});

test("the request has no system-role message; the turn context rides in the last user message", async () => {
  const handle = await load(), w = world(), ai = fakeAI([text("هلا 👋")]);
  await handle(hook(inbound("97333111111", "هلا")), ENV, { fetch: w.f, ai });
  const msgs = ai.calls[0].messages;
  assert.ok(msgs.every((m) => m.role === "user" || m.role === "assistant"));
  const last = msgs[msgs.length - 1];
  assert.equal(last.role, "user");
  assert.match(last.content[0].text, /سياق من النظام/); assert.equal(last.content[1].text, "هلا");
  assert.equal(noApp(w.sent[0].text.body), "هلا 👋");
});

test("a 400 from the API is retried once without the fallback beta", async () => {
  const handle = await load(), w = world(), calls = [];
  const ai = { beta: { messages: { create: async (p) => { calls.push(p); if (p.betas) throw Object.assign(new Error("bad beta"), { status: 400 }); return text("تمام"); } } } };
  await handle(hook(inbound("97333111111", "هلا")), ENV, { fetch: w.f, ai });
  assert.equal(calls.length, 2); assert.ok(!calls[1].betas && !calls[1].fallbacks);
  assert.equal(noApp(w.sent[0].text.body), "تمام");
});

test("keys pasted with invisible characters (RLM, NBSP, zero-width, newline) are cleaned", async () => {
  const { cleanKey } = await import(tmp);
  assert.equal(cleanKey("‏sk-ant-api03-AbC_12 ​\n "), "sk-ant-api03-AbC_12");
  assert.equal(cleanKey(undefined), undefined);
});

test("first contact reads like a person: no language buttons, plain greeting rules", async () => {
  const handle = await load(), w = world(), ai = fakeAI([(p) => { assert.match(p.system[0].text, /لا تبيّن إنك نظام آلي/); assert.match(p.system[0].text, /ممنوع: «عدد ما هل الوبل»/); return text("هلا 👋"); }]);
  await handle(hook(inbound("97333111111", "هلا")), ENV, { fetch: w.f, ai });
  assert.equal(w.buttons.length, 0);
  assert.equal(w.sent.length, 1);
});

test("choosing English with the button reaches the assistant as the text 'English'", async () => {
  const handle = await load(), w = world(), ai = fakeAI([text("Hello! How can I help?")]);
  await handle(hook(inbound("97333111111", "", { type: "interactive", text: undefined, interactive: { type: "button_reply", button_reply: { id: "lang_en", title: "English" } } })), ENV, { fetch: w.f, ai });
  const last = ai.calls[0].messages[ai.calls[0].messages.length - 1];
  assert.equal(last.content[1].text, "English");
  assert.match(ai.calls[0].system[0].text, /English/);
});

test("two quick messages: only the newest one is answered (no duplicate replies)", async () => {
  const handle = await load(), w = world();
  let release; const gate = new Promise((r) => (release = r));
  let n2 = 0;
  const ai = { beta: { messages: { create: async () => { n2++; if (n2 === 1) await gate; return text("reply " + n2); } } } };
  const first = handle(hook(inbound("97333111111", "مرحبا")), ENV, { fetch: w.f, ai });
  await new Promise((r) => setTimeout(r, 10));
  await handle(hook(inbound("97333111111", "كم سعر الثوب")), ENV, { fetch: w.f, ai });
  release(); await first;
  assert.deepEqual(w.sent.map((x) => noApp(x.text.body)), ["reply 2"]);
});

test("delivery of a ready order is filed for staff (not confirmed) and the chat is flagged", async () => {
  const handle = await load(), w = world();
  const ai = fakeAI([tool("request_delivery", { order_number: "00007", area: "الرفاع", address: "مجمع 901", day: "tomorrow", slot: "evening", notes: "" }), text("وصل طلب التوصيل للمحل والموظف بيأكد الموعد")]);
  await handle(hook(inbound("97333111111", "وصلوا لي طلبي بكرة المسا")), ENV, { fetch: w.f, ai });
  const note = w.msgs.find((m) => m.dir === "note");
  assert.match(note.body, /طلب توصيل للطلب #00007/); assert.match(note.body, /مجمع 901/);
  assert.equal(w.threads[0].flag, "pickup"); assert.equal(w.threads[0].waiting, true);
  assert.ok(!/تأكد|تم الحجز/.test(w.sent[0].text.body.replace("بيأكد", "")));
});

test("delivery request is filed on the delivery page, linked to the order — once only", async () => {
  const handle = await load(), w = world();
  const ai = fakeAI([tool("request_delivery", { order_number: "7", area: "الرفاع", address: "مجمع 901", day: "tomorrow", slot: "evening", notes: "" }), text("وصل طلب التوصيل للمحل"),
    tool("request_delivery", { order_number: "00007", area: "الرفاع", address: "مجمع 901", day: "tomorrow", slot: "night", notes: "" }), text("وصل")]);
  await handle(hook(inbound("97333111111", "وصلوا لي طلبي بكرة المسا")), ENV, { fetch: w.f, ai });
  await handle(hook(inbound("97333111111", "خله بالليل")), ENV, { fetch: w.f, ai });
  const reqs = w.recs.filter((r) => r.collection === "suspended_orders");
  assert.equal(reqs.length, 1, "a second request for the same order is not filed twice");
  assert.ok(reqs[0].data.kind === "dropreq" && reqs[0].data.orderId === "o1" && reqs[0].data.needsConfirm === true && reqs[0].data.source === "whatsapp" && reqs[0].data.slot === "evening");
});

test("pickup: a customer who already has an open booking is not booked twice — staff get the change instead", async () => {
  const handle = await load(), w = world();
  w.recs.push({ shop_id: SHOP, deleted: false, collection: "suspended_orders", record_id: "pk1", data: { id: "pk1", kind: "pickup", customerId: "c1", customerName: "Ali", date: "2026-11-30", slot: "morning", status: "new" } });
  const ai = fakeAI([tool("request_pickup", { customer_name: "", area: "الرفاع", address: "مجمع 905", day: "tomorrow", slot: "evening", deliver_back: true, notes: "" }),
    (p) => { const tr = p.messages[p.messages.length - 1].content[0]; assert.match(tr.content, /ALREADY BOOKED/); return text("عندك موعد مسجل، وبلغنا الموظف بالتعديل"); }]);
  await handle(hook(inbound("97333111111", "ابي استلام بكرة")), ENV, { fetch: w.f, ai });
  assert.equal(w.recs.filter((r) => r.collection === "suspended_orders").length, 1, "no second booking");
  assert.ok(w.msgs.some((m) => m.dir === "note" && /موعد استلام مفتوح/.test(m.body)));
  assert.equal(w.threads[0].waiting, true);
});

test("a 👍 reaction is not answered and not stored as a message", async () => {
  const handle = await load(), w = world(), ai = fakeAI([text("x")]);
  await handle(hook({ entry: [{ changes: [{ value: { contacts: [], messages: [{ from: "97333111111", id: "wamid.r1", type: "reaction", reaction: { message_id: "wamid.out1", emoji: "👍" } }] } }] }] }), ENV, { fetch: w.f, ai });
  assert.equal(ai.calls.length, 0); assert.equal(w.sent.length, 0); assert.equal(w.msgs.length, 0);
});

test("photos/videos: one fixed acknowledgement (no AI), the chat is flagged for staff, a second photo right after is not answered again", async () => {
  const handle = await load(), w = world(), ai = fakeAI([text("x")]);
  const media = (id) => ({ entry: [{ changes: [{ value: { contacts: [], messages: [{ from: "97333111111", id, type: "video", video: { id: "v" } }] } }] }] });
  await handle(hook(media("wamid.v1")), ENV, { fetch: w.f, ai });
  await handle(hook(media("wamid.v2")), ENV, { fetch: w.f, ai });
  assert.equal(ai.calls.length, 0);
  assert.equal(w.sent.length, 1); assert.match(w.sent[0].text.body, /الموظف بيشوفها/);
  assert.equal(w.threads[0].waiting, true); assert.equal(w.threads[0].flag, "media");
});

test("the assistant never sends a phone number (e.g. another customer's) — only the shop's own", async () => {
  const handle = await load(), w = world(), ai = fakeAI([text("حولت المحادثة للموظف وبيتأكد من الرقم 39458208 — وللتواصل: 39599902")]);
  w.recs.find((r) => r.collection === "profile").data.phone = "+97339599902";
  await handle(hook(inbound("97333111111", "طلبي على رقم 39458208")), ENV, { fetch: w.f, ai });
  const body = w.sent[0].text.body;
  assert.ok(!/39458208/.test(body), body); assert.match(body, /39599902/);
  assert.match(ai.calls[0].system[0].text, /لا تكتب أي رقم هاتف/);
});

test("one webhook with several changes: a staff echo and a customer message are both handled (assistant stays quiet)", async () => {
  const handle = await load(), w = world(), ai = fakeAI([text("x")]);
  const body = { entry: [{ changes: [
    { field: "smb_message_echoes", value: { message_echoes: [{ from: "15556463423", to: "97333111111", id: "wamid.e9", type: "text", text: { body: "هلا، معك الموظف" } }] } },
    { field: "messages", value: { contacts: [], messages: [{ from: "97333111111", id: "wamid.in9", type: "text", text: { body: "تمام شكراً" } }] } },
  ] }] };
  await handle(hook(body), ENV, { fetch: w.f, ai });
  assert.equal(w.threads[0].mode, "human"); assert.equal(ai.calls.length, 0); assert.equal(w.sent.length, 0);
  assert.equal(w.msgs.length, 2);
});

test("if the reply says «I transferred you» without using the hand-off tool, the chat is really handed to staff", async () => {
  const handle = await load(), w = world(), ai = fakeAI([text("تمام، حولتك للموظف وبيرد عليك هنا قريباً")]);
  await handle(hook(inbound("97333111111", "عندي سؤال عن بقعة")), ENV, { fetch: w.f, ai });
  // staff are alerted (flag), but the customer did not ask for a person → the assistant keeps answering
  assert.equal(w.threads[0].mode, "bot"); assert.equal(w.threads[0].waiting, true); assert.equal(w.threads[0].flag, "human");
  assert.ok(w.msgs.some((m) => m.dir === "note" && /طلب التحدث مع موظف/.test(m.body)));
});

test("order status: a delivered order put on the customer's account is reported as on account (not «fully paid»), with the debt", async () => {
  const handle = await load(), w = world();
  w.recs.find((r) => r.record_id === "c1").data.balance = -0.5;
  w.recs.push({ shop_id: SHOP, deleted: false, collection: "orders", record_id: "o9", data: { id: "o9", number: "00001", customerId: "c1", status: "delivered", items: [{ qty: 2 }], payment: { total: 0.5, paid: 0, method: "unpaid" }, payLater: true, paymentConfirmed: true, createdAt: "2026-10-31T10:00:00Z" } });
  let result = null;
  const ai = fakeAI([tool("get_my_orders", {}), (p) => { result = JSON.parse(p.messages[p.messages.length - 1].content[0].content); return text("ok"); }]);
  await handle(hook(inbound("97333111111", "عندي ثياب وياكم؟")), ENV, { fetch: w.f, ai });
  const o9 = result.orders.find((o) => o.number === "00001");
  assert.match(o9.payment, /آجل/); assert.match(result.account_balance, /0\.500/);
  assert.match(ai.calls[0].system[0].text, /ويانا/);
});

test("handed to staff but nobody replied: quiet for 1 h, then the assistant answers again (apologising); after a staff message it stays quiet only while staff are talking (30 min)", async () => {
  const handle = await load(), w = world();
  // handed over 3 hours ago, no staff reply since
  w.threads.push({ shop_id: SHOP, phone: "97333111111", mode: "human", human_at: new Date(Date.now() - 2 * 3600e3).toISOString(), waiting: true, flag: "human", unread: 0 });
  let ai = fakeAI([text("هلا! معذرة على التأخير، شلون أقدر أساعدك؟")]);
  await handle(hook(inbound("97333111111", "Hi")), ENV, { fetch: w.f, ai });
  assert.equal(ai.calls.length, 1); assert.equal(w.sent.length, 1);
  assert.match(ai.calls[0].messages[ai.calls[0].messages.length - 1].content[0].text, /ولم يرد بعد/);
  // handed over 30 minutes ago → still quiet
  const w2 = world(); w2.threads.push({ shop_id: SHOP, phone: "97333111111", mode: "human", human_at: new Date(Date.now() - 30 * 60e3).toISOString(), waiting: true, flag: "human", unread: 0 });
  ai = fakeAI([text("x")]);
  await handle(hook(inbound("97333111111", "Hi")), ENV, { fetch: w2.f, ai });
  assert.equal(ai.calls.length, 0);
  // staff wrote 10 minutes ago → they are talking: quiet
  const w3 = world(); const t10 = new Date(Date.now() - 10 * 60e3).toISOString();
  w3.threads.push({ shop_id: SHOP, phone: "97333111111", mode: "human", human_at: t10, waiting: false, unread: 0 });
  w3.msgs.push({ id: 999, shop_id: SHOP, phone: "97333111111", dir: "out", who: "📱 جوال المحل", body: "هلا", at: t10, wa_id: "wamid.s1" });
  ai = fakeAI([text("x")]);
  await handle(hook(inbound("97333111111", "شكراً")), ENV, { fetch: w3.f, ai });
  assert.equal(ai.calls.length, 0);
  // staff's last message was 4 hours ago → the assistant answers the new question itself
  const w4 = world(); const t4 = new Date(Date.now() - 4 * 3600e3).toISOString();
  w4.threads.push({ shop_id: SHOP, phone: "97333111111", mode: "human", human_at: t4, waiting: false, unread: 0 });
  w4.msgs.push({ id: 998, shop_id: SHOP, phone: "97333111111", dir: "out", who: "📱 جوال المحل", body: "Salam Boss", at: t4, wa_id: "wamid.s2" });
  ai = fakeAI([text("أبشر، طلبك جاهز للاستلام")]);
  await handle(hook(inbound("97333111111", "وين صار طلبي")), ENV, { fetch: w4.f, ai });
  assert.equal(ai.calls.length, 1);
});

test("the model hands over on its own (no request from the customer): staff are alerted but the assistant keeps replying", async () => {
  const handle = await load(), w = world();
  const ai = fakeAI([tool("request_human", { reason: "question about a stain" }), text("نبلّغ الموظف يتأكد لك، وبنساعدك هني")]);
  await handle(hook(inbound("97333111111", "عندي بقعة أحمر شفايف تطلع؟")), ENV, { fetch: w.f, ai });
  assert.equal(w.threads[0].mode, "bot"); assert.equal(w.threads[0].waiting, true);
  const ai2 = fakeAI([text("تمام 👍")]);
  await handle(hook(inbound("97333111111", "وكم سعر الثوب؟")), ENV, { fetch: w.f, ai: ai2 });
  assert.equal(ai2.calls.length, 1, "the next message is answered");
});

test("asking for a person in different words (ابي موظف / 7 from the menu) hands the chat over", async () => {
  for (const said of ["ابي موظف", "7", "ابغى اكلم المسؤول"]) {
    const handle = await load(), w = world();
    const ai = fakeAI([tool("request_human", { reason: "asked" }), text("حولتك للموظف")]);
    await handle(hook(inbound("97333111111", said)), ENV, { fetch: w.f, ai });
    assert.equal(w.threads[0].mode, "human", said);
  }
});

test("customer-app sign-in code: confirmed at once without the AI, even while staff handle the chat", async () => {
  const handle = await load(), w = world(), ai = fakeAI([text("should not be used")]);
  w.threads.push({ shop_id: SHOP, phone: "97333111111", mode: "human", human_at: new Date().toISOString(), unread: 0 });
  await handle(hook(inbound("97333111111", "رمز دخول تطبيق مغسلة 997: 997-482913")), ENV, { fetch: w.f, ai });
  assert.equal(ai.calls.length, 0);
  assert.equal(w.sent.length, 1); assert.match(w.sent[0].text.body, /تم تأكيد دخولك/);
  assert.ok(w.msgs.some((m) => m.dir === "in" && /997-482913/.test(m.body)), "the code message is kept (customer-api reads it)");
});

test("customer-app: «دخول» gets a personal one-tap sign-in link at once (no AI); the code reply carries the link too", async () => {
  for (const said of ["دخول", "تسجيل دخول", "login", "التطبيق"]) {
    const handle = await load(), w = world(), ai = fakeAI([text("should not be used")]);
    await handle(hook(inbound("97333111111", said)), ENV, { fetch: w.f, ai });
    assert.equal(ai.calls.length, 0, said);
    assert.equal(w.sent.length, 1, said);
    const m = /https:\/\/997-laundry\.github\.io\/app\/\?t=([\w-]+)\.([\w-]+)/.exec(w.sent[0].text.body);
    assert.ok(m, said + " → " + w.sent[0].text.body);
    const p = JSON.parse(Buffer.from(m[1], "base64url").toString());
    assert.equal(p.p, "97333111111"); assert.ok(p.exp > Date.now() && p.exp <= Date.now() + 30 * 60e3 + 1000); assert.match(p.n, /^[a-f0-9]{16}$/);
  }
  const handle = await load(), w = world(), ai = fakeAI([text("ok")]);
  await handle(hook(inbound("97333111111", "ابي ادخل التطبيق وما عرفت شلون")), ENV, { fetch: w.f, ai });
  assert.equal(ai.calls.length, 1, "a longer question goes to the assistant as usual");
  const h2 = await load(), w2 = world();
  await h2(hook(inbound("97333111111", "رمز دخول تطبيق مغسلة 997: 997-482913")), ENV, { fetch: w2.f, ai: fakeAI([]) });
  assert.match(w2.sent[0].text.body, /تم تأكيد دخولك[\s\S]*app\/\?t=/);
});

test("the system's ready-made messages sent from the shop phone (signed «فريق 997 Laundry 💙») do not silence the assistant", async () => {
  const handle = await load(), w = world(), ai = fakeAI([text("أبشر، الموظف بيطلع لك الحين 🙏")]);
  const echo = { entry: [{ changes: [{ field: "smb_message_echoes", value: { message_echoes: [{ from: "15556463423", to: "97333111111", id: "wamid.sys1", type: "text", text: { body: "بشارة حلوة يا Ali 🎉\nطلبك رقم #00007 جاهز\nفريق 997 Laundry 💙" } }] } }] }] };
  await handle(hook(echo), ENV, { fetch: w.f, ai });
  assert.notEqual((w.threads[0] || {}).mode, "human");
  await handle(hook(inbound("97333111111", "انا خارج المحل لستلم الطلب")), ENV, { fetch: w.f, ai });
  assert.equal(ai.calls.length, 1, "the assistant answers the customer");
  assert.match(w.sent[w.sent.length - 1].text.body, /الموظف بيطلع/);
});

test("🎉 offers: the live offer (and one starting soon) reach the assistant with dates, and the package line shows the bonus; ended, paused and far-off offers never do", async () => {
  const handle = await load(), w = world(), ai = fakeAI([text("هلا 🎉")]);
  const day = (n) => new Date(Date.now() + 3 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
  w.recs[0].data.offers = [
    { id: "a", title: "عرض العيد الوطني", titleEn: "National Day", kind: "bonus", value: 16, scope: "all", from: day(-1), to: day(3), details: "على الباقات المشتراة خلال فترة العرض", active: true },
    { id: "b", title: "عرض قديم", kind: "discount", value: 20, scope: "all", from: day(-30), to: day(-2), active: true },
    { id: "c", title: "عرض موقوف", kind: "bonus", value: 5, scope: "all", from: day(-1), to: day(5), active: false },
    { id: "d", title: "عرض رمضان", kind: "discount", value: 10, scope: "iron", from: day(5), to: day(20), active: true },
    { id: "e", title: "عرض بعيد", kind: "bonus", value: 9, scope: "all", from: day(40), to: day(50), active: true },
  ];
  await handle(hook(inbound("97333111111", "What offer u have ??")), ENV, { fetch: w.f, ai });
  const k = ai.calls[0].system[1].text;
  assert.match(k, /العروض الحالية/);
  assert.match(k, /«عرض العيد الوطني» \(National Day\): 16 قطعة مجاناً إضافية مع أي باقة غسيل وكوي أو كوي فقط — على الباقات المشتراة خلال فترة العرض — ساري الحين لين/);
  assert.match(k, /Package 50ps: .*🎉 الحين ضمن «عرض العيد الوطني»: \+16 قطعة مجاناً = 66 قطعة بنفس السعر/);
  assert.match(k, /«عرض رمضان»: خصم 10% على باقات الكوي فقط — يبدأ .* لم يبدأ بعد/);
  assert.doesNotMatch(k, /عرض موقوف|عرض بعيد/);
  assert.doesNotMatch(k.split("عروض انتهت")[0], /عرض قديم/, "an ended offer is never offered as current");
  assert.match(k, /عروض انتهت \(لا تعرضها.*«عرض قديم» انتهى/, "…but the assistant knows it ended, to answer customers who ask about it");
  assert.doesNotMatch(k, /B-spc/); // a private package never gets a public offer line
  assert.match(ai.calls[0].system[0].text, /العروض الحالية» عرض ساري أو قادم فاذكره أولاً/);
});

test("🎉 offers: with no offer set the assistant is told there is none (so it never invents one)", async () => {
  const handle = await load(), w = world(), ai = fakeAI([text("هلا")]);
  await handle(hook(inbound("97333111111", "عندكم عروض؟")), ENV, { fetch: w.f, ai });
  assert.match(ai.calls[0].system[1].text, /العروض الحالية: لا يوجد عرض خاص حالياً/);
});

test("click-to-WhatsApp ad: Meta's referral (Ad ID, click id) is saved once, even with the assistant switched off", async () => {
  const handle = await load(), w = world({ bot: { enabled: false } }), ai = fakeAI([text("x")]);
  const body = inbound("97333111111", "Hello! Can I get more info on this?", { referral: { source_type: "ad", source_id: "120252567696090455", source_url: "https://www.instagram.com/p/x", ctwa_clid: "ARAkLk", headline: "غسيل + كوي", body: "…", media_type: "image" } });
  await handle(hook(body), ENV, { fetch: w.f, ai }); await handle(hook(body), ENV, { fetch: w.f, ai });
  assert.equal(w.refs.length, 1);
  assert.deepEqual({ ...w.refs[0], wa_id: undefined }, { shop_id: SHOP, phone: "97333111111", wa_id: undefined, source_type: "ad", source_id: "120252567696090455", source_url: "https://www.instagram.com/p/x", ctwa_clid: "ARAkLk", headline: "غسيل + كوي", ad_code: null });
  assert.equal(ai.calls.length, 0, "assistant off: no AI reply"); assert.equal(w.sent.length, 0);
});

test("ad code in the first message (#AD-NAT16) is saved as a fallback; ordinary messages and order numbers save nothing", async () => {
  const handle = await load(), w = world(), ai = fakeAI([text("هلا")]);
  await handle(hook(inbound("97333222222", "مرحبا ابي العرض #ad-nat16")), ENV, { fetch: w.f, ai });
  await handle(hook(inbound("97333222222", "وين طلبي #00008")), ENV, { fetch: w.f, ai });
  await handle(hook(inbound("97333222222", "عندكم add on?")), ENV, { fetch: w.f, ai });
  assert.equal(w.refs.length, 1); assert.equal(w.refs[0].ad_code, "NAT16"); assert.equal(w.refs[0].source_id, null);
});

test("a failure saving the referral never stops the reply", async () => {
  const handle = await load(), w = world(), ai = fakeAI([text("هلا والله")]);
  const f = (url, opt) => (url.includes("/wa_referrals") ? Promise.resolve(new Response("{}", { status: 404 })) : w.f(url, opt));
  await handle(hook(inbound("97333111111", "هلا", { referral: { source_type: "ad", source_id: "1" } })), ENV, { fetch: f, ai });
  assert.equal(w.sent.length, 1);
});

// ---------- 📱 the customer app line under the assistant's replies ----------
test("app line: a known customer gets their personal app link under the reply — once per 12 h, not on every message", async () => {
  const handle = await load(), w = world();
  w.recs.find((r) => r.record_id === "c1").data.appKey = "Kx9_aBcDeFgHiJkLmNoPqR";
  w.recs.find((r) => r.record_id === "c1").data.appKeyAt = new Date().toISOString();
  const ai = fakeAI([text("هلا علي 👋 طلبك جاهز"), text("العفو 🌷")]);
  await handle(hook(inbound("97333111111", "طلبي جاهز؟")), ENV, { fetch: w.f, ai });
  await handle(hook(inbound("97333111111", "شكرا")), ENV, { fetch: w.f, ai });
  assert.match(w.sent[0].text.body, /^هلا علي 👋 طلبك جاهز\n\n📱 تابع طلباتك ونقاطك وباقتك.*من تطبيقنا.*\nhttps:\/\/997-laundry\.github\.io\/app\/\?k=Kx9_aBcDeFgHiJkLmNoPqR$/s);
  assert.equal(w.sent[1].text.body, "العفو 🌷", "no second app line within 12 hours");
  assert.ok(w.msgs.some((m) => m.dir === "out" && /\/app\/\?k=/.test(m.body)), "saved with the line (staff see what the customer got)");
});

test("app line: without a personal key the customer gets a signed one-tap link (7 days); English replies get English", async () => {
  const handle = await load(), w = world();
  await handle(hook(inbound("97333111111", "is my order ready?")), ENV, { fetch: w.f, ai: fakeAI([text("Yes, order #00007 is ready 👔")]) });
  const b = w.sent[0].text.body;
  assert.match(b, /\n\n📱 Track your orders, points & package.*in our app.*\nhttps:\/\/997-laundry\.github\.io\/app\/\?t=[\w-]+\.[\w-]+$/s);
  const body = JSON.parse(Buffer.from(b.match(/\?t=([\w-]+)\./)[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString());
  assert.equal(body.p, "97333111111");
  assert.ok(body.exp - Date.now() > 6.9 * 86400e3 && body.exp - Date.now() <= 7 * 86400e3, "valid 7 days");
});

test("app line: not for unknown numbers, not when the reply already has the app link, not on a hand-off", async () => {
  const handle = await load(), w = world();
  await handle(hook(inbound("97333999999", "كم سعر الثوب؟")), ENV, { fetch: w.f, ai: fakeAI([text("غسيل وكوي الثوب 0.500 د.ب")]) });
  assert.equal(w.sent[0].text.body, "غسيل وكوي الثوب 0.500 د.ب");
  const w2 = world();
  await handle(hook(inbound("97333111111", "وين التطبيق")), ENV, { fetch: w2.f, ai: fakeAI([text("التطبيق: https://997-laundry.github.io/app/")]) });
  assert.equal(w2.sent[0].text.body, "التطبيق: https://997-laundry.github.io/app/");
  const w3 = world();
  await handle(hook(inbound("97333111111", "ابي موظف")), ENV, { fetch: w3.f, ai: fakeAI([tool("request_human", { reason: "يبي موظف" }), text("حولتك للموظف 🙏")]) });
  assert.ok(!/\/app\//.test(w3.sent[0].text.body));
});

test("⚡ urgent pickup from WhatsApp is filed as urgent for staff", async () => {
  const handle = await load(), w = world();
  const ai = fakeAI([tool("request_pickup", { customer_name: "Ali", area: "الرفاع", address: "مجمع 901", day: "today", slot: "evening", deliver_back: true, urgent: true, notes: "" }), text("وصل طلبك المستعجل للمحل والموظف بيأكد الموعد")]);
  await handle(hook(inbound("97333111111", "ابي استلام مستعجل الحين")), ENV, { fetch: w.f, ai });
  const req = w.recs.find((r) => r.collection === "suspended_orders");
  assert.ok(req && req.data.urgent === true); assert.match(req.data.notes, /⚡ مستعجل/);
  assert.ok(ai.calls[0].tools.find((t) => t.name === "request_pickup").input_schema.properties.urgent);
});

// ---------- ads: PKG-style codes, no double welcome, customer source; offers ending today ----------
test("ad code: «PKG50-A» from the post is saved as the ad code (any case); plain text and order numbers save nothing", async () => {
  const handle = await load(), w = world(), ai = fakeAI([text("أبشر")]);
  await handle(hook(inbound("97333555555", "أبي باقة غسيل وكوي 50 قطعة – PKG50-A")), ENV, { fetch: w.f, ai });
  await handle(hook(inbound("97333666666", "ابي العرض pkg100")), ENV, { fetch: w.f, ai });
  await handle(hook(inbound("97333555555", "PKG وين طلبي #00008 APKG50")), ENV, { fetch: w.f, ai });
  assert.deepEqual(w.refs.map((r) => r.ad_code), ["PKG50-A", "PKG100"]);
});

test("first message from an ad: no second welcome and no language buttons (Meta already greeted)", async () => {
  const handle = await load(), w = world(), ai = fakeAI([text("باقة 50 قطعة بـ 16.900 د.ب 👌 تبينا نستلم اليوم؟")]);
  await handle(hook(inbound("97333555555", "أبي باقة غسيل وكوي 50 قطعة – PKG50-A")), ENV, { fetch: w.f, ai });
  assert.equal(w.buttons.length, 0, "no language buttons after Meta's welcome");
  assert.equal(w.sent.length, 1, "one reply only");
  const ctx = JSON.stringify(ai.calls[0].messages[ai.calls[0].messages.length - 1].content);
  assert.match(ctx, /جاء من إعلاننا.*لا ترحّب/);
  await handle(hook(inbound("97333777777", "Hi", { referral: { source_type: "ad", source_id: "120253077244010455" } })), ENV, { fetch: w.f, ai });
  assert.equal(w.buttons.length, 0, "Meta referral counts as an ad too");
  await handle(hook(inbound("97333888888", "هلا")), ENV, { fetch: w.f, ai });
  assert.equal(w.buttons.length, 0, "no language buttons for any new chat");
  assert.doesNotMatch(JSON.stringify(ai.calls[ai.calls.length - 1].messages), /جاء من إعلاننا/);
});

test("a new customer booked by the assistant after an ad gets the ad as their source in the customer file", async () => {
  const handle = await load(), w = world();
  const ai = fakeAI([text("أبشر 👌"), tool("request_pickup", { customer_name: "Noor", area: "الرفاع", address: "مجمع 905", day: "tomorrow", slot: "evening", deliver_back: true, urgent: false, notes: "" }), text("وصل طلبك للمحل")]);
  await handle(hook(inbound("97333555555", "أبي باقة غسيل وكوي 50 قطعة – PKG50-A")), ENV, { fetch: w.f, ai });
  await handle(hook(inbound("97333555555", "ايه ثبت")), ENV, { fetch: w.f, ai });
  const c = w.recs.find((r) => r.collection === "customers" && r.data.phone === "97333555555").data;
  assert.equal(c.adSource, "إعلان Meta – PKG50-A");
  assert.match(c.notes, /المصدر: إعلان Meta – PKG50-A/);
});

test("🎉 an offer whose last day is today is announced as ending today", async () => {
  const handle = await load(), w = world(), ai = fakeAI([text("هلا")]);
  const today = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
  w.recs[0].data.offers = [{ id: "a", title: "عرض العيد الوطني", kind: "bonus", value: 16, scope: "all", from: "2026-01-01", to: today, active: true }];
  await handle(hook(inbound("97333111111", "عندكم عروض؟")), ENV, { fetch: w.f, ai });
  assert.match(ai.calls[0].system[1].text, /«عرض العيد الوطني».*اليوم آخر يوم للعرض/);
});

test("🎁 gift package code sent by the customer: checked against the real codes, Claude is told what it gives, staff get a note, a pickup carries it", async () => {
  const handle = await load(), w = world();
  w.settings.discountCodes.push({ code: "GIFT15", type: "pkgbonus", bonus: 15, pkgIds: ["p50"], scope: "all", oncePerCustomer: true, active: true, autoWa: false },
    { code: "OLD10", type: "pkgbonus", bonus: 10, pkgIds: [], scope: "all", active: true, expiresAt: "2020-01-01", autoWa: false });
  const ai = fakeAI([text("مبروك 🎉 الكود صالح"), tool("request_pickup", { customer_name: "", area: "الرفاع", address: "بيت 1", day: "tomorrow", slot: "morning", deliver_back: true, urgent: false, notes: "" }), text("أبشر")]);
  await handle(hook(inbound("97333111111", "عندي كود gift15")), ENV, { fetch: w.f, ai });
  const ctx = JSON.stringify(ai.calls[0].messages[ai.calls[0].messages.length - 1].content);
  assert.match(ctx, /كود الهدية GIFT15 وهو كود صالح: \+15 قطعة/);
  assert.match(ctx, /Package 50ps \(50 قطعة.*تصير 65 قطعة\)/);
  assert.doesNotMatch(ctx, /B-spc/, "private packages never shown");
  assert.ok(w.msgs.some((m) => m.dir === "note" && /GIFT15 — صالح: \+15/.test(m.body)), "staff note");
  await handle(hook(inbound("97333111111", "ابي استلام بكرة الصبح")), ENV, { fetch: w.f, ai });
  const req = w.recs.find((r) => r.collection === "suspended_orders");
  assert.ok(req && /🎁 كود هدية GIFT15: \+15 قطعة/.test(req.data.notes), JSON.stringify(req && req.data));
  // already used by this customer / expired / unknown
  w.recs.push({ shop_id: SHOP, deleted: false, collection: "customer_packages", record_id: "cp1", data: { id: "cp1", customerId: "c1", bonusCode: "GIFT15" } });
  const ai2 = fakeAI([text("عذراً")]);
  await handle(hook(inbound("97333111111", "GIFT15")), ENV, { fetch: w.f, ai: ai2 });
  assert.match(JSON.stringify(ai2.calls[0].messages), /غير صالح \(استخدمه هذا العميل من قبل/);
  await handle(hook(inbound("97333222222", "old10")), ENV, { fetch: w.f, ai: ai2 });
  assert.match(JSON.stringify(ai2.calls[1].messages), /OLD10 لكنه غير صالح \(انتهت صلاحيته/);
  await handle(hook(inbound("97333222222", "وين طلبي ABC 00008")), ENV, { fetch: w.f, ai: ai2 });
  assert.doesNotMatch(JSON.stringify(ai2.calls[2].messages[ai2.calls[2].messages.length - 1]), /كود الهدية/);
});

test("⚡ gift code with WhatsApp activation: activated at once for anyone who sends it (even with the assistant off), claim saved, no duplicates", async () => {
  const handle = await load(), w = world();
  w.settings.waBot = { ...(w.settings.waBot || {}), enabled: false };
  w.settings.discountCodes.push({ code: "FREE15", type: "pkgbonus", bonus: 15, pkgIds: ["p50"], scope: "all", oncePerCustomer: true, active: true, autoWa: true, maxUses: 2 });
  const ai = fakeAI([text("x")]);
  // known customer with no package: claim kept for the next package
  await handle(hook(inbound("97333111111", "free15")), ENV, { fetch: w.f, ai });
  let claims = w.recs.filter((r) => r.collection === "gift_claims");
  assert.equal(claims.length, 1); assert.equal(claims[0].data.customerId, "c1"); assert.equal(claims[0].data.bonus, 15); assert.equal(claims[0].data.status, "new");
  const m1 = w.sent[w.sent.length - 1].text.body;
  assert.match(m1, /تم تفعيل الكود FREE15/); assert.match(m1, /15 قطعة مجاناً/); assert.match(m1, /50 قطعة ← \*تصير 65 قطعة\*/); assert.doesNotMatch(m1, /B-spc/);
  assert.match(m1, /توفّر 23%/); assert.match(m1, /Congrats! Code FREE15 is active/); assert.match(m1, /50 → \*65 pieces\*/); assert.match(m1, /رد علينا بعدد القطع/); assert.match(m1, /خط توصيلنا نوصل لك مجاناً/); assert.match(m1, /FREE when you.re on our route/); assert.doesNotMatch(m1, /2027|لين /);
  assert.equal(ai.calls.length, 0, "no AI needed");
  assert.ok(w.msgs.some((m) => m.dir === "note" && /FREE15 تفعّل/.test(m.body)));
  // sent again: not claimed twice
  await handle(hook(inbound("97333111111", "FREE15")), ENV, { fetch: w.f, ai });
  assert.equal(w.recs.filter((r) => r.collection === "gift_claims").length, 1);
  assert.match(w.sent[w.sent.length - 1].text.body, /مفعّل لك من قبل/);
  // a new number: customer created, running-package wording not used
  await handle(hook(inbound("97336000000", "عندي كود FREE15")), ENV, { fetch: w.f, ai });
  const nc = w.recs.find((r) => r.collection === "customers" && r.data.phone === "97336000000");
  assert.ok(nc, "new customer created");
  assert.equal(w.recs.filter((r) => r.collection === "gift_claims").length, 2);
  // max uses reached
  await handle(hook(inbound("97333222222", "FREE15")), ENV, { fetch: w.f, ai });
  assert.equal(w.recs.filter((r) => r.collection === "gift_claims").length, 2);
  assert.match(w.sent[w.sent.length - 1].text.body, /خلصت الكمية/);
  // customer with a running package that fits: told the pieces were added to it
  const w2 = world();
  w2.settings.discountCodes.push({ code: "FREE15", type: "pkgbonus", bonus: 15, pkgIds: [], scope: "all", active: true });
  w2.recs.push({ shop_id: SHOP, deleted: false, collection: "customer_packages", record_id: "cpA", data: { id: "cpA", customerId: "c1", defId: "p50", name: "Package 50ps", remainingPieces: 20, totalPieces: 50 } });
  await handle(hook(inbound("97333111111", "FREE15")), ENV, { fetch: w2.f, ai: fakeAI([text("x")]) });
  assert.match(w2.sent[w2.sent.length - 1].text.body, /على باقتك «Package 50ps» — رصيدك صار 35 قطعة/);
});

test("🔘 the template's fixed quick-reply button activates the code written in the campaign message it answers", async () => {
  const handle = await load(), w = world();
  w.settings.waBot = { ...(w.settings.waBot || {}), enabled: false };
  w.settings.discountCodes.push({ code: "GIFT25", type: "pkgbonus", bonus: 25, pkgIds: [], scope: "all", oncePerCustomer: true, active: true, autoWa: true });
  w.settings.discountCodes.push({ code: "FREE7", type: "pkgbonus", bonus: 7, pkgIds: [], scope: "all", oncePerCustomer: true, active: true, autoWa: true });
  w.msgs.push({ shop_id: SHOP, phone: "97333111111", dir: "out", who: "bot", body: "🎁 [gift_offer] Ali · 7 قطع مجانية مع الباقات · الكود FREE7", wa_id: "wamid.tplFREE7" });
  w.msgs.push({ shop_id: SHOP, phone: "97333111111", dir: "out", who: "bot", body: "🎁 [gift_offer] Ali · الكود GIFT25", wa_id: "wamid.tplG25" });
  const ai = fakeAI([text("x")]);
  await handle(hook(inbound("97333111111", "", { type: "button", text: undefined, button: { text: "GIFT25", payload: "GIFT25" }, context: { id: "wamid.tplFREE7" } })), ENV, { fetch: w.f, ai });
  let claims = w.recs.filter((r) => r.collection === "gift_claims");
  assert.equal(claims.length, 1); assert.equal(claims[0].data.code, "FREE7"); assert.equal(claims[0].data.bonus, 7);
  // the same button on the GIFT25 campaign stays GIFT25
  await handle(hook(inbound("97333111111", "", { type: "button", text: undefined, button: { text: "GIFT25", payload: "GIFT25" }, context: { id: "wamid.tplG25" } })), ENV, { fetch: w.f, ai });
  claims = w.recs.filter((r) => r.collection === "gift_claims");
  assert.equal(claims.length, 2); assert.equal(claims[1].data.code, "GIFT25");
});

test("🌐 a message written fully in English is answered in English, even when the chat history is Arabic", async () => {
  const handle = await load(), w = world(), ai = fakeAI([text("No problem at all!"), text("ok")]);
  await handle(hook(inbound("97333111111", "No need, sir. The code was activated by mistake.")), ENV, { fetch: w.f, ai });
  const last = ai.calls[0].messages[ai.calls[0].messages.length - 1];
  assert.match(last.content[0].text, /English only/);
  await handle(hook(inbound("97333111111", "ok thanks حبيبي")), ENV, { fetch: w.f, ai });
  const l2 = ai.calls[1].messages[ai.calls[1].messages.length - 1];
  assert.doesNotMatch(l2.content[0].text, /English only/);
});

test("🛒 package sale end to end: gift code claimed → «50» → booking with the real price, gift pieces, BenefitPay details; receipt photo noted; no second pickup", async () => {
  const handle = await load(), w = world();
  w.settings.benefitPay = { number: "39599902", name: "997 Laundry" };
  w.settings.discountCodes.push({ code: "GIFT25", type: "pkgbonus", bonus: 25, pkgIds: [], scope: "all", oncePerCustomer: true, active: true, autoWa: true });
  // the code is activated at once (no AI), then the customer answers «50»
  await handle(hook(inbound("97333111111", "GIFT25")), ENV, { fetch: w.f, ai: fakeAI([text("x")]) });
  const ai = fakeAI([
    (p) => { const ctx = JSON.stringify(p.messages[p.messages.length - 1].content); assert.match(ctx, /GIFT25 وهو صالح ومحفوظ باسمه: \+25/); assert.ok(p.tools.find((t) => t.name === "book_package")); assert.match(p.system[0].text, /بيع الباقة وحجزها/);
      return tool("book_package", { package_name: "package 50PS", customer_name: "", area: "الرفاع", address: "📍 موقعي: https://maps.google.com/?q=26.1,50.5", day: "tomorrow", slot: "evening", pay: "benefitpay", notes: "" }); },
    (p) => { const r = JSON.parse(p.messages[p.messages.length - 1].content[0].content);
      assert.equal(r.ok, true); assert.equal(r.pieces, 75); assert.equal(r.price, "16.900 د.ب"); assert.equal(r.payment.to_number, "39599902"); assert.equal(r.payment.amount, "16.900 د.ب");
      return text("تم ✅ وصل طلبك. حوّل 16.900 د.ب على BenefitPay وأرسل الإيصال هنا"); }]);
  await handle(hook(inbound("97333111111", "50")), ENV, { fetch: w.f, ai });
  const req = w.recs.find((r) => r.collection === "suspended_orders");
  assert.ok(req && req.data.kind === "pickup" && req.data.needsConfirm && req.data.drop === true);
  assert.deepEqual([req.data.pkgBuy.packageId, req.data.pkgBuy.pieces, req.data.pkgBuy.price, req.data.pkgBuy.giftCode, req.data.pkgBuy.pay], ["p50", 75, 16.9, "GIFT25", "benefitpay"]);
  assert.match(req.data.address, /maps\.google\.com/);
  assert.ok(w.msgs.some((m) => m.dir === "note" && /🛒 طلب اشتراك باقة «Package 50ps» — 75 قطعة/.test(m.body)), "staff alerted in the chat");
  assert.equal(w.threads[0].flag, "pickup"); assert.equal(w.threads[0].waiting, true);
  // receipt photo: thanked, staff told to check the money, no AI call
  const calls = ai.calls.length;
  await handle(hook(inbound("97333111111", "", { type: "image", image: { id: "img1" }, text: undefined })), ENV, { fetch: w.f, ai });
  assert.equal(ai.calls.length, calls);
  assert.match(w.sent[w.sent.length - 1].text.body, /وصلنا الإيصال/);
  assert.ok(w.msgs.some((m) => m.dir === "note" && /إيصال BenefitPay لباقة «Package 50ps» \(16\.900/.test(m.body)));
  // booking again: refused as a second pickup
  const ai2 = fakeAI([tool("book_package", { package_name: "Package 50ps", customer_name: "", area: "الرفاع", address: "مجمع 905", day: "tomorrow", slot: "morning", pay: "on_pickup", notes: "" }),
    (p) => { assert.match(p.messages[p.messages.length - 1].content[0].content, /already had an open pickup/); return text("طلبك موجود عندنا"); }]);
  await handle(hook(inbound("97333111111", "احجز لي مرة ثانية")), ENV, { fetch: w.f, ai: ai2 });
  assert.equal(w.recs.filter((r) => r.collection === "suspended_orders").length, 1);
  // private and unknown packages are never booked
  const ai3 = fakeAI([tool("book_package", { package_name: "B-spc", customer_name: "", area: "الرفاع", address: "x", day: "tomorrow", slot: "morning", pay: "on_pickup", notes: "" }),
    (p) => { const r = JSON.parse(p.messages[p.messages.length - 1].content[0].content); assert.equal(r.ok, false); assert.deepEqual(r.packages, ["Package 50ps"]); return text("أي باقة؟"); }]);
  await handle(hook(inbound("97333222222", "ابي الباقة الخاصة")), ENV, { fetch: w.f, ai: ai3 });
});

test("💳 BenefitPay link: with the Tap key saved, a package booking returns a one-tap pay link for that package; without it, the number as before", async () => {
  const handle = await load(), w = world();
  w.settings.benefitPay = { number: "39599902" };
  const PENV = { ...ENV, TAP_SECRET_KEY: "sk_test_abcdefghijklmnop" };
  const ai = fakeAI([
    (p) => { assert.match(p.system[1].text, /الدفع برابط BenefitPay: متوفر/); return tool("book_package", { package_name: "Package 50ps", customer_name: "مريم", area: "الرفاع", address: "مجمع 905", day: "tomorrow", slot: "evening", pay: "benefitpay", notes: "" }); },
    (p) => { const r = JSON.parse(p.messages[p.messages.length - 1].content[0].content);
      assert.equal(r.ok, true); assert.equal(r.payment.amount, "16.900 د.ب"); assert.equal(r.payment.to_number, undefined);
      assert.match(r.payment.pay_link, /^https:\/\/997-laundry\.github\.io\/app\/\?t=[\w-]+\.[\w-]+&buy=p50$/);
      return text(`ثبّتنا لك الباقة ✅ ادفع بضغطة 👇\n${r.payment.pay_link}`); }]);
  await handle(hook(inbound("97333444444", "ابي باقة 50 وادفع بنفت")), PENV, { fetch: w.f, ai });
  assert.match(w.sent[w.sent.length - 1].text.body, /app\/\?t=.+&buy=p50/);
  assert.ok(w.msgs.some((m) => m.dir === "note" && /أُرسل له رابط دفع BenefitPay/.test(m.body)), "staff told the link was sent");
  // a bad or missing key: payments stay off, the transfer number is used as before
  const ai2 = fakeAI([
    (p) => { assert.doesNotMatch(p.system[1].text, /الدفع برابط BenefitPay/); return tool("book_package", { package_name: "Package 50ps", customer_name: "نور", area: "الرفاع", address: "مجمع 906", day: "tomorrow", slot: "evening", pay: "benefitpay", notes: "" }); },
    (p) => { const r = JSON.parse(p.messages[p.messages.length - 1].content[0].content); assert.equal(r.payment.pay_link, undefined); assert.equal(r.payment.to_number, "39599902"); return text("حوّل على 39599902"); }]);
  await handle(hook(inbound("97333555555", "ابي باقة 50")), { ...ENV, TAP_SECRET_KEY: "oops" }, { fetch: w.f, ai: ai2 });
});

test("🎁 customer points at the Instagram gift offer without the code: activated at once; never «I don't see the offer»; booking adds the gift", async () => {
  const handle = await load(), w = world();
  w.settings.benefitPay = { number: "39599902" };
  w.settings.discountCodes.push({ code: "GIFT25", type: "pkgbonus", bonus: 25, pkgIds: [], scope: "all", oncePerCustomer: true, active: true, autoWa: true });
  // Instagram post link + «عرض ال ٢٥ قطعة»: no AI, the gift is claimed and the package list is sent
  const ai0 = fakeAI([text("x")]);
  await handle(hook(inbound("97339990000", "https://www.instagram.com/p/DhvvYORscyY/?hvrq=x\nعرض ال ٢٥ قطعة اضافة للباقة")), ENV, { fetch: w.f, ai: ai0 });
  assert.equal(ai0.calls.length, 0);
  assert.match(w.sent[w.sent.length - 1].text.body, /تم تفعيل الكود GIFT25|25 قطعة مجاناً/);
  assert.equal(w.recs.filter((r) => r.collection === "gift_claims").length, 1);
  // a plain «25 قطعة» question from another customer is caught too
  await handle(hook(inbound("97339990001", "ابي عرض 25 قطعة")), ENV, { fetch: w.f, ai: ai0 });
  assert.equal(w.recs.filter((r) => r.collection === "gift_claims").length, 2);
  // a customer who never mentions it: the AI sees the offer as live, and book_package adds the pieces + records the claim
  const ai = fakeAI([
    (p) => { assert.match(p.system[1].text, /هدية 25 قطعة مجاناً/); assert.match(p.system[0].text, /ما أشوف العرض/);
      return tool("book_package", { package_name: "Package 50ps", customer_name: "سارة", area: "الرفاع", address: "مجمع 905", day: "tomorrow", slot: "evening", pay: "on_pickup", notes: "" }); },
    (p) => { const r = JSON.parse(p.messages[p.messages.length - 1].content[0].content); assert.equal(r.pieces, 75); return text("تم"); }]);
  await handle(hook(inbound("97339990002", "ابي باقة الخمسين")), ENV, { fetch: w.f, ai });
  assert.equal(w.recs.filter((r) => r.collection === "gift_claims").length, 3);
});

test("🗓 delivery route: the assistant gets the weekly schedule; a booking on the area's route day is marked «on our route»", async () => {
  const handle = await load(), w = world();
  const nextWd = (wd) => { const d = new Date(Date.now() + 3 * 3600e3); d.setUTCDate(d.getUTCDate() + 1); while (d.getUTCDay() !== wd) d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
  const sun = nextWd(0);
  const ai = fakeAI([
    (p) => { assert.match(p.system[1].text, /جدول خط التوصيل/); assert.match(p.system[1].text, /- الأحد: مدينة عيسى، سند/); assert.match(p.system[1].text, /كل يوم: الرفاع/);
      return tool("request_pickup", { customer_name: "", area: "مدينه عيسى", address: "مجمع 808", day: sun, slot: "evening", deliver_back: true, urgent: false, notes: "" }); },
    () => text("وصل طلبك")]);
  await handle(hook(inbound("97333111111", "ابي استلام")), ENV, { fetch: w.f, ai });
  const req = w.recs.find((r) => r.collection === "suspended_orders");
  assert.equal(req.data.route, true); assert.match(req.data.notes, /على خط التوصيل/);
  // the owner's own schedule wins; a day off the route is not marked
  w.settings.deliveryRoutes = { daily: "", days: ["", "مدينة عيسى", "", "", "", "", ""], slot: "morning" };
  const ai2 = fakeAI([
    (p) => { assert.match(p.system[1].text, /- الإثنين: مدينة عيسى/); assert.doesNotMatch(p.system[1].text, /كل يوم:/);
      return tool("request_pickup", { customer_name: "Sara", area: "مدينة عيسى", address: "", day: sun, slot: "evening", deliver_back: false, urgent: false, notes: "" }); },
    () => text("تم")]);
  await handle(hook(inbound("97333444444", "ابي استلام")), ENV, { fetch: w.f, ai: ai2 });
  const req2 = w.recs.filter((r) => r.collection === "suspended_orders").find((r) => r.data.customerName === "Sara");
  assert.ok(req2 && !req2.data.route);
});

test("📦 package questions are answered by the rules: pieces are a balance; booking is done, never left as a message", async () => {
  const handle = await load(), w = world();
  const ai = fakeAI([(p) => { assert.match(p.system[0].text, /قطع الباقة رصيد/); assert.match(p.system[0].text, /ممنوع تستخدم leave_message أو request_human بدل الحجز/); return text("ok"); }]);
  await handle(hook(inbound("97333111111", "ال50 قطعة مرة وحدة ولا خلال الشهر؟")), ENV, { fetch: w.f, ai });
  assert.equal(ai.calls.length, 1);
});
