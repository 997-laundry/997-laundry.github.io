// ⚡ Urgent pickup & delivery: urgent requests (app / WhatsApp / staff) are marked and listed first on the delivery page,
// the confirmation message says it's urgent (hours & price), the linked order is urgent, and a campaign promotes it.
// Usage: node tests/e2e.urgent.js [path-to-html]
const path = require("path");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const serve = require("./serve");

const file = path.resolve(process.argv[2] || path.join(__dirname, "..", "laundry-997-full.html"));
let failures = 0;
function check(name, cond, detail) { console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail !== undefined ? "  → " + String(detail).replace(/\n/g, " ⏎ ").slice(0, 320) : ""}`); if (!cond) failures++; }

(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ timezoneId: "Asia/Bahrain", viewport: { width: 1280, height: 900 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.addInitScript(() => {
    window.print = () => {};
    window.open = (url) => { const a = JSON.parse(sessionStorage.getItem("__open") || "[]"); a.push(String(url || "")); sessionStorage.setItem("__open", JSON.stringify(a)); return { closed: false }; };
    if (localStorage.getItem("l997_customers")) return;
    const now = new Date().toISOString(), today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bahrain" }).format(new Date());
    localStorage.setItem("l997_customers", JSON.stringify([
      { id: "c_um", name: "Um Ahmed", phone: "97339692392", balance: 0, area: "الرفاع", address: "منزل 1043 طريق 2120 مجمع 921", createdAt: now },
      { id: "c_x", name: "Other Guy", phone: "97333220002", balance: 0, createdAt: now }]));
    localStorage.setItem("l997_suspended_orders", JSON.stringify([
      { id: "n1", kind: "pickup", source: "app", needsConfirm: true, customerId: "c_x", customerName: "Other Guy", address: "سند", date: today, slot: "morning", drop: true, notes: "", status: "new", items: [], extras: [], createdAt: now, suspendedAt: now, createdBy: "التطبيق" },
      { id: "wa1", kind: "pickup", urgent: true, source: "whatsapp", needsConfirm: true, customerId: "c_um", customerName: "Um Ahmed", address: "الرفاع — https://maps.google.com/?q=26.1301,50.5552", date: today, slot: "evening", drop: true, notes: "ثياب - العميلة تفضل الساعة 4 عصراً", status: "new", items: [], extras: [], createdAt: now, suspendedAt: now, createdBy: "WhatsApp" }]));
  });
  await page.goto(await serve(file));
  const PW = "Owner#2026pass";
  const wait = (ms) => page.waitForTimeout(ms);
  const nav = (pg) => page.evaluate((pg) => document.querySelector(`.nav-item[data-page="${pg}"]`).click(), pg);
  const closeAll = () => page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
  const ls = (k) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || "null"), k);
  const submit = async () => { await page.click("#quickFormSubmitBtn"); await wait(250); };
  const later = async () => { await page.waitForSelector("#quickFormCancelBtn", { state: "visible", timeout: 1500 }).catch(() => {}); if (await page.isVisible("#quickFormCancelBtn")) await page.click("#quickFormCancelBtn"); await wait(150); };
  const pick = async (phone) => { await page.click("#posCustomerBarBtn"); await page.fill("#orderCustomerPhone", phone); await wait(200); await page.click("#customerResults [data-pick]"); await wait(150); };
  const fresh = async () => { await closeAll(); await nav("new-order"); await wait(150); while (await page.$("#orderItemsBody [data-remove]")) { await page.click("#orderItemsBody [data-remove]"); await wait(40); } };
  const saveOrder = async () => { await page.click("#posSaveOrderMainBtn"); await wait(400); await later(); await closeAll(); return (await ls("l997_orders"))[0]; };
  const opened = () => page.evaluate(() => JSON.parse(sessionStorage.getItem("__open") || "[]"));

  await page.fill("#au_name", "Owner"); await page.fill("#au_user", "owner"); await page.fill("#au_pw", PW); await page.fill("#au_pw2", PW);
  await page.click("#au_form button[type=submit]"); await page.check("#au_saved"); await page.click("#au_next");
  await page.waitForSelector("body:not(.auth-locked)");
  await closeAll(); await nav("dashboard"); await wait(200);

  /* ⚡ urgent pickup from the app */
  await nav("delivery"); await wait(250);
  const cards = await page.$$eval(".dlv-card[data-card]", (els) => els.map((e) => e.dataset.card));
  check("⚡ the urgent request is marked and listed first", /⚡ مستعجل/.test(await page.textContent('[data-card="wa1"]')) && cards[0] === "wa1" && await page.$('[data-card="wa1"].is-urgent') !== null, cards.join(","));
  check("…the normal one has no urgent mark", !/⚡ مستعجل/.test(await page.textContent('[data-card="n1"]')));
  await page.click('[data-req-confirm="wa1"]'); await wait(300);
  if (await page.isVisible("#quickFormSubmitBtn")) await submit();
  await wait(500);
  const conf = (await opened()).map((u) => decodeURIComponent(u)).find((u) => /خدمة مستعجلة/.test(u)) || "";
  check("the confirmation message tells the customer it is urgent (hours & price) + the app line", /⚡ خدمة مستعجلة: جاهزة خلال \d+ ساعات/.test(conf) && /توصيل مستعجل/.test(conf) && /\/app\/\?k=/.test(conf), conf.slice(0, 160));
  await closeAll();
  /* the order made for that customer is urgent automatically */
  await fresh(); await pick("39692392"); await wait(300); await later();
  check("a new order linked to the urgent pickup is switched to urgent", await page.isChecked("#orderPriorityToggle"));
  await closeAll();
  /* staff can book an urgent pickup themselves */
  await nav("delivery"); await wait(200);
  await page.click("#newPickupBtn"); await page.waitForSelector("#qf_urgent");
  check("the staff pickup form offers ⚡ urgent with hours & price", /⚡ مستعجل — جاهزة خلال/.test(await page.textContent("#qf_urgent")));
  await closeAll();
  /* ⚡ campaign to promote urgent delivery */
  await nav("loyalty"); await wait(300);
  check("campaign button «توصيل مستعجل» exists", await page.isVisible('[data-kind="urgent"]'));
  await page.click("#loyAll"); await wait(300);
  await page.evaluate(() => document.querySelector('[data-kind="urgent"]').click()); await wait(300);
  const sub = await page.textContent("#quickFormDialog");
  check("campaign explains urgent pickup & delivery with hours and price", /للاستلام والتوصيل المستعجل/.test(sub) && /جاهزة خلال \d+ ساعات/.test(sub), sub.slice(0, 160));
  await submit(); await wait(300);
  await page.click("#cqNext"); await wait(400);
  const camp = decodeURIComponent((await opened()).slice(-1)[0] || "");
  check("…with the customer's own app link, once", (camp.match(/\/app\/\?k=/g) || []).length === 1, camp.slice(-100));
  check("no page errors", errors.length === 0, errors.join(" | "));
  await browser.close();
  console.log(failures ? `\n${failures} FAILED` : "\nALL PASSED");
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
