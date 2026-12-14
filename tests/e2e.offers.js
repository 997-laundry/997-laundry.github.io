// 🎉 Offers: the owner sets an offer once (Settings → Packages → Offers) — it applies by itself to packages sold during its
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

  /* packages: wash & iron 50 = 16.900, iron-only 50 = 10.900 */
  const defPkg = async (name, svc, price) => {
    await pkgTab(); await page.click("#addPackageDefBtn"); await page.fill("#qf_name", name); await page.selectOption("#qf_serviceType", svc);
    await page.fill("#qf_pieceCount", "50"); await page.fill("#qf_price", price); await submit();
  };
  await defPkg("غسيل وكوي 50", "washiron", "16.9");
  await defPkg("كوي 50", "iron", "10.9");
  const defs = (await ls("l997_settings")).packageDefs;
  const wi = defs.find((d) => d.serviceType === "washiron"), ir = defs.find((d) => d.serviceType === "iron");

  /* 1) the offer: +16 free pieces with wash & iron packages, today → today+4 */
  await pkgTab();
  check("Offers panel is on the packages tab, empty at first", await page.isVisible("#addOfferBtn") && /لا توجد عروض/.test(await page.textContent("#offersBody")));
  await page.click("#addOfferBtn"); await page.fill("#qf_title", "عرض العيد الوطني"); await page.fill("#qf_titleEn", "National Day offer");
  await page.selectOption("#qf_kind", "bonus"); await page.fill("#qf_value", "16"); await page.selectOption("#qf_scope", "washiron");
  await submit();
  check("an offer without a last day is refused (so it never runs forever)", ((await ls("l997_settings")).offers || []).length === 0 && await page.isVisible("#quickFormSubmitBtn"));
  const to4 = await addDays(4);
  await page.fill("#qf_to", to4); await submit();
  const of1 = (await ls("l997_settings")).offers[0];
  check("offer saved with its dates and benefit", of1 && of1.kind === "bonus" && of1.value === 16 && of1.scope === "washiron" && of1.from === today && of1.to === to4 && of1.active === true, JSON.stringify(of1));
  const tb = await page.textContent("#offersBody");
  check("offers table: name, +16 free pieces, wash & iron packages, live", /عرض العيد الوطني/.test(tb) && /\+16 قطعة مجاناً/.test(tb) && /باقات الغسيل والكوي/.test(tb) && /🟢 ساري/.test(tb), tb.replace(/\s+/g, " "));
  check("adding the offer is in the activity log", JSON.stringify(await ls("l997_activity")).includes("إضافة عرض: عرض العيد الوطني"));

  /* 2) selling the covered package applies it by itself: 66 pieces, same price */
  const sell = async (cust, defId) => {
    await closeAll(); await page.evaluate((c) => window.openCustomerProfile997(c), cust); await wait(200);
    await page.click("#cpSellPkg"); await page.waitForSelector("#qf_defId"); await page.selectOption("#qf_defId", defId); await wait(100);
    const form = (await page.textContent("#quickFormDialog")).replace(/\s+/g, " ");
    await submit(); await page.waitForSelector("#quickFormSubmitBtn", { state: "visible" }).catch(() => {}); if (await page.isVisible("#quickFormSubmitBtn")) await submit();
    return { form, cp: (await ls("l997_customer_packages")).find((p) => p.customerId === cust), led: (await ls("l997_ledger")).find((l) => l.customerId === cust && l.type === "package_purchase") };
  };
  const s1 = await sell("c1", wi.id);
  check("sale form tells staff about the offer and shows 66 pieces", /🎉 عرض العيد الوطني/.test(s1.form) && /66 قطعة/.test(s1.form) && /يُطبّق تلقائياً/.test(s1.form), s1.form.slice(0, 300));
  check("sold package: 66 pieces (50 + 16), price unchanged, offer recorded", s1.cp.totalPieces === 66 && s1.cp.remainingPieces === 66 && s1.cp.price === 16.9 && s1.cp.offer && s1.cp.offer.bonusPieces === 16 && s1.cp.offer.title === "عرض العيد الوطني", JSON.stringify(s1.cp));
  check("ledger: 16.900 with the offer in the note", s1.led.price === 16.9 && /عرض العيد الوطني: \+16 قطعة مجاناً/.test(s1.led.note), JSON.stringify(s1.led));
  const m1 = await lastWa();
  check("customer's WhatsApp confirmation: 66 pieces (50 + 16 offer bonus) and the offer name", /عدد القطع: 66 \(50 \+ 16 هدية العرض 🎉\)/.test(m1) && /🎉 عرض العيد الوطني/.test(m1), m1);
  check("the sale is in the activity log with the offer", JSON.stringify(await ls("l997_activity")).includes("(66 قطعة، 16.900 د.ب) — 🎉 عرض العيد الوطني"));

  /* 3) a package the offer does not cover stays as it is */
  const s2 = await sell("c2", ir.id);
  check("iron-only package is not covered: 50 pieces, no offer", s2.cp.totalPieces === 50 && !s2.cp.offer && !/عرض/.test(s2.led.note), JSON.stringify(s2.cp));

  /* 4) change it to 20% off all packages */
  await pkgTab(); await page.click("#offersBody [data-edit-offer]"); await page.selectOption("#qf_kind", "discount"); await page.fill("#qf_value", "20"); await page.selectOption("#qf_scope", "all"); await submit();
  const s3 = await sell("c3", ir.id);
  check("20% off: iron 50 sold at 8.720 instead of 10.900, 50 pieces", s3.cp.price === 8.72 && s3.cp.totalPieces === 50 && s3.led.price === 8.72 && /خصم 20%/.test(s3.led.note), JSON.stringify([s3.cp.price, s3.led.price, s3.led.note]));

  /* 5) after its last day (or paused) it no longer applies — by itself */
  await page.evaluate((d) => { const s = JSON.parse(localStorage.getItem("l997_settings")); s.offers[0].from = d.f; s.offers[0].to = d.t; localStorage.setItem("l997_settings", JSON.stringify(s)); }, { f: await addDays(-10), t: await addDays(-1) });
  await page.reload(); await page.waitForTimeout(800);
  if (await page.isVisible("#lk_pw")) { await page.fill("#lk_pw", PW); await page.press("#lk_pw", "Enter"); await wait(500); }
  await page.waitForSelector("body:not(.auth-locked)").catch(() => {});
  await pkgTab();
  check("an ended offer shows as ended", /⏹ انتهى/.test(await page.textContent("#offersBody")));
  const s4 = await sell("c2", wi.id);
  const c2pkgs = (await ls("l997_customer_packages")).filter((p) => p.customerId === "c2");
  check("after the last day the package sells normally (50 pieces, 16.900)", c2pkgs.length === 2 && c2pkgs[0].totalPieces === 50 && c2pkgs[0].price === 16.9 && !c2pkgs[0].offer, JSON.stringify(c2pkgs[0]));

  /* 6) delete */
  await pkgTab(); await page.click("#offersBody [data-del-offer]"); await wait(150);
  await submit();
  check("offer deleted; sold packages keep theirs", ((await ls("l997_settings")).offers || []).length === 0 && (await ls("l997_customer_packages")).find((p) => p.customerId === "c1").totalPieces === 66);

  check("no JavaScript errors", errors.length === 0, errors.slice(0, 3).join(" | "));
  await browser.close();
  console.log(failures ? `\n${failures} check(s) FAILED` : "\nALL OFFERS CHECKS PASSED");
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
