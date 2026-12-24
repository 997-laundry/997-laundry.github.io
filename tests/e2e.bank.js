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
    ]));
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
  check("no page errors", errors.length === 0, errors.join(" | "));
  await browser.close();
  console.log(failures ? `\n${failures} FAILED` : "\nALL BANK CHECKS PASSED");
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
