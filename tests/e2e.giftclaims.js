// ⚡🎁 Gift codes activated on WhatsApp: the assistant saves a claim (gift_claims); the system adds the free pieces to the
// customer's running package automatically, or keeps them for the next package (pre-filled in «Sell package»). The owner can
// send a ready-made promo with the code to all customers (Loyalty & campaigns → «🎁 كود قطع مجانية»).
// Usage: node tests/e2e.giftclaims.js [path-to-html]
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
  const w80 = (await ls("l997_settings")).packageDefs.find((d) => d.serviceType === "washiron");

  /* 1) the code form: WhatsApp activation on by default */
  await pkgTab(); await page.click("#addPkgCodeBtn"); await page.waitForSelector("#qf_code");
  check("form has «⚡ التفعيل على واتساب» = yes by default", (await page.inputValue("#qf_autoWa")) === "yes");
  await page.fill("#qf_code", "free15"); await page.fill("#qf_bonus", "15"); await submit();
  await closeAll();
  const code = ((await ls("l997_settings")).discountCodes || []).find((c) => c.code === "FREE15");
  check("code saved with autoWa", code && code.autoWa === true, JSON.stringify(code));
  check("codes table says it activates on WhatsApp", /يتفعّل على واتساب/.test(await page.textContent("#discountCodesTable, body")));

  /* 2) claims arrive from the assistant (sync): Huda has a running package → pieces added; Mona has none → kept */
  const now = new Date().toISOString();
  await page.evaluate(({ w80id, now }) => {
    localStorage.setItem("l997_customer_packages", JSON.stringify([{ id: "cpH", customerId: "c1", defId: w80id, name: "غسيل وكوي 80", serviceType: "washiron", garments: [], totalPieces: 80, remainingPieces: 30, price: 25, purchasedAt: now }]));
    localStorage.setItem("l997_gift_claims", JSON.stringify([
      { id: "g1", code: "FREE15", bonus: 15, pkgIds: [], customerId: "c1", customerName: "Huda", status: "new", source: "whatsapp", createdAt: now },
      { id: "g2", code: "FREE15", bonus: 15, pkgIds: [], customerId: "c2", customerName: "Mona", status: "new", source: "whatsapp", createdAt: now }]));
    window.L997CloudHost.refresh();
  }, { w80id: w80.id, now });
  await wait(400);
  const cpH = (await ls("l997_customer_packages")).find((p) => p.id === "cpH");
  check("running package got +15 (30 → 45 left, 80 → 95 total)", cpH.remainingPieces === 45 && cpH.totalPieces === 95, JSON.stringify(cpH));
  let claims = await ls("l997_gift_claims");
  check("Huda's claim marked applied to her package", claims.find((g) => g.id === "g1").status === "applied" && claims.find((g) => g.id === "g1").packageId === "cpH");
  check("Mona's claim still waiting (no package)", claims.find((g) => g.id === "g2").status === "new");
  await page.evaluate(() => window.L997CloudHost.refresh()); await wait(300);
  check("applied only once (no double pieces on the next sync)", (await ls("l997_customer_packages")).find((p) => p.id === "cpH").remainingPieces === 45);
  check("activity log records it", (await page.evaluate(() => localStorage.getItem("l997_activity") || "")).includes("كود FREE15 (واتساب): +15"));

  /* 3) Mona buys a package: the code is pre-filled and the claim is consumed */
  await closeAll(); await page.evaluate(() => window.openCustomerProfile997("c2")); await wait(300);
  await page.evaluate(() => { const b = [...document.querySelectorAll("#customerProfileDialog button")].find((x) => /بيع باقة/.test(x.textContent)); b.click(); }); await wait(300);
  check("«Sell package» shows the WhatsApp code and pre-fills it", (await page.inputValue("#qf_giftCode")) === "FREE15" && /أرسله العميل على واتساب/.test(await page.textContent("#quickFormDialog")));
  await submit(); await wait(300);
  const cpM = (await ls("l997_customer_packages")).find((p) => p.customerId === "c2");
  check("Mona's package = 80 + 15", cpM && cpM.totalPieces === 95 && cpM.claimId === "g2", JSON.stringify(cpM));
  claims = await ls("l997_gift_claims");
  check("claim consumed", claims.find((g) => g.id === "g2").status === "applied");
  /* 3b) an older synced copy of the same claim (still «new») arrives after the sale: the pieces must not be added twice */
  await page.evaluate(() => {
    const cl = JSON.parse(localStorage.getItem("l997_gift_claims"));
    cl.find((g) => g.id === "g2").status = "new"; delete cl.find((g) => g.id === "g2").packageId;
    localStorage.setItem("l997_gift_claims", JSON.stringify(cl));
    window.L997CloudHost.refresh();
  });
  await wait(400);
  const cpM2 = (await ls("l997_customer_packages")).find((p) => p.customerId === "c2");
  check("stale claim copy after the sale: package stays 95 (no double gift)", cpM2.totalPieces === 95 && cpM2.remainingPieces === 95 && !(cpM2.giftClaims || []).length, JSON.stringify(cpM2));
  check("stale claim copy is marked applied to that package", (await ls("l997_gift_claims")).find((g) => g.id === "g2").status === "applied" && (await ls("l997_gift_claims")).find((g) => g.id === "g2").packageId === cpM2.id);

  /* 4) promo campaign with the code */
  await closeAll(); await nav("loyalty"); await wait(300);
  await page.evaluate(() => document.querySelector("#loyAll").click()); await wait(200);
  await page.evaluate(() => document.querySelector('[data-kind="gift"]').click()); await wait(300);
  const promo = (await page.textContent("#quickFormDialog")).replace(/\s+/g, " ");
  check("promo: free pieces + send the code on WhatsApp + one-tap link", /15 قطعة إضافية مجاناً/.test(promo) && /أرسل لنا الكود \*FREE15\*/.test(promo) && /wa\.me\/\d+\?text=FREE15/.test(promo), promo.slice(0, 400));
  check("promo: Arabic and English in the same message", /15 FREE extra pieces/.test(promo) && /send us the code \*FREE15\*/.test(promo) && promo.indexOf("هلا والله") < promo.indexOf("Hi "), promo.slice(0, 600));
  await submit(); await wait(200);
  await page.evaluate(() => document.querySelector("#cqNext").click()); await wait(200);
  const sent = await lastWa();
  check("sent promo ends with the shop signature (no app footer)", /The 997 Laundry team 💙\s*$/.test(sent) && !/github\.io\/app\//.test(sent), sent.slice(-200));
  /* 5) nobody selected: the gift campaign goes to every customer with a phone */
  await closeAll(); await nav("loyalty"); await wait(300);
  await page.evaluate(() => { const b = document.querySelector("#loyAll"); b.click(); }); await wait(200);
  const selCount = await page.evaluate(() => document.querySelectorAll("[data-loy-sel]:checked, .loy-row.sel").length);
  if (selCount) { await page.evaluate(() => document.querySelector("#loyAll").click()); await wait(200); }
  await page.evaluate(() => document.querySelector('[data-kind="gift"]').click()); await wait(300);
  const title = await page.textContent("#quickFormDialog h3, #quickFormDialog .modal-header");
  check("gift campaign with no selection = all customers", /— 3 /.test(title), title);
  /* 6) 📨 approved-template send: the template's number of values is found by itself (3 = no end date, 4 = with the date) */
  const tplRun = (needs) => page.evaluate(async (needs) => {
    const C = window.L997Cloud, calls = [];
    window.__keep = window.__keep || { isLinked: C.isLinked, waBot: C.waBot };
    C.isLinked = () => true;
    C.waBot = async (p) => { calls.push(p.params.length); return p.params.length === needs ? { ok: true } : { error: "send failed", detail: `(#132000) Number of parameters does not match the expected number of params` }; };
    window.__tplCalls = calls;
  }, needs);
  await tplRun(4);
  await submit(); await page.waitForSelector("#campaignDialog[open] #cqTpl");
  await page.evaluate(() => document.querySelector("#cqTpl").click()); await page.waitForSelector("#quickFormSubmitBtn", { state: "visible" });
  await submit(); await wait(1500);
  let tc = await page.evaluate(() => window.__tplCalls);
  check("template with the date (4 values): first try 3, then 4, and 4 for everyone after", JSON.stringify(tc) === JSON.stringify([3, 4, 4, 4]), JSON.stringify(tc));
  check("all 3 marked sent automatically", (await page.textContent("#campaignDialog")).split("✅").length - 1 >= 3, (await page.textContent("#campaignDialog")).slice(0, 200));
  await page.evaluate(() => document.querySelector("#cqClose").click()); await wait(200);
  await closeAll(); await nav("loyalty"); await wait(300);
  await tplRun(3);
  await page.evaluate(() => document.querySelector('[data-kind="gift"]').click()); await wait(300);
  await submit(); await page.waitForSelector("#campaignDialog[open] #cqTpl");
  await page.evaluate(() => document.querySelector("#cqTpl").click()); await page.waitForSelector("#quickFormSubmitBtn", { state: "visible" });
  await submit(); await wait(1500);
  tc = await page.evaluate(() => window.__tplCalls);
  check("edited template without the date (3 values): 3 for everyone, no retries", JSON.stringify(tc) === JSON.stringify([3, 3, 3]), JSON.stringify(tc));
  await page.evaluate(() => { const C = window.L997Cloud; C.isLinked = window.__keep.isLinked; C.waBot = window.__keep.waBot; });
  check("no page errors", errors.length === 0, errors.join(" | "));
  await browser.close();
  console.log(failures ? `\n${failures} FAILED` : "\nALL WHATSAPP GIFT-CODE CHECKS PASSED");
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
