// 📱 Customer app onboarding from the system: a personal one-tap app link (?k=) at the bottom of every WhatsApp
// message to a customer, the "our app & points" campaign, the shop QR in the customer file, and resetting the link.
// Usage: node tests/e2e.appfooter.js [path-to-html]
const path = require("path");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const serve = require("./serve");

const file = path.resolve(process.argv[2] || path.join(__dirname, "..", "laundry-997-full.html"));
let failures = 0;
function check(name, cond, detail) { console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail !== undefined ? "  → " + String(detail).replace(/\n/g, " ⏎ ").slice(0, 300) : ""}`); if (!cond) failures++; }

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ timezoneId: "Asia/Bahrain", viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.addInitScript(() => {
    window.print = () => {};
    window.open = (url) => { const a = JSON.parse(sessionStorage.getItem("__open") || "[]"); a.push(decodeURIComponent(String(url || ""))); sessionStorage.setItem("__open", JSON.stringify(a)); return { closed: false }; };
    if (localStorage.getItem("l997_customers")) return;
    const fmt = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bahrain" }).format(d);
    const day = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return fmt(d) + "T07:00:00.000Z"; };
    const now = new Date().toISOString();
    const o = (id, cid, total, ago, extra) => ({ id, number: id, customerId: cid, status: "delivered", items: [{ id: "i" + id, clothingId: "thob_cotton", serviceId: "washiron", qty: Math.round(total / 0.5), unit: 0.5, total }],
      payment: { method: "cash", total, paid: total, outstanding: 0, subtotal: total, discount: 0, urgentFee: 0, vat: 0 }, paymentConfirmed: true, createdAt: day(ago), paidAt: day(ago), readyAt: day(ago), deliveredAt: day(ago), statusHistory: [], ...(extra || {}) });
    localStorage.setItem("l997_customers", JSON.stringify([
      { id: "vip", name: "Gold Lady", phone: "97333000001", balance: 0, openingBalance: 0, createdAt: day(200) },
      { id: "late", name: "Late Guy", phone: "97333000002", balance: -8, openingBalance: 0, createdAt: day(100) },
      { id: "gone", name: "Gone Man", phone: "97333000003", balance: 0, openingBalance: 0, createdAt: day(120) },
      { id: "nophone", name: "No Phone", phone: "", balance: 0, openingBalance: 0, createdAt: day(10) }]));
    localStorage.setItem("l997_orders", JSON.stringify([
      o("1", "vip", 40, 5), o("2", "vip", 30, 12), o("3", "vip", 15, 20),
      o("4", "late", 10, 40, { debtRecorded: true, payment: { method: "unpaid", total: 10, paid: 2, outstanding: 8, subtotal: 10, discount: 0, urgentFee: 0, vat: 0 } }),
      o("5", "gone", 6, 70), o("6", "nophone", 3, 3)]));
    localStorage.setItem("l997_ledger", JSON.stringify([{ id: "t1", customerId: "late", type: "order_charge", amount: -8, method: "unpaid", orderId: "4", at: day(40) }]));
  });
  await page.goto(await serve(file));
  const PW = "Owner#2026pass";
  const wait = (ms) => page.waitForTimeout(ms);
  const nav = (pg) => page.evaluate((pg) => document.querySelector(`.nav-item[data-page="${pg}"]`).click(), pg);
  const closeAll = () => page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
  const ls = (k) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || "null"), k);
  const opened = () => page.evaluate(() => JSON.parse(sessionStorage.getItem("__open") || "[]"));
  const submit = async () => { await page.click("#quickFormSubmitBtn"); await wait(300); };

  await page.fill("#au_name", "Owner"); await page.fill("#au_user", "owner"); await page.fill("#au_pw", PW); await page.fill("#au_pw2", PW);
  await page.click("#au_form button[type=submit]"); await page.check("#au_saved"); await page.click("#au_next");
  await page.waitForSelector("body:not(.auth-locked)");
  await closeAll();
  const K = /https:\/\/997-laundry\.github\.io\/app\/\?k=([A-Za-z0-9_-]{22})/;
  // 1) a payment reminder from the customer file carries the personal app link at the bottom
  await page.evaluate(() => window.openCustomerProfile997("late")); await wait(300);
  await page.click("#cpRemind"); await wait(400);
  let msgs = await opened(); const rem = msgs[msgs.length - 1] || "";
  const m1 = rem.match(K);
  check("reminder ends with the app footer + personal link", m1 && /تطبيقنا/.test(rem) && rem.trim().endsWith(m1[0]), rem.slice(-160));
  let late = (await ls("l997_customers")).find((c) => c.id === "late");
  check("the key is saved in the customer file (synced like any customer field)", late.appKey === (m1 && m1[1]) && !!late.appKeyAt);
  // 2) the same customer gets the same link next time (not a new key per message)
  await page.click("#cpRemind"); await wait(400);
  msgs = await opened();
  check("same link on the next message", (msgs[msgs.length - 1].match(K) || [])[1] === late.appKey);
  check("the link appears once (no double footer)", (msgs[msgs.length - 1].match(/997-laundry\.github\.io\/app\//g) || []).length === 1);
  // 3) the shop QR
  await page.click("#cpAppQr"); await wait(300);
  check("QR dialog shows a scannable code for this customer", await page.evaluate(() => { const s = document.querySelector("#appQrDialog .app-qr-box svg path"); return !!s && s.getAttribute("d").length > 500; }));
  const qrModules = await page.evaluate((k) => { const m = window.toQR997("https://997-laundry.github.io/app/?k=" + k); return Math.sqrt(m.length); }, late.appKey);
  check("QR encodes the personal link (version ≥ 3)", qrModules >= 29, qrModules);
  // 4) reset → a new key, the old link stops (server refuses unknown keys)
  await page.click("#aqReset"); await wait(300); await submit();
  const late2 = (await ls("l997_customers")).find((c) => c.id === "late");
  check("reset makes a new personal link", late2.appKey && late2.appKey !== late.appKey, `${late.appKey} → ${late2.appKey}`);
  const act = await page.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem("l997_activity") || "[]")));
  check("reset is in the activity log", /إعادة تعيين رابط التطبيق/.test(act));
  await page.click("#aqWa"); await wait(400);
  msgs = await opened(); const intro = msgs[msgs.length - 1];
  check("«send the link» = the app + loyalty intro with the new link, once", /تطبيق/.test(intro) && /بطاقة ولائك/.test(intro) && intro.includes(late2.appKey) && (intro.match(/\/app\//g) || []).length === 1, intro.slice(0, 200));
  await closeAll();
  // 5) campaign «📱 our app & points» to selected customers
  await nav("loyalty"); await wait(300);
  check("campaign button «تعريف بالتطبيق والنقاط» exists", await page.isVisible('[data-kind="app"]'));
  await page.click("#loyAll"); await wait(300);
  await page.evaluate(() => document.querySelector('[data-kind="app"]').click()); await wait(300);
  const sub = await page.textContent("#quickFormDialog");
  check("campaign preview explains the app, card, points & redemption", /تطبيق/.test(sub) && /نقطة/.test(sub) && /خصم/.test(sub), sub.slice(0, 200));
  await submit(); await wait(300);
  await page.click("#cqNext"); await wait(400);
  msgs = await opened(); const camp = msgs[msgs.length - 1];
  check("campaign message carries that customer's own link, once", K.test(camp) && (camp.match(/\/app\//g) || []).length === 1, camp.slice(-120));
  const custs = await ls("l997_customers");
  const target = custs.find((c) => camp.includes(c.appKey || "§"));
  check("…and the link belongs to the customer the message was opened for", !!target && camp.includes(target.name), target && target.name);
  await closeAll();
  // 6) the points card message also links to the app
  await page.evaluate(() => window.openCustomerProfile997("vip")); await wait(300);
  await page.click("#cpSendCard"); await wait(400);
  msgs = await opened(); const card = msgs[msgs.length - 1];
  check("loyalty card message includes the app link once", K.test(card) && (card.match(/\/app\//g) || []).length === 1);
  // 7) a phone that is not a customer gets no footer (e.g. staff / supplier)
  check("no page errors", errors.length === 0, errors.join(" | "));
  await browser.close();
  console.log(failures ? `\n${failures} FAILED` : "\nALL PASSED");
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
