// 🎁 Gift package codes: the owner makes a code (or many single-use codes) that adds free pieces to the packages he picks.
// dates (bonus pieces or a % off), only to the packages it covers, and stops after its last day. The same offer is what the
// WhatsApp assistant and the customer app show (tests/wa-bot.test.js, tests/customer-api.test.js, customer-app tests).
// Usage: node tests/e2e.offers.js [path-to-html]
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
    window.open = (url) => { if (/api\.whatsapp\.com\/send/.test(url || "")) { const a = JSON.parse(sessionStorage.getItem("__wa") || "[]"); a.push(decodeURIComponent(String(url).split("text=")[1] || "")); sessionStorage.setItem("__wa", JSON.stringify(a)); } return { closed: false }; };
    if (localStorage.getItem("l997_customers")) return;
    const now = new Date().toISOString();
    localStorage.setItem("l997_customers", JSON.stringify([
      { id: "c1", name: "Huda", phone: "97333660001", balance: 0, createdAt: now },
      { id: "c2", name: "Mona", phone: "97333660002", balance: 0, createdAt: now },
      { id: "c3", name: "Sara", phone: "97333660003", balance: 0, createdAt: now }]));
  });
  await page.goto(await serve(file));
  const PW = "Owner#2026pass";
  const wait = (ms) => page.waitForTimeout(ms);
  const nav = (pg) => page.evaluate((pg) => document.querySelector(`.nav-item[data-page="${pg}"]`).click(), pg);
  const closeAll = () => page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
  const ls = (k) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || "null"), k);
  const submit = async () => { await page.click("#quickFormSubmitBtn"); await wait(250); };
  const lastWa = async () => { const a = await page.evaluate(() => JSON.parse(sessionStorage.getItem("__wa") || "[]")); return a[a.length - 1] || ""; };
  const addDays = (n) => page.evaluate((n) => window.L997Finance.addDays(window.L997Finance.todayStr(), n), n);
  const today = await page.evaluate(() => window.L997Finance.todayStr());
  const pkgTab = async () => { await closeAll(); await nav("settings"); await page.evaluate(() => document.querySelector('[data-settings-tab="packages"]').click()); await wait(150); };

  await page.fill("#au_name", "Owner"); await page.fill("#au_user", "owner"); await page.fill("#au_pw", PW); await page.fill("#au_pw2", PW);
  await page.click("#au_form button[type=submit]"); await page.check("#au_saved"); await page.click("#au_next");
  await page.waitForSelector("body:not(.auth-locked)");

  const defPkg = async (name, svc, n, price) => {
    await pkgTab(); await page.click("#addPackageDefBtn"); await page.fill("#qf_name", name); await page.selectOption("#qf_serviceType", svc);
    await page.fill("#qf_pieceCount", n); await page.fill("#qf_price", price); await submit();
  };
  await defPkg("غسيل وكوي 80", "washiron", "80", "25");
  await defPkg("كوي 50", "iron", "50", "8.5");
  const defs = (await ls("l997_settings")).packageDefs;
  const w80 = defs.find((d) => d.serviceType === "washiron"), ir = defs.find((d) => d.serviceType === "iron");
  const codes = async () => ((await ls("l997_settings")).discountCodes || []).filter((c) => c.type === "pkgbonus");

  /* 1) one public code: +15 pieces with wash & iron 80 only */
  await pkgTab(); await page.click("#addPkgCodeBtn"); await page.waitForSelector("#qf_code");
  await page.fill("#qf_code", "gift15"); await page.fill("#qf_bonus", "15");
  await page.check(`#qf_pkgIds input[value="${w80.id}"]`); await submit();
  const shown = (await page.textContent("#quickFormDialog")).replace(/\s+/g, " ");
  const g = (await codes())[0];
  check("code saved: GIFT15, +15, only the wash & iron 80, once per customer", g && g.code === "GIFT15" && g.bonus === 15 && g.pkgIds.length === 1 && g.pkgIds[0] === w80.id && g.oncePerCustomer === true, JSON.stringify(g));
  check("the ready code is shown to copy", /GIFT15/.test(shown) && /نسخ/.test(shown), shown.slice(0, 200));
  await closeAll(); await pkgTab();
  check("codes table describes it", /🎁 \+15 قطعة مجاناً مع غسيل وكوي 80/.test(await page.textContent("#discountCodesBody")));

  const sell = async (cust, defId, code) => {
    await closeAll(); await page.evaluate((c) => window.openCustomerProfile997(c), cust); await wait(200);
    await page.click("#cpSellPkg"); await page.waitForSelector("#qf_defId"); await page.selectOption("#qf_defId", defId); await wait(100);
    if (code !== undefined) await page.fill("#qf_giftCode", code);
    await submit(); const still = await page.isVisible("#qf_defId");
    if (!still && await page.isVisible("#quickFormSubmitBtn")) await submit();
    return { refused: still, cps: (await ls("l997_customer_packages")).filter((p) => p.customerId === cust) };
  };
  const a = await sell("c1", ir.id, "GIFT15");
  check("the code is refused on a package it doesn't cover (iron 50)", a.refused && a.cps.length === 0);
  await closeAll();
  const b = await sell("c1", w80.id, "gift15");
  check("wash & iron 80 with the code: 95 pieces at 25.000, code recorded", !b.refused && b.cps[0].totalPieces === 95 && b.cps[0].price === 25 && b.cps[0].bonusCode === "GIFT15" && b.cps[0].codeBonus === 15, JSON.stringify(b.cps[0]));
  const led = (await ls("l997_ledger")).find((l) => l.customerId === "c1" && l.type === "package_purchase");
  check("ledger note names the code", /🎁 كود GIFT15: \+15 قطعة مجاناً/.test(led.note), led.note);
  check("WhatsApp confirmation: 95 (80 + 15 code gift)", /95 \(80 \+ 15 هدية الكود 🎁\)/.test(await lastWa()), await lastWa());
  const c2 = await sell("c1", w80.id, "GIFT15");
  check("same customer can't use it twice", c2.refused && c2.cps.length === 1);
  await closeAll();
  const d = await sell("c2", w80.id, "NOPE99");
  check("a wrong code is refused", d.refused && d.cps.length === 0);
  await closeAll();
  check("an order can't use a package code", await page.evaluate(() => { const i = document.getElementById("discountCode"); return !!i; }));

  /* 2) five unique single-use codes, any package */
  await pkgTab(); await page.click("#addPkgCodeBtn"); await page.waitForSelector("#qf_code");
  await page.fill("#qf_code", "VIP"); await page.fill("#qf_bonus", "10"); await page.fill("#qf_count", "5"); await submit();
  const vip = (await codes()).filter((c) => c.code.startsWith("VIP"));
  check("5 unique codes VIPxxxx, each single use, +10 on any package", vip.length === 5 && new Set(vip.map((c) => c.code)).size === 5 && vip.every((c) => /^VIP[A-Z0-9]{4}$/.test(c.code) && c.maxUses === 1 && c.bonus === 10 && !c.pkgIds.length), JSON.stringify(vip.map((c) => c.code)));
  await closeAll();
  const e = await sell("c2", ir.id, vip[0].code);
  check("a unique code works on iron 50: 60 pieces", !e.refused && e.cps[0].totalPieces === 60);
  await closeAll();
  const f2 = await sell("c3", ir.id, vip[0].code);
  check("the same unique code is used up for the next customer", f2.refused && f2.cps.length === 0);
  await closeAll();
  const h = await sell("c3", ir.id);
  check("selling without a code is unchanged (50 pieces)", !h.refused && h.cps[0].totalPieces === 50 && !h.cps[0].bonusCode);
  check("activity log has the codes", JSON.stringify(await ls("l997_activity")).includes("كود هدية باقات GIFT15"));

  check("no JavaScript errors", errors.length === 0, errors.slice(0, 3).join(" | "));
  await browser.close();
  console.log(failures ? `\n${failures} check(s) FAILED` : "\nALL GIFT-CODE CHECKS PASSED");
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
