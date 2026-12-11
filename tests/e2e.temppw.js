// A worker changes his temporary password on his own device. Workers can't edit employee records in the
// cloud, so the change is recorded in the (shared) audit log; the owner's device must then stop showing
// «temporary password» for him. An older change (before the latest reset) must not count.
// Usage: node tests/e2e.temppw.js [path-to-html]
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
  await page.goto(await serve(file));
  const PW = "Owner#2026pass";
  const ls = (k) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || "null"), k);
  await page.fill("#au_name", "Owner"); await page.fill("#au_user", "owner"); await page.fill("#au_pw", PW); await page.fill("#au_pw2", PW);
  await page.click("#au_form button[type=submit]"); await page.check("#au_saved"); await page.click("#au_next");
  await page.waitForSelector("body:not(.auth-locked)");

  // two workers on temporary passwords (reset at 16:13); Yaseen changed his at 17:39, Ali's change is older than his reset
  await page.evaluate(() => {
    const E = window.L997Enterprise.data.employees;
    E.push({ id: "w1", name: "Yaseen", username: "Yassen997", role: "worker", active: true, mustChange: true, passChangedAt: "2026-12-08T16:13:43.871Z" });
    E.push({ id: "w2", name: "Ali", username: "ali997", role: "worker", active: true, mustChange: true, passChangedAt: "2026-12-08T16:13:43.871Z" });
    localStorage.setItem("l997_employees", JSON.stringify(E));
    const A = JSON.parse(localStorage.getItem("l997_audit") || "[]");
    A.unshift({ id: "a1", action: "تغيير كلمة المرور (إلزامي بعد كلمة مؤقتة) — Yaseen", at: "2026-12-08T17:39:01.234Z", meta: {} });
    A.unshift({ id: "a2", action: "تغيير كلمة المرور (إلزامي بعد كلمة مؤقتة) — Ali", at: "2026-10-31T20:11:22.186Z", meta: {} });
    localStorage.setItem("l997_audit", JSON.stringify(A));
  });
  await page.evaluate(() => document.querySelector('.nav-item[data-page="access"]') && document.querySelector('.nav-item[data-page="access"]').click());
  await page.waitForTimeout(600);
  const E = await page.evaluate(() => window.L997Enterprise.data.employees.map((e) => ({ n: e.name, mc: !!e.mustChange })));
  const y = E.find((e) => e.n === "Yaseen"), a = E.find((e) => e.n === "Ali");
  check("owner device: Yaseen (changed after the reset) is no longer «temporary password»", y && y.mc === false, JSON.stringify(E));
  check("…Ali (change older than his reset) still must change", a && a.mc === true);
  const saved = (await ls("l997_employees")).find((e) => e.id === "w1");
  check("…and the fix is saved (so it syncs to every device)", saved && saved.mustChange === false && saved.passChangedAt === "2026-12-08T17:39:01.234Z", saved && JSON.stringify({ mc: saved.mustChange, at: saved.passChangedAt }));

  check("no JavaScript errors", errors.length === 0, errors.slice(0, 3).join(" | "));
  await browser.close();
  console.log(failures ? `\n${failures} check(s) FAILED` : "\nALL TEMP-PASSWORD CHECKS PASSED");
  process.exit(failures ? 1 : 0);
})();
