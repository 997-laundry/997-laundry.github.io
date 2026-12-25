// 🎯 Reports → «الباقة الأنسب للزبون»: monthly pieces from real orders, average list price per piece, the package that saves
// the most and can be used before it expires, package holders who will run out early, and a ready WhatsApp message.
// Usage: node tests/e2e.pkgfit.js [path-to-html]
const path = require("path");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const serve = require("./serve");
const file = path.resolve(process.argv[2] || path.join(__dirname, "..", "laundry-997-full.html"));
let failures = 0;
function check(name, cond, detail) { console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail !== undefined ? "  → " + String(detail).replace(/\n/g, " ⏎ ").slice(0, 300) : ""}`); if (!cond) failures++; }
(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ timezoneId: "Asia/Bahrain", viewport: { width: 1280, height: 900 } })).newPage();
  const errors = [], opened = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.exposeFunction("__opened", (u) => opened.push(u));
  await page.addInitScript(() => {
    window.open = (u) => { window.__opened(u); return { closed: false }; };
    if (localStorage.getItem("l997_customers")) return;
    const D = (d) => new Date(Date.now() - d * 864e5).toISOString();
    localStorage.setItem("l997_customers", JSON.stringify([
      { id: "c1", name: "Noor Ali", phone: "97333660001", balance: 0, createdAt: D(200) },
      { id: "c2", name: "Fatima", phone: "97333660002", balance: 0, createdAt: D(200) },
      { id: "c3", name: "Rare", phone: "97333660003", balance: 0, createdAt: D(200) },
    ]));
    const o = (id, cid, d, items, extra) => ({ id, number: id, customerId: cid, status: "delivered", createdAt: D(d), items, payment: { subtotal: 0, total: 0, paid: 0 }, ...(extra || {}) });
    const it = (c, s, q, u, pk) => ({ id: c + q + Math.random(), clothingId: c, serviceId: s, qty: q, unit: pk ? 0 : u, total: pk ? 0 : u * q, listUnit: u, ...(pk ? { fromPackageId: pk, packageName: "غسيل وكوي 50", pkgW: 1 } : {}) });
    const list = [];
    // c1: 30 thobes wash&iron every 30 days at 0.5 → 30 pcs/month, no package
    for (let d = 5; d < 90; d += 30) list.push(o("a" + d, "c1", d, [it("thob_cotton", "washiron", 30, 0.5)]));
    // c2: package holder using 40/month, 12 left, 50 days to go → runs out early
    for (let d = 5; d < 90; d += 30) list.push(o("b" + d, "c2", d, [it("thob_cotton", "washiron", 40, 0.5, "cp2")]));
    // c3: 3 shirts ironed once
    list.push(o("c", "c3", 10, [it("shirt", "iron", 3, 0.2)]));
    localStorage.setItem("l997_orders", JSON.stringify(list));
    localStorage.setItem("l997_customer_packages", JSON.stringify([{ id: "cp2", customerId: "c2", defId: "p50", name: "غسيل وكوي 50", totalPieces: 50, remainingPieces: 12, expiresAt: new Date(Date.now() + 50 * 864e5).toISOString().slice(0, 10), createdAt: D(10) }]));
    localStorage.setItem("l997_settings", JSON.stringify({ packageDefs: [
      { id: "p50", name: "غسيل وكوي 50", serviceType: "washiron", pieceCount: 50, price: 16.9, validDays: 60, dlvTrips: 4, garments: [] },
      { id: "p100", name: "غسيل وكوي 100", serviceType: "washiron", pieceCount: 100, price: 30, validDays: 90, dlvTrips: 8, garments: [] },
      { id: "px", name: "SECRET", serviceType: "washiron", pieceCount: 100, price: 5, validDays: 90, private: true, garments: [] },
      { id: "i50", name: "كوي 50", serviceType: "iron", pieceCount: 50, price: 8.5, validDays: 60, garments: [] },
    ], discountCodes: [{ code: "GIFT25", type: "pkgbonus", bonus: 25, active: true, pkgIds: ["p50", "p100"] }] }));
  });
  await page.goto(await serve(file));
  const PW = "Owner#2026pass", wait = (ms) => page.waitForTimeout(ms);
  await page.fill("#au_name", "Owner"); await page.fill("#au_user", "owner"); await page.fill("#au_pw", PW); await page.fill("#au_pw2", PW);
  await page.click("#au_form button[type=submit]"); await page.check("#au_saved"); await page.click("#au_next");
  await page.waitForSelector("body:not(.auth-locked)");
  await page.evaluate(() => window.showPage ? window.showPage("reports") : document.querySelector('[data-page="reports"]').click());
  await wait(300);
  await page.click('#reportTypeTabs [data-report="pkgfit"]'); await wait(300);
  const txt = await page.textContent("#reportContent");
  check("screen opens with the table", /الباقة الأنسب لكل زبون/.test(txt) && (await page.$$(".pkgfit-table tbody tr")).length === 3, txt.slice(0, 200));
  const row = async (n) => page.evaluate((n) => [...document.querySelectorAll(".pkgfit-table tbody tr")].map((r) => r.innerText).find((t) => t.includes(n)) || "", n);
  const r1 = await row("Noor Ali");
  check("regular customer: 30 pcs/month, 0.500 average", /\t30\t/.test(r1) && /0\.500/.test(r1), r1);
  check("best package for him is the one he can finish (gift included) with a saving", /غسيل وكوي 50/.test(r1) && /\+ 25/.test(r1) && /يوفّر لو اشترك/.test(r1), r1);
  check("private package is never offered", !/SECRET/.test(txt));
  const r2 = await row("Fatima");
  check("package holder who uses it fast → «runs out early»", /بتخلص قبل وقتها/.test(r2) && /باقي 12 قطعة/.test(r2), r2);
  const r3 = await row("Rare");
  check("low-usage customer is not pushed to a package he cannot finish", !/يوفّر لو اشترك/.test(r3), r3);
  await page.evaluate(() => [...document.querySelectorAll(".pkgfit-table tbody tr")].find((r) => r.innerText.includes("Noor Ali")).querySelector("[data-pkgfit-wa]").click()); await wait(300);
  const u = decodeURIComponent(opened[opened.length - 1] || "");
  check("📲 opens WhatsApp to that customer with the ready comparison", /phone=97333660001/.test(u) && /قطعة غسيل وكوي بالشهر/.test(u) && /توفّر تقريباً/.test(u), u.slice(0, 300));
  const log = await page.evaluate(() => JSON.parse(localStorage.getItem("l997_activity") || localStorage.getItem("l997_activity_log") || "[]"));
  check("sending is in the activity log", JSON.stringify(log).includes("عرض باقة مناسبة"), JSON.stringify(log).slice(0, 200));
  await page.selectOption("#pkgFitFilter", "upgrade"); await wait(200);
  check("filter shows only package holders running out", (await page.$$(".pkgfit-table tbody tr")).length === 1);
  check("no page errors", errors.length === 0, errors.join(" | "));
  await browser.close();
  console.log(failures ? `\n${failures} FAILURE(S)` : "\nALL PKG-FIT CHECKS PASSED");
  process.exit(failures ? 1 : 0);
})();
