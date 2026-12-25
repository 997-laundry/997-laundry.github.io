// 🧺📍 Pieces done + ready-to-deliver by area: the worker records how many pieces of an order are finished; when all are done
// the system offers to mark the order ready; ready delivery orders are grouped by area on the delivery page (filter + route),
// and the dashboard tells the owner "today: N ready to deliver in <area>".
// Usage: node tests/e2e.dlvareas.js [path-to-html]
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
    window.print = () => {}; window.open = () => ({ closed: false });
    if (localStorage.getItem("l997_customers")) return;
    const now = new Date().toISOString();
    localStorage.setItem("l997_customers", JSON.stringify([
      { id: "c1", name: "Huda", phone: "97333660001", area: "الرفاع الشرقي", balance: 0, createdAt: now },
      { id: "c2", name: "Mona", phone: "97333660002", area: "", balance: 0, createdAt: now },
      { id: "c3", name: "Sara", phone: "97333660003", area: "مدينة عيسى", balance: 0, createdAt: now },
      { id: "c4", name: "Ali", phone: "97333660004", area: "Riffa", balance: 0, createdAt: now }]));
    const ord = (id, n, cust, status, address, qty) => ({ id, number: n, customerId: cust, status, createdAt: now, items: [{ garmentId: "shirt", service: "iron", qty, price: 0.2, total: 0.2 * qty }], extras: [], payment: { total: 0.2 * qty, paid: 0.2 * qty, method: "cash" }, paymentConfirmed: true, statusHistory: [{ status: "received", at: now }].concat(status === "ready" ? [{ status: "ready", at: now }] : []), delivery: { pickup: false, drop: true, address, date: "", slot: "", dropStatus: "pending" } });
    localStorage.setItem("l997_orders", JSON.stringify([
      ord("o1", "0001", "c1", "ready", "الرفاع — مجمع 901", 10),
      ord("o2", "0002", "c2", "ready", "الرفاع الغربي، طريق 12", 6),
      ord("o3", "0003", "c3", "ready", "مدينة عيسى — بيت 4", 8),
      ord("o4", "0004", "c4", "received", "Riffa block 909", 12)]));
  });
  await page.goto(await serve(file));
  const PW = "Owner#2026pass";
  const wait = (ms) => page.waitForTimeout(ms);
  const nav = (pg) => page.evaluate((pg) => document.querySelector(`.nav-item[data-page="${pg}"]`).click(), pg);
  const ls = (k) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || "null"), k);
  await page.fill("#au_name", "Owner"); await page.fill("#au_user", "owner"); await page.fill("#au_pw", PW); await page.fill("#au_pw2", PW);
  await page.click("#au_form button[type=submit]"); await page.check("#au_saved"); await page.click("#au_next");
  await page.waitForSelector("body:not(.auth-locked)");

  /* 1) delivery page groups ready orders by area */
  await nav("delivery"); await wait(300);
  const areas = (await page.textContent(".dlv-areas")).replace(/\s+/g, " ");
  check("area panel: 2 ready in الرفاع (East/West/plain address merged)", /2 في الرفاع/.test(areas), areas);
  check("area panel: 1 ready in مدينة عيسى", /1 في مدينة عيسى/.test(areas), areas);
  check("area panel: being-cleaned order shown under الرفاع (English 'Riffa')", /قيد التجهيز[^]*الرفاع/.test(areas), areas);
  const chips = await page.$$eval(".dlv-area-chip", (b) => b.map((x) => x.textContent.replace(/\s+/g, " ").trim()));
  check("chips: All + 2 areas, busiest first", chips.length === 3 && /الرفاع/.test(chips[1]) && /16/.test(chips[1]), chips.join(" | "));
  await page.click('.dlv-area-chip[data-dlv-area="الرفاع"]'); await wait(200);
  const cards = await page.$$eval("[data-card]", (c) => c.map((x) => x.dataset.card));
  check("filter الرفاع shows its 2 orders only", cards.length === 2 && cards.includes("o1") && cards.includes("o2"), cards.join(","));
  check("area route button appears", !!(await page.$('.dlv-areas a.primary-btn')));

  /* 2) dashboard alert */
  await nav("dashboard"); await wait(400);
  const dash = (await page.textContent("body")).replace(/\s+/g, " ");
  check("dashboard: «جاهز للتوصيل اليوم: 2 في الرفاع · 1 في مدينة عيسى»", /جاهز للتوصيل اليوم: 2 في الرفاع · 1 في مدينة عيسى/.test(dash), (dash.match(/جاهز للتوصيل اليوم[^.]{0,60}/) || [""])[0]);

  /* 3) worker records pieces done on the received order */
  await nav("delivery"); await wait(300);
  await page.evaluate(() => { document.querySelector(".dlv-working").open = true; document.querySelector('[data-dlv-view="o4"]').click(); }); await wait(300);
  check("being-cleaned row shows area + pieces", /الرفاع/.test(await page.textContent('[data-dlv-view="o4"]')));
  check("order dialog has «تسجيل المنجز من القطع»", !!(await page.$("#orderProgressBtn")));
  await page.click("#orderProgressBtn"); await page.fill("#qf_done", "5"); await page.click("#quickFormSubmitBtn"); await wait(300);
  let o4 = (await ls("l997_orders")).find((o) => o.id === "o4");
  check("progress saved 5/12", o4.progress && o4.progress.done === 5 && o4.progress.total === 12, JSON.stringify(o4.progress));
  check("dialog shows 5 / 12", /5 \/ 12/.test(await page.textContent("#orderDialog")));
  /* 3b) 📦 part of the order is ready → a batch to deliver now (the rest follows) */
  await page.click("#orderProgressBtn"); await page.fill("#qf_done", "5"); await page.selectOption("#qf_batch", "yes"); await page.click("#quickFormSubmitBtn"); await wait(300);
  o4 = (await ls("l997_orders")).find((o) => o.id === "o4");
  check("batch saved: 5 pieces ready to deliver", o4.partReady && o4.partReady.pcs === 5 && o4.status === "received", JSON.stringify(o4.partReady));
  check("order dialog shows the ready batch", /دفعة جاهزة للتوصيل/.test(await page.textContent("#orderDialog")));
  await page.evaluate(() => document.getElementById("orderDialog").close()); await nav("delivery"); await wait(300);
  const bt = (await page.textContent(".dlv-batches").catch(() => "")).replace(/\s+/g, " ");
  check("delivery page lists the batch with pieces and address", /5 قطعة جاهزة/.test(bt) && /من 12/.test(bt) && /الرفاع|Riffa/i.test(bt), bt);
  check("delivery menu count includes the batch", /\d/.test(await page.textContent('.nav-item[data-page="delivery"] .nav-count')));
  await page.click('[data-part-done="o4"]'); await wait(200); await page.click("#quickFormSubmitBtn"); await wait(300);
  o4 = (await ls("l997_orders")).find((o) => o.id === "o4");
  check("batch delivered → recorded, order still in progress", !o4.partReady && o4.partDrops && o4.partDrops[0].pcs === 5 && o4.status === "received", JSON.stringify(o4.partDrops));
  check("batch panel gone after delivery", !(await page.$(".dlv-batches")));
  await page.evaluate(() => { document.querySelector(".dlv-working").open = true; document.querySelector('[data-dlv-view="o4"]').click(); }); await wait(300);
  check("order dialog shows «توصّل على دفعات 5 / 12»", /توصّل على دفعات[^]*5 \/ 12/.test(await page.textContent("#orderDialog")));
  await page.click("#orderProgressBtn"); await page.fill("#qf_done", "3"); await page.click("#quickFormSubmitBtn"); await wait(200);
  o4 = (await ls("l997_orders")).find((o) => o.id === "o4");
  check("pieces done can't go below what was already delivered", o4.progress.done === 5);
  await page.click("#quickFormCancelBtn").catch(() => {}); await wait(150);
  await page.click("#orderProgressBtn"); await page.fill("#qf_done", "13"); await page.click("#quickFormSubmitBtn"); await wait(200);
  o4 = (await ls("l997_orders")).find((o) => o.id === "o4");
  check("more than the order's pieces is refused", o4.progress.done === 5);
  await page.fill("#qf_done", "12"); await page.click("#quickFormSubmitBtn"); await wait(500);
  const conf = (await page.textContent("body")).replace(/\s+/g, " ");
  check("all done → asks to mark the order ready (with its delivery area)", /خلصت كل القطع \(12\)[^]*الرفاع/.test(conf), (conf.match(/خلصت كل القطع[^؟]*/) || [""])[0]);
  const log = await page.evaluate(() => Object.keys(localStorage).filter((k) => /activ/i.test(k)).map((k) => localStorage.getItem(k)).join(""));
  check("activity log records the progress", log.includes("المنجز من طلب #0004"));
  check("no page errors", errors.length === 0, errors.join(" | "));
  await browser.close();
  console.log(failures ? `\n${failures} FAILED` : "\nALL PIECES-DONE / AREA CHECKS PASSED");
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
