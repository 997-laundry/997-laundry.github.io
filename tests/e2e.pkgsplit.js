// Package customers who also want paid work: an iron-only package customer brings wash & iron clothes,
// or urgent clothes outside the package. The cart has «From package / Paid» mode, per-line switch,
// and can save the package part and the paid part as two separate orders (own number, receipt, ready time).
// Usage: node tests/e2e.pkgsplit.js [path-to-html]
const path = require("path");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const serve = require("./serve");

const file = path.resolve(process.argv[2] || path.join(__dirname, "..", "laundry-997-full.html"));
let failures = 0;
function check(name, cond, detail) {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail !== undefined ? "  → " + String(detail).slice(0, 300) : ""}`);
  if (!cond) failures++;
}

(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ timezoneId: "Asia/Bahrain", viewport: { width: 1280, height: 900 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.addInitScript(() => {
    window.print = () => {}; window.open = () => ({ closed: false });
    if (localStorage.getItem("l997_customers")) return;
    const now = new Date().toISOString();
    localStorage.setItem("l997_customers", JSON.stringify([{ id: "c2", name: "Iron Cust", phone: "97333990022", balance: 0, createdAt: now }]));
    localStorage.setItem("l997_customer_packages", JSON.stringify([
      { id: "cp2", customerId: "c2", defId: "pd_ir", name: "باقة كوي 50", serviceType: "iron", garments: [], totalPieces: 50, remainingPieces: 50, price: 8.5, purchasedAt: now }]));
  });
  await page.goto(await serve(file));
  const PW = "Owner#2026pass";
  const wait = (ms) => page.waitForTimeout(ms);
  const nav = (pg) => page.evaluate((pg) => document.querySelector(`.nav-item[data-page="${pg}"]`).click(), pg);
  const closeAll = () => page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
  const ls = (k) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || "null"), k);
  const tap = (id) => page.click(`#posProductGrid [data-cloth="${id}"]`);
  const rows = () => page.evaluate(() => [...document.querySelectorAll("#orderItemsBody .pos-cart-row")].map((r) => r.textContent.replace(/\s+/g, " ")));
  const pick = async (phone) => { await closeAll(); await nav("new-order"); await page.click("#posCustomerBarBtn"); await page.fill("#orderCustomerPhone", phone); await wait(200); await page.click("#customerResults [data-pick]"); await wait(150); };
  const save = async () => { await page.click("#posSaveOrderMainBtn"); await wait(500); await page.waitForSelector("#quickFormCancelBtn", { state: "visible", timeout: 2000 }).catch(() => {}); if (await page.isVisible("#quickFormCancelBtn")) await page.click("#quickFormCancelBtn"); await closeAll(); return ls("l997_orders"); };

  await page.fill("#au_name", "Owner"); await page.fill("#au_user", "owner"); await page.fill("#au_pw", PW); await page.fill("#au_pw2", PW);
  await page.click("#au_form button[type=submit]"); await page.check("#au_saved"); await page.click("#au_next");
  await page.waitForSelector("body:not(.auth-locked)");

  await pick("33990022");
  check("cart shows the package bar with «From package / Paid» for a package customer", await page.isVisible('[data-pkg-mode="pkg"]') && await page.isVisible('[data-pkg-mode="paid"]'));
  await tap("thob_cotton"); await tap("thob_cotton");
  let r = await rows();
  check("default: thobes go into the iron package", r.length === 1 && /من الباقة \(/.test(r[0]), r.join(" | "));

  // switch to paid: wash & iron at the normal price
  await page.click('[data-pkg-mode="paid"]'); await wait(100);
  await tap("shirt"); await tap("shirt");
  r = await rows();
  const shirt = r.find((x) => /قميص/.test(x)) || "";
  check("«Paid» mode: new items are charged normally with the default service (wash & iron)", shirt && !/من الباقة \(/.test(shirt), r.join(" | "));
  check("mixed cart offers «save as 2 separate orders», ticked because «Paid» mode was used", await page.isChecked("#posSplitPkg"));
  // urgent on the paid line
  await page.click('#orderItemsBody .pos-cart-row:nth-child(2) [data-urgent-line]'); await wait(100);

  const before = (await ls("l997_orders") || []).length;
  const after = await save();
  const made = after.slice(0, after.length - before);
  const pkgO = made.find((o) => o.items.every((it) => it.fromPackageId)), paidO = made.find((o) => o.items.every((it) => !it.fromPackageId));
  check("saving creates 2 orders: one from the package, one paid", made.length === 2 && pkgO && paidO, made.map((o) => o.number).join(","));
  check("package order: 2 thobes from the package, nothing to pay", pkgO && pkgO.items[0].qty === 2 && pkgO.payment.total === 0);
  check("paid order: 2 shirts, urgent, with a price and a note linking to the package order", paidO && paidO.items[0].qty === 2 && paidO.payment.total > 0 && paidO.priority === "urgent" && new RegExp(pkgO.number).test(paidO.notes), paidO && JSON.stringify({ t: paidO.payment.total, p: paidO.priority, n: paidO.notes }));
  check("the two orders are linked and numbered differently", pkgO.linkedOrderId === paidO.id && paidO.linkedOrderId === pkgO.id && pkgO.number !== paidO.number);
  const cp = (await ls("l997_customer_packages")).find((p) => p.id === "cp2");
  check("package balance went down by 2 only (the paid shirts didn't touch it)", cp.remainingPieces === 48, cp.remainingPieces);

  // per-line switch: a package line → paid, then back
  await pick("33990022");
  await tap("thob_cotton");
  await page.click("[data-line-paid]"); await wait(100);
  r = await rows();
  check("«خارج الباقة» on a line turns it into a normal-priced line", r.length === 1 && !/من الباقة \(/.test(r[0]), r.join(" | "));
  await page.click("[data-line-pkg]"); await wait(100);
  r = await rows();
  check("«من الباقة» on a paid line moves it back into the package", r.length === 1 && /من الباقة \(/.test(r[0]), r.join(" | "));
  // mixed cart without «Paid» mode: one order by default (e.g. package ran out)
  await page.click("[data-line-paid]"); await wait(100); await tap("thob_cotton");
  check("mixed by line switch only: split is offered but not ticked by default", await page.isVisible("#posSplitPkg") && !(await page.isChecked("#posSplitPkg")));
  const b2 = (await ls("l997_orders")).length;
  const a2 = await save();
  check("…and saves as one order", a2.length - b2 === 1 && a2[0].items.length === 2);

  check("no JavaScript errors", errors.length === 0, errors.slice(0, 3).join(" | "));
  await browser.close();
  console.log(failures ? `\n${failures} check(s) FAILED` : "\nALL PACKAGE-SPLIT CHECKS PASSED");
  process.exit(failures ? 1 : 0);
})();
