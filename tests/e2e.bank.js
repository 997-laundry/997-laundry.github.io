// 🏦 Bank statement: Al Salam Bank e-mails arrive as bank_tx (Edge Function bank-feed); Reports → «🏦 البنك» matches every
// transfer with its order / payment, lists what reached the bank without a record (and the reverse), and lets the owner
// classify money that left the account — an expense is added to Expenses automatically.
// Usage: node tests/e2e.bank.js [path-to-html]
const path = require("path");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const serve = require("./serve");
const file = path.resolve(process.argv[2] || path.join(__dirname, "..", "laundry-997-full.html"));
let failures = 0;
function check(name, cond, detail) { console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail !== undefined ? "  → " + String(detail).replace(/\n/g, " ⏎ ").slice(0, 300) : ""}`); if (!cond) failures++; }
(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ timezoneId: "Asia/Bahrain", viewport: { width: 1280, height: 900 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.addInitScript(() => {
    window.print = () => {};
    if (localStorage.getItem("l997_customers")) return;
    const H = (h) => new Date(Date.now() - h * 3600e3).toISOString();
    localStorage.setItem("l997_customers", JSON.stringify([{ id: "c1", name: "Huda", phone: "97333660001", balance: 0, createdAt: H(100) }]));
    const ord = (id, num, paid, h, ref) => ({ id, number: num, customerId: "c1", status: "delivered", items: [{ clothingId: "shirt", serviceId: "iron", qty: 1, unit: paid, total: paid }], payment: { subtotal: paid, total: paid, paid, method: "benefitpay", outstanding: 0, ...(ref ? { ref } : {}) }, paymentConfirmed: true, paidAt: H(h), createdAt: H(h + 1), statusHistory: [] });
    localStorage.setItem("l997_orders", JSON.stringify([
      ord("o1", "00001", 2.8, 30, "ABCO260000000001"), ord("o2", "00002", 0.56, 20), ord("o3", "00003", 1.4, 20), ord("o4", "00004", 3.5, 10),
      { id: "o0", number: "00010", customerId: "c1", status: "received", items: [{ clothingId: "shirt", serviceId: "iron", qty: 1, unit: 0, total: 0, fromPackageId: "pk_x" }], payment: { subtotal: 0, total: 0, paid: 0, method: "unpaid", outstanding: 0 }, paymentConfirmed: false, createdAt: H(3), statusHistory: [] },
      { id: "o9", number: "00009", customerId: "c1", status: "received", payLater: true, items: [{ clothingId: "shirt", serviceId: "iron", qty: 1, unit: 1.5, total: 1.5 }], payment: { subtotal: 1.5, total: 1.5, paid: 0, method: "unpaid", outstanding: 1.5 }, paymentConfirmed: false, createdAt: H(3), statusHistory: [] },
    ]));
    localStorage.setItem("l997_settings", JSON.stringify({ packageDefs: [{ id: "p50", name: "غسيل وكوي 50", serviceType: "washiron", pieceCount: 50, price: 16.9, validDays: 60, dlvTrips: 4, dlvPeriod: "total", garments: [] }] }));
    localStorage.setItem("l997_online_payments", JSON.stringify([
      { id: "pay_aaaaaaaaaaaaaaaaaaaaaaaa_ok", kind: "paid", payId: "pay_aaaaaaaaaaaaaaaaaaaaaaaa", customerId: "c1", target: "owed", amount: 2, ref: "BPREF1", method: "benefitpay", paidAt: H(2) },
      { id: "pay_cccccccccccccccccccccccc_ok", kind: "paid", payId: "pay_cccccccccccccccccccccccc", customerId: "c1", target: "order", orderId: "o9", orderNumber: "00009", amount: 1.5, ref: "BPREF3", method: "benefitpay", paidAt: H(1) },
      { id: "pay_tttttttttttttttttttttttt_ok", kind: "paid", payId: "pay_tttttttttttttttttttttttt", customerId: "c1", target: "owed", amount: 5, ref: "TEST1", method: "benefitpay", paidAt: H(2), test: true },
      { id: "pay_bbbbbbbbbbbbbbbbbbbbbbbb_ok", kind: "paid", payId: "pay_bbbbbbbbbbbbbbbbbbbbbbbb", customerId: "c1", target: "package", packageId: "p50", packageName: "غسيل وكوي 50", pieces: 55, amount: 16.9, ref: "BPREF2", method: "benefitpay", paidAt: H(1) },
    ]));
    // booked on WhatsApp with a gift code, then paid from the BenefitPay link
    localStorage.setItem("l997_suspended_orders", JSON.stringify([{ id: "rq1", kind: "pickup", source: "whatsapp", needsConfirm: false, customerId: "c1", customerName: "Huda", address: "Riffa", date: H(-24).slice(0, 10), slot: "evening", drop: true, status: "new", items: [], extras: [], createdAt: H(3), pkgBuy: { packageId: "p50", name: "غسيل وكوي 50", price: 16.9, pieces: 80, basePieces: 50, giftCode: "GIFT25", giftBonus: 25, pay: "benefitpay" } }]));
    localStorage.setItem("l997_gift_claims", JSON.stringify([{ id: "gc1", code: "GIFT25", bonus: 25, pkgIds: ["p50"], customerId: "c1", customerName: "Huda", status: "new", source: "whatsapp", createdAt: H(3) }]));
    localStorage.setItem("l997_bank_tx", JSON.stringify([
      { id: "als_1", dir: "in", amount: 2.8, account: "55220000", ref: "ABCO260000000001", at: H(29), balanceAfter: 10, source: "gmail" },
      { id: "als_2", dir: "in", amount: 1.96, account: "55220000", ref: "BP1", at: H(20), balanceAfter: 11.96, source: "gmail" },
      { id: "als_3", dir: "in", amount: 12.2, account: "55220000", ref: "BP2", at: H(8), balanceAfter: 24.16, source: "gmail" },
      { id: "als_4", dir: "out", amount: 14, account: "55220000", at: H(6), balanceAfter: 10.16, source: "gmail" },
      { id: "als_5", dir: "in", amount: 100, account: "88330101", at: H(5), balanceAfter: 100, source: "gmail" },
    ]));
  });
  await page.goto(await serve(file));
  const PW = "Owner#2026pass";
  const wait = (ms) => page.waitForTimeout(ms);
  const ls = (k) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || "null"), k);
  await page.fill("#au_name", "Owner"); await page.fill("#au_user", "owner"); await page.fill("#au_pw", PW); await page.fill("#au_pw2", PW);
  await page.click("#au_form button[type=submit]"); await page.check("#au_saved"); await page.click("#au_next");
  await page.waitForSelector("body:not(.auth-locked)");
  check("after sign-in the first page is «New order»", await page.evaluate(() => !!document.querySelector("#page-new-order.active")));
  // 💳 BenefitPay payments made in the customer app (verified by the server) are recorded once, automatically
  await wait(400);
  let led = await ls("l997_ledger") || [];
  const cr = led.find((t) => t.id === "olp_pay_aaaaaaaaaaaaaaaaaaaaaaaa"), pk = led.find((t) => t.id === "olp_pay_bbbbbbbbbbbbbbbbbbbbbbbb");
  check("online payment → credit in the customer's account", cr && cr.type === "credit" && cr.amount === 2 && cr.method === "benefitpay" && cr.online === true, JSON.stringify(cr));
  check("a trial payment (Tap test key) is never counted", !led.some((t) => t.id === "olp_pay_tttttttttttttttttttttttt"));
  check("customer balance went up by the payment", (await ls("l997_customers")).find((c) => c.id === "c1").balance === 2);
  const cps = (await ls("l997_customer_packages")) || [];
  check("online package purchase → package active with its pieces and expiry", pk && pk.type === "package_purchase" && pk.price === 16.9 && cps.some((p) => p.id === "olpk_pay_bbbbbbbbbbbbbbbbbbbbbbbb" && p.totalPieces === 80 && p.remainingPieces === 80 && p.expiresAt), JSON.stringify(cps));
  const rq = ((await ls("l997_suspended_orders")) || []).find((r) => r.id === "rq1"), gc = ((await ls("l997_gift_claims")) || [])[0];
  check("paid from the WhatsApp link → the booking's «sell the package» is marked done (never sold twice)", rq && rq.pkgBuy.soldPkgId === "olpk_pay_bbbbbbbbbbbbbbbbbbbbbbbb" && rq.pkgBuy.paidOnline === true, JSON.stringify(rq && rq.pkgBuy));
  check("the gift code waiting for the customer lands on the package just paid (55 + 25)", gc && gc.status === "applied" && gc.packageId === "olpk_pay_bbbbbbbbbbbbbbbbbbbbbbbb", JSON.stringify(gc));
  await page.reload(); await page.waitForSelector("body:not(.auth-locked)").catch(() => {}); await wait(500);
  if (await page.$("#au_user")) { await page.fill("#au_user", "owner"); await page.fill("#au_pw", PW); await page.press("#au_pw", "Enter"); await page.waitForSelector("body:not(.auth-locked)"); await wait(400); }
  led = await ls("l997_ledger") || [];
  const o9 = (await ls("l997_orders")).find((o) => o.id === "o9");
  check("order paid in advance online → marked paid by BenefitPay (nothing to collect at pickup)", o9.paymentConfirmed === true && o9.payment.method === "benefitpay" && o9.payment.paid === 1.5 && o9.payment.online === true, JSON.stringify(o9.payment));
  check("never recorded twice (reload / second device)", led.filter((t) => String(t.id).startsWith("olp_")).length === 2 && (await ls("l997_customers")).find((c) => c.id === "c1").balance === 2 && (await ls("l997_orders")).find((o) => o.id === "o9").payment.paid === 1.5);
  check("activity log names the online payment", (await page.evaluate(() => localStorage.getItem("l997_activity") || "")).includes("ببنفت باي من التطبيق"));
  // a package already paid at the sale: depositing the same price again is stopped with a warning (no double counting)
  await page.evaluate(() => document.querySelector('.nav-item[data-page="balances"]').click()); await wait(300);
  await page.click('[data-bact="dep"][data-id="c1"]'); await wait(250);
  await page.fill("#qf_amount", "16.900"); await page.click("#quickFormSubmitBtn"); await wait(300);
  check("deposit of a package price already paid at the sale → warned, not saved", (await page.isVisible("#quickFormSubmitBtn")) && /لا تودع سعر الباقة/.test(await page.textContent("#toast")) && (await ls("l997_customers")).find((c) => c.id === "c1").balance === 2, await page.textContent("#toast"));
  await page.click("#quickFormCancelBtn"); await wait(200);
  // an order fully covered by a package (total 0): typing the package price as «received» is stopped with a warning
  await page.evaluate(() => document.querySelector('.nav-item[data-page="orders"]').click()); await wait(300);
  await page.click('#ordersBody tr:has-text("#00010") [data-view]'); await wait(300);
  await page.click("#advanceStatusBtn"); await wait(250);
  await page.selectOption("#qf_method", "cash"); await page.fill("#qf_paid", "10.900"); await page.click("#quickFormSubmitBtn"); await wait(300);
  const o0 = (await ls("l997_orders")).find((o) => o.id === "o0");
  check("money typed on an order the package covers (total 0) → warned, not turned into credit", (await page.isVisible("#quickFormSubmitBtn")) && /مغطى بالباقة/.test(await page.textContent("#toast")) && o0.status === "received" && !((await ls("l997_ledger")) || []).some((t) => t.orderId === "o0"), await page.textContent("#toast"));
  await page.fill("#qf_paid", "0"); await page.click("#quickFormSubmitBtn"); await wait(300);
  check("…with 0 the order is made ready normally", (await ls("l997_orders")).find((o) => o.id === "o0").status === "ready");
  await page.evaluate(() => { document.querySelectorAll("dialog[open]").forEach((d) => d.close()); }); await wait(150);
  await page.evaluate(() => document.querySelector('.nav-item[data-page="reports"]').click()); await wait(200);
  await page.evaluate(() => document.querySelector('#reportTypeTabs [data-report="bank"]').click()); await wait(300);
  const txt = () => page.textContent("#reportContent");
  let t = await txt();
  check("bank tab opens", /كشف البنك/.test(t), t.slice(0, 120));
  check("laundry account picked automatically (salary account left out)", await page.isChecked('[data-bank-acct="55220000"]') && !(await page.isChecked('[data-bank-acct="88330101"]')));
  check("money in counts only the laundry account: 16.960", /داخل الحساب\s*16\.960/.test(t.replace(/\s+/g, " ")), t.replace(/\s+/g, " ").slice(0, 400));
  check("matched by reference and one transfer for two orders: 2 / 3", /مطابق مع النظام\s*2 \/ 3/.test(t.replace(/\s+/g, " ")));
  check("12.200 listed as arrived without a record", /وصل البنك وما له تسجيل في النظام \(1\)/.test(t));
  check("order #00004 (3.500) listed as recorded but not in the bank", /وما وصل البنك \(1\)[\s\S]*#00004/.test(t));
  // manual link: 12.200 → order #00004 (customer paid more / staff typed the wrong amount)
  await page.selectOption('[data-bank-link="als_3"]', "o:o4"); await wait(300);
  t = await txt();
  check("manual link moves it to matched", /وصل البنك وما له تسجيل في النظام \(0\)/.test(t) && /ربط يدوي/.test(t));
  check("link saved on the bank record", ((await ls("l997_bank_tx")).find((x) => x.id === "als_3").link || {}).keys[0] === "o:o4");
  // classify money out as an expense
  await page.selectOption('[data-bank-mark="als_4"]', "exp:supplies"); await wait(300);
  const exp = (await ls("l997_expenses") || []).find((e) => e.bankTxId === "als_4");
  check("expense created from the bank movement", exp && exp.amount === 14 && exp.catId === "supplies" && exp.method === "bank_transfer", JSON.stringify(exp));
  const mark = (await ls("l997_bank_tx")).find((x) => x.id === "als_4").mark;
  check("bank movement marked with the expense id", mark && mark.type === "expense" && mark.expenseId === exp.id);
  check("activity log records it", (await page.evaluate(() => localStorage.getItem("l997_activity") || "")).includes("مصروف من كشف البنك"));
  // undo: the expense is voided (kept for audit), the movement is unclassified again
  await page.click('[data-bank-unmark="als_4"]'); await wait(300);
  const exp2 = (await ls("l997_expenses")).find((e) => e.id === exp.id);
  check("changing the classification voids the old expense", exp2.voided === true);
  check("movement unclassified again", !(await ls("l997_bank_tx")).find((x) => x.id === "als_4").mark);
  await page.selectOption('[data-bank-mark="als_4"]', "mark:personal"); await wait(300);
  check("personal withdrawal mark", (await ls("l997_bank_tx")).find((x) => x.id === "als_4").mark.type === "personal" && /سحب شخصي للمالك/.test(await txt()));
  // owner chooses the laundry accounts by hand
  await page.check('[data-bank-acct="88330101"]'); await wait(300);
  check("account choice saved in settings", JSON.stringify(((await ls("l997_settings")).bankFeed || {}).accounts) === JSON.stringify(["55220000", "88330101"]));
  // the owner's own deposit (funding, not income) leaves the "arrived with no record" list
  await page.selectOption('[data-bank-link="als_5"]', "mark:owner_in"); await wait(300);
  t = (await txt()).replace(/\s+/g, " ");
  check("owner deposit marked", (await ls("l997_bank_tx")).find((x) => x.id === "als_5").mark.type === "owner_in");
  check("owner deposit shown apart, not as a missing payment", /وصل البنك وما له تسجيل في النظام \(0\)/.test(t) && /منها إيداعات المالك 100\.000/.test(t) && /إيداع من المالك/.test(t), t.slice(0, 600));
  await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true))); await page.click('[data-bank-unmark="als_5"]'); await wait(300);
  check("owner deposit can be undone", !(await ls("l997_bank_tx")).find((x) => x.id === "als_5").mark);
  check("no page errors", errors.length === 0, errors.join(" | "));
  await browser.close();
  console.log(failures ? `\n${failures} FAILED` : "\nALL BANK CHECKS PASSED");
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
