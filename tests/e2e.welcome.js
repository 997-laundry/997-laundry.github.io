// 👋 Automatic WhatsApp welcome for every new customer (Settings → Operating → WhatsApp assistant): one message, Arabic then
// English — the laundry, the app with the customer's personal link, and points. Only customers registered after it is turned on.
// The server sends it once per phone (free text inside the 24-hour window, otherwise the approved template).
// Usage: node tests/e2e.welcome.js [path-to-html]
const path = require("path");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const serve = require("./serve");
const file = path.resolve(process.argv[2] || path.join(__dirname, "..", "laundry-997-full.html"));
let failures = 0;
function check(name, cond, detail) { console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail !== undefined ? "  → " + String(detail).replace(/\n/g, " ⏎ ").slice(0, 400) : ""}`); if (!cond) failures++; }
(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ timezoneId: "Asia/Bahrain", viewport: { width: 1280, height: 900 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.addInitScript(() => {
    if (localStorage.getItem("l997_customers")) return;
    localStorage.setItem("l997_customers", JSON.stringify([{ id: "old1", name: "Old Customer", phone: "97333770001", balance: 0, createdAt: "2026-01-01T10:00:00.000Z" }]));
  });
  await page.goto(await serve(file));
  const PW = "Owner#2026pass";
  const wait = (ms) => page.waitForTimeout(ms);
  const nav = (pg) => page.evaluate((pg) => document.querySelector(`.nav-item[data-page="${pg}"]`).click(), pg);
  const ls = (k) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || "null"), k);
  await page.fill("#au_name", "Owner"); await page.fill("#au_user", "owner"); await page.fill("#au_pw", PW); await page.fill("#au_pw2", PW);
  await page.click("#au_form button[type=submit]"); await page.check("#au_saved"); await page.click("#au_next");
  await page.waitForSelector("body:not(.auth-locked)");

  /* 1) turn it on (Settings → Operating) */
  await nav("settings"); await page.evaluate(() => document.querySelector('[data-settings-tab="operating"]').click()); await wait(200);
  check("settings show the welcome switch with the default template name", (await page.isVisible("#welcomeWaOn")) && (await page.inputValue("#welcomeWaTpl")) === "welcome_997");
  await page.check("#welcomeWaOn"); await page.click("#saveSettingsBtn"); await wait(300);
  const w = (await ls("l997_settings")).welcomeWa;
  check("saved: on, since now, template welcome_997", w && w.on === true && Date.now() - Date.parse(w.since) < 60e3 && w.template === "welcome_997", JSON.stringify(w));

  /* 2) a new customer */
  await nav("customers"); await wait(200);
  await page.click("#addCustomerBtn"); await page.fill("#customerName", "Fatima"); await page.fill("#customerPhone", "33771234"); await page.click("#saveCustomerBtn"); await wait(300);

  /* 3) the sweep sends to the new customer only (simulated cloud) */
  const run = (reply) => page.evaluate(async (reply) => {
    const C = window.L997Cloud, keep = { isLinked: C.isLinked, waBot: C.waBot }, calls = [];
    C.isLinked = () => true; C.waBot = async (p) => { calls.push(p); return reply; };
    try { await window.welcomeSweep997(); } finally { C.isLinked = keep.isLinked; C.waBot = keep.waBot; }
    return calls;
  }, reply);
  let calls = await run({ ok: true, via: "text" });
  check("one welcome sent — the new customer, not the old list", calls.length === 1 && calls[0].to === "97333771234" && calls[0].action === "welcome", JSON.stringify(calls.map((c) => c.to)));
  const t = calls[0] ? calls[0].text : "";
  check("text: Arabic welcome with the name, packages, points, the personal app link", /هلا والله Fatima/.test(t) && /مغسلة 997/.test(t) && /نقطة/.test(t) && /997-laundry\.github\.io\/app\/\?k=/.test(t), t);
  check("…then English in the same message, signed", /Welcome to the 997 Laundry family/.test(t) && t.indexOf("━━") > t.indexOf("هلا") && /The 997 Laundry team 💙$/.test(t), t.slice(-80));
  check("…with the template fallback: welcome_997 with the name", calls[0] && calls[0].template === "welcome_997" && calls[0].params[0] === "Fatima" && calls[0].lang === "ar");
  check("no empty-line clutter", !/\n\n\n/.test(t));
  const f = ((await ls("l997_customers")) || []).find((c) => c.name === "Fatima");
  check("customer marked as welcomed", f && f.welcomeAt && f.welcomeVia === "text", JSON.stringify(f && { at: f.welcomeAt, via: f.welcomeVia }));
  calls = await run({ ok: true, via: "text" });
  check("a second round sends nothing more", calls.length === 0);

  /* 4) template not approved yet → counted, retried later (not every round) */
  await page.click("#addCustomerBtn"); await page.fill("#customerName", "Noor"); await page.fill("#customerPhone", "33775678"); await page.click("#saveCustomerBtn"); await wait(300);
  calls = await run({ error: "send failed — (#132001) Template name does not exist", status: 502 });
  const n = ((await ls("l997_customers")) || []).find((c) => c.name === "Noor");
  check("refused → one try recorded, not welcomed", calls.length === 1 && n && n.welcomeTries === 1 && !n.welcomeAt, JSON.stringify(n && { tries: n.welcomeTries, err: n.welcomeError }));
  calls = await run({ ok: true, via: "template" });
  check("…not retried straight away (waits 12 hours)", calls.length === 0);
  calls = await run({ error: "offline" });
  check("offline → nothing counted", calls.length === 0);

  /* 5) status line */
  await nav("settings"); await page.evaluate(() => document.querySelector('[data-settings-tab="operating"]').click()); await wait(200);
  const st = await page.textContent("#welcomeWaStatus");
  check("settings status: sent 1 · 1 waiting for the template", /أُرسلت لـ 1/.test(st) && /1 بانتظار/.test(st), st);

  check("no page errors", errors.length === 0, errors.join(" | "));
  await browser.close();
  if (failures) { console.log(`\n${failures} FAILED`); process.exit(1); }
  console.log("\nALL WELCOME-MESSAGE CHECKS PASSED");
})().catch((e) => { console.error(e); process.exit(1); });
