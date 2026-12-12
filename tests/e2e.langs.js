// Language test: in English and Urdu, opens every page and every non-destructive button/window and fails if any
// interface text is still in Arabic (customer data and the typed confirmation word are allowed).
// Usage: node tests/e2e.langs.js [path-to-html]
const path = require("path");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const serve = require("./serve");
const file = path.resolve(process.argv[2] || path.join(__dirname, "..", "laundry-997-full.html"));
const PAGES = ["dashboard", "new-order", "orders", "customers", "balances", "reports", "finance", "inventory", "employees", "closures", "audit", "profile", "access", "settings", "whatsapp", "delivery", "loyalty", "security"];
const SKIP = /logout|خروج|حذف|delete|del-|void|reset|restore|استعادة|print|طباعة|export|تصدير|lock|تعطيل|disable|ألغ|cancel-order|cancelOrder|revert|langSelect/i;
const AR = /[؀-ۿ]/;
const URDU_ONLY = /[ٹڈڑںےۓھگکپچژی]/;
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ timezoneId: "Asia/Bahrain", viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.addInitScript(() => { window.open = () => ({ closed: false }); window.print = () => {}; HTMLAnchorElement.prototype.click = function () {}; });
  await require("./fixed-prices")(page);
  await page.addInitScript(() => { window.__trMiss = new Set(); });
  await page.goto(await serve(file));
  await page.fill("#au_name", "Owner"); await page.fill("#au_user", "owner"); await page.fill("#au_pw", "Owner#2026pass"); await page.fill("#au_pw2", "Owner#2026pass");
  await page.click("#au_form button[type=submit]"); await page.check("#au_saved"); await page.click("#au_next");
  await page.waitForSelector("body:not(.auth-locked)");
  const closeDialogs = () => page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
  for (const [nm, ph] of [["Jasim", "33001122"], ["Sara", "33001133"]]) {
    await closeDialogs();
    await page.evaluate(() => document.querySelector('.nav-item[data-page="new-order"]').click());
    await page.click("#posCustomerBarBtn"); await page.fill("#orderCustomerPhone", ph);
    await page.click("#newCustomerFromNoResultBtn"); await page.fill("#customerName", nm); await page.fill("#customerPhone", ph); await page.click("#saveCustomerBtn");
    await page.click('#posProductGrid [data-cloth="shirt"]'); await page.click('#posProductGrid [data-cloth="thob_cotton"]');
    await page.evaluate(() => document.getElementById("posSaveOrderMainBtn").click());
    await page.waitForTimeout(300); await page.click("#quickFormSubmitBtn").catch(() => {}); await page.waitForTimeout(200);
  }
  const found = new Map();
  const collect = async (where, lang) => {
    const txt = await page.evaluate(() => {
      const out = [];
      const roots = [...document.querySelectorAll("dialog[open]")];
      if (!roots.length) roots.push(document.querySelector(".page.active"), document.querySelector(".sidebar, nav, header"));
      roots.filter(Boolean).forEach((r) => {
        const w = document.createTreeWalker(r, NodeFilter.SHOW_TEXT);
        let n; while ((n = w.nextNode())) { const p = n.parentElement; if (!p || p.closest("input,textarea,script,style,[data-no-tr],select option:not(:checked)")) continue; if (!p.offsetParent && p.tagName !== "OPTION") continue; out.push(n.nodeValue); }
        r.querySelectorAll("[placeholder],[title]").forEach((e) => { if (e.offsetParent) out.push(e.getAttribute("placeholder") || "", e.getAttribute("title") || ""); });
      });
      return out.join("\n");
    });
    txt.split("\n").map((x) => x.replace(/\s+/g, " ").trim()).filter((x) => AR.test(x) && !(lang === "ur" && URDU_ONLY.test(x))).forEach((m) => { AR.lastIndex = 0; const k = lang + "|" + m; if (!found.has(k)) found.set(k, where); });
    AR.lastIndex = 0;
  };
  for (const lang of ["en", "ur"]) {
    await closeDialogs();
    await page.selectOption("#langSelectTop", lang); await page.waitForTimeout(300);
    for (const pg of PAGES) {
      await closeDialogs();
      const ok = await page.evaluate((pg) => { const n = document.querySelector(`.nav-item[data-page="${pg}"]`); if (!n) return false; n.click(); return true; }, pg);
      if (!ok) continue;
      await page.waitForTimeout(150);
      await collect(pg, lang);
      const ids = await page.evaluate((skipSrc) => {
        const skip = new RegExp(skipSrc, "i"); const root = document.querySelector(".page.active"); if (!root) return [];
        return [...root.querySelectorAll("button, [data-tab], .tab")].filter((b) => b.offsetParent !== null && !b.disabled)
          .filter((b) => !skip.test((b.id || "") + " " + (b.className || "") + " " + Object.keys(b.dataset).join(" ") + " " + (b.textContent || "")))
          .slice(0, 60).map((b, i) => { b.setAttribute("data-ls", String(i)); return [String(i), (b.textContent || b.id).trim().slice(0, 30)]; });
      }, SKIP.source);
      for (const [i, label] of ids) {
        const sel = `.page.active [data-ls="${i}"]`;
        if (!(await page.isVisible(sel).catch(() => false))) continue;
        await page.click(sel, { timeout: 1500 }).catch(() => {});
        await page.waitForTimeout(120);
        await collect(`${pg} → ${label}`, lang);
        await closeDialogs();
      }
    }
  }
  const miss = await page.evaluate(() => [...window.__trMiss]);
  require("fs").writeFileSync(process.env.MISS_OUT || "/dev/null", JSON.stringify(miss, null, 1));
  await browser.close();
  // allowed: shop data seeded by the test (discount-code notes), Urdu words that look Arabic, the confirmation word «رفع»
  const OK = /بواسطة|دسمبر|نومبر|ستمبر|\d+ دن$|^(عام لباس|بلاؤز|فون نمبر|فروخت|صارف|لباس|🌸 خوشبو)$|نواف|بدور|الأهل|أهل بيتي|الربع|دانة|يدتي|«رفع»|: رفع$|^(آج|سب|حساس|عام|نقد|عمل|مواد|ختم|قدر|وقت|ملازم|\+ ملازم|قطعات|حالت|اقدامات|فون|اردو|العربية|منسوخ|مقروض)$|[ٹڈڑںےۓھگکپچژیہ]/;
  const rows = [...found.entries()].filter(([k]) => !OK.test(k.slice(3))).map(([k, w]) => `${k}\t@ ${w}`);
  rows.forEach((r) => console.log("FAIL  still in Arabic: " + r));
  console.log(rows.length ? `\n${rows.length} text(s) not translated` : "\nALL LANGUAGE CHECKS PASSED — no Arabic left in English or Urdu");
  process.exit(rows.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
