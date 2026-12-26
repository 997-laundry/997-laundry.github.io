// Browser test of the customer app's web build (dist/) with the customer-api mocked.
// Usage: npm run export:web && node tests/web.e2e.js [screenshots-dir]
const http = require("http"), fs = require("fs"), path = require("path");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const DIST = path.join(__dirname, "..", "dist"), SHOTS = process.argv[2] || "";
let failures = 0;
const check = (n, c, d) => { console.log(`${c ? "PASS" : "FAIL"}  ${n}${d !== undefined ? "  → " + String(d).slice(0, 200) : ""}`); if (!c) failures++; };
const TYPES = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".png": "image/png", ".ttf": "font/ttf", ".ico": "image/x-icon", ".json": "application/json" };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split("?")[0]);
  if (p.startsWith("/app")) p = p.slice(4) || "/";
  let f = path.join(DIST, p);
  if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, "index.html"); // SPA fallback (like 404.html on GitHub Pages)
  res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(res);
});

const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bahrain" }).format(new Date());
const ORDERS = [
  { id: "o1", number: "00055", status: "received", createdAt: new Date().toISOString(), readyAt: "", deliveredAt: "", urgent: false, pieces: 25, total: 0, owed: 0, paid: true, payLater: false, fromPackage: true, delivery: { pickup: true, drop: true, address: "الرفاع — مجمع 921", date: "", slot: "", status: "pending" }, receipt: "" },
  { id: "o2", number: "00048", status: "ready", createdAt: new Date().toISOString(), readyAt: "", deliveredAt: "", urgent: true, pieces: 6, total: 2.4, discount: 0.6, before: 3, paidSoFar: 0, owed: 2.4, payState: "due_now", paid: false, payLater: false, fromPackage: false, delivery: null, receipt: "https://997-laundry.github.io/r.html?t=x" },
  { id: "o4", number: "00056", status: "received", createdAt: new Date().toISOString(), readyAt: "", deliveredAt: "", urgent: false, pieces: 4, total: 1.6, owed: 1.6, payState: "in_progress", paid: false, payLater: false, fromPackage: false, delivery: null, receipt: "" },
  { id: "o3", number: "00031", status: "delivered", createdAt: "2026-11-01T10:00:00Z", readyAt: "", deliveredAt: "2026-11-03T10:00:00Z", urgent: false, pieces: 10, total: 5, owed: 0, paid: true, payLater: false, fromPackage: false, delivery: null, receipt: "" },
];
const calls = [];
function reply(body) {
  calls.push(body);
  switch (body.action) {
    case "catalog": return { shop: { nameAr: "مغسلة 997", nameEn: "997 Laundry", area: "الرفاع", address: "", phone: "97339599902", hours: "مفتوح 24 ساعة" },
      services: [{ id: "washiron", ar: "غسيل وكي", en: "Wash & Iron" }, { id: "iron", ar: "كي", en: "Iron" }, { id: "dryclean", ar: "تنظيف جاف", en: "Dry clean" }],
      items: [{ id: "thob_cotton", ar: "ثوب", en: "Thobe", cat: "", prices: { washiron: 0.5, iron: 0.2 } }, { id: "abaya_plain", ar: "عباية", en: "Abaya", cat: "", prices: { washiron: 1, iron: 0.5 } }, { id: "jacket", ar: "جاكيت", en: "Jacket", cat: "", prices: { washiron: 1, dryclean: 2 } }],
      packages: [{ id: "p1", name: "غسيل وكوي 50 قطعة", service: "washiron", pieces: 50, price: 16.9, perPiece: 0.338, validDays: 60, trips: 4, tripsPeriod: "total", bonus: "", itemsLimited: false, offer: { title: "عرض العيد الوطني", titleEn: "National Day offer", to: "2099-12-19", bonusPieces: 16, price: 16.9 } },
        { id: "p2", name: "غسيل وكوي 100 قطعة", service: "washiron", pieces: 100, price: 30, perPiece: 0.3, validDays: 90, trips: 8, tripsPeriod: "total", bonus: "لحاف مجاني", itemsLimited: false }],
      offers: [{ id: "of1", title: "عرض العيد الوطني", titleEn: "National Day offer", kind: "bonus", value: 16, scope: "all", from: "2026-12-15", to: "2099-12-19", details: "", live: true }],
      delivery: { on: true, fee: 0.5, pkgFree: 4, pkgFee: 0.5, freeOver: 0, slots: ["morning", "noon", "evening", "night"] }, urgent: { hours: 6, normalHours: 24, percent: 100, on: true } };
    case "login_start": return { code: "997-482913", nonce: "n", expiresAt: Date.now() + 600000, shopNumber: "97339599902", text: "رمز", link: "https://wa.me/97339599902?text=x" };
    case "login_check": return calls.filter((c) => c.action === "login_check").length >= 2 ? { ok: true, token: "tok", customer: { id: "c1", name: "أم أحمد", phone: "97339692392" } } : { ok: false, waiting: true };
    case "home": return { customer: { id: "c1", name: "أم أحمد", phone: "97339692392", area: "الرفاع", address: "منزل 1043 طريق 2120 مجمع 921", since: "2025-03-10T10:00:00Z" }, balance: -1, debt: 1, credit: 0,
      active: [ORDERS[0], ORDERS[1], ORDERS[3]], recent: [ORDERS[2]], owedTotal: 3.4, dueNow: 2.4, inProgress: 1.6,
      stats: { orders: 14, spent: 96.5, paid: 93.1, open: 2, ready: 1, delivered: 11, pieces: 212 },
      packages: [{ id: "cp1", name: "غسيل وكوي 50 قطعة", service: "washiron", total: 50, left: 25, used: 25, uses: [{ number: "00055", at: new Date().toISOString(), qty: 25 }], expiresAt: "2027-01-20", expired: false, trips: 4, tripsPeriod: "total", purchasedAt: "" }],
      requests: [], renew: body.token === "tok" ? "tok-renewed" : undefined, loyalty: { cardNo: "997-692392", points: 1240, value: 2, tier: "gold", tierAr: "ذهبي", tierEn: "Gold", commitment: 92, spent90: 70, next: { ar: "بلاتيني", en: "Platinum", need: 50 }, redeemPoints: 500, redeemValue: 1, perBD: 10,
        earned: 1500, redeemed: 260, toNextReward: 0, tierDiscount: 15, tiers: [{ id: "bronze", ar: "برونزي", en: "Bronze", min: 0, discount: 5 }, { id: "silver", ar: "فضي", en: "Silver", min: 20, discount: 10 }, { id: "gold", ar: "ذهبي", en: "Gold", min: 60, discount: 15 }, { id: "platinum", ar: "بلاتيني", en: "Platinum", min: 120, discount: 20 }] } };
    case "link_login": return body.t === "good.sig" ? { ok: true, token: "tokL", customer: { id: "c1", name: "أم أحمد", phone: "97339692392" } } : { __status: 410, error: "used" };
    case "key_login": return body.k === "MyOwnKey_0123456789ab" ? { ok: true, token: "tokK", customer: { id: "c1", name: "أم أحمد", phone: "97339692392" } } : { __status: 410, error: "expired" };
    case "orders": return { orders: ORDERS };
    case "order": return { order: { ...ORDERS.find((o) => o.id === body.id), items: [{ ar: "ثوب", en: "Thobe", serviceAr: "غسيل وكي", serviceEn: "Wash & Iron", qty: 4, total: 2, fromPackage: false, value: 2, urgent: true }, { ar: "غترة", en: "Ghutra", serviceAr: "كي", serviceEn: "Iron", qty: 2, total: 0, fromPackage: true, value: 0.6, urgent: false }], extras: [], subtotal: 2.4, discount: 0, urgentFee: 0, packageValue: 0.6, history: [{ status: "received", at: new Date().toISOString() }] } };
    case "book_pickup": case "request_delivery": case "feedback": return { ok: true };
    case "pay_info": return { on: true, methods: ["benefitpay"] };
    case "pay_start": return body.kind === "order" ? (body.orderId === "o2" ? { ok: true, id: "pay_0123456789abcdef0123456a", url: "https://checkout.tap.company/?token=O", amount: 1 } : { __status: 400, error: "bad order" }) : body.kind === "owed" ? { ok: true, id: "pay_0123456789abcdef01234567", url: "https://checkout.tap.company/?token=TEST", amount: 3.4 } : body.kind === "package" && body.packageId === "p1" ? { ok: true, id: "pay_0123456789abcdef0123456b", url: "https://checkout.tap.company/?token=PKG", amount: 16.9 } : { __status: 400, error: "bad" };
    case "pay_check": return body.id === "pay_0123456789abcdef01234567" ? { status: "paid", amount: 3.4, target: "owed" } : { __status: 404, error: "not found" };
    default: return { error: "unknown" };
  }
}

(async () => {
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}/app/`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SHOTS ? 2 : 1, locale: "ar-BH", timezoneId: "Asia/Bahrain" });
  const page = await ctx.newPage();
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  const opened = []; await page.exposeFunction("__opened", (u) => opened.push(u));
  await page.addInitScript(() => { window.open = (u) => { window.__opened(String(u)); return null; }; });
  await page.route(/functions\/v1\/customer-api/, async (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" } });
    const body = JSON.parse(route.request().postData() || "{}");
    if (!body.token && route.request().headers()["x-customer-token"]) body.token = route.request().headers()["x-customer-token"];
    const out = reply(body), status = (out && out.__status) || 200;
    await route.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(out) });
  });
  await page.route(/wa\.me|google\.com/, (r) => r.fulfill({ status: 200, body: "ok" }));
  const shot = async (n) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `app-${n}.png`) }); };
  const text = () => page.evaluate(() => document.body.innerText);
  const tap = (t) => page.getByText(t, { exact: false }).first().click();

  await page.goto(base); await page.waitForTimeout(1500);
  check("signed-out customers land on the WhatsApp sign-in screen (Arabic first)", /حياك الله في مغسلة 997/.test(await text()) && /الدخول عبر واتساب/.test(await text()));
  await shot("1-login");
  await tap("الدخول عبر واتساب"); await page.waitForTimeout(1200);
  check("…it shows the code while waiting for the WhatsApp message", /997-482913/.test(await text()));
  await page.waitForTimeout(6500);
  check("after the code arrives on WhatsApp the customer is signed in (home)", /هلا والله أم/.test(await text()), (await text()).slice(0, 120));
  check("order card: before discount 3.000, discount −0.600, final total, amount to pay", /قبل الخصم/.test(await text()) && /−0\.600/.test(await text()) && /الإجمالي النهائي/.test(await text()) && /المطلوب دفعه/.test(await text()));
  check("home shows the debt banner, active orders and the package", /عليك مبلغ متبقي/.test(await text()) && /#00055/.test(await text()) && /25/.test(await text()) && /قطعة متبقية/.test(await text()));
  check("home shows the shop's current offer", /🎉 عرض العيد الوطني/.test(await text()) && /\+16 قطعة مجاناً/.test(await text()));
  check("💳 loyalty card on home: tier, points, card number", /ذهبي/.test(await text()) && /1,240/.test(await text()) && /997-692392/.test(await text()));
  check("⭐ home explains how to collect points without a tap (shop rules) and leads to ordering", /كيف تجمع النقاط/.test(await text()) && /كل 1 د.ب تدفعه = 10 نقاط/.test(await text()) && /كل 500 نقطة = 1.000/.test(await text()) && /خصم لين 20%/.test(await text()) && /اطلب استلام من البيت/.test(await text()) && /اطلب الحين واجمع نقاط/.test(await text()));
  if (SHOTS) { await page.getByText("كيف تجمع النقاط").first().scrollIntoViewIfNeeded(); await shot("2a-points"); await page.mouse.wheel(0, -5000); await page.waitForTimeout(400); await shot("2b-top"); }
  check("👋 first-run welcome card explains the app", /أهلاً فيك في تطبيق مغسلة 997/.test(await text()));
  check("money card = the shop's figures: owed now 3.400 = on account 1.000 + ready to pay 2.400; in progress 1.600 to pay on pickup",
    /3\.400/.test(await text()) && /على الحساب/.test(await text()) && /طلبات جاهزة للدفع/.test(await text()) && /يُدفع عند الاستلام \(قيد التنظيف\)/.test(await text()) && /1\.600/.test(await text()));
  check("an order still being cleaned shows «to pay on pickup», not «to pay now»", /⏳ يُدفع عند الاستلام/.test(await text()));
  // 💳 BenefitPay: the button shows the server's amount; the gateway page returns to the app, which asks the server
  await page.route(/checkout\.tap\.company/, (r) => r.fulfill({ status: 200, contentType: "text/html", body: `<script>location.href = ${JSON.stringify(base)} + (${JSON.stringify(base)}.includes("?") ? "&" : "?") + "pay=pay_0123456789abcdef01234567";</script>` }));
  check("💳 pay-with-BenefitPay button for what is owed now (3.400), with the secure-payment note", /ادفع ببنفت باي · 3\.400/.test(await text()) && /بوابة دفع مرخّصة من مصرف البحرين المركزي/.test(await text()));
  await tap("ادفع ببنفت باي"); await page.waitForTimeout(3500);
  check("…the server sets the amount (the app sends only «owed»)", calls.some((c) => c.action === "pay_start" && c.kind === "owed" && c.amount === undefined));
  check("…back from BenefitPay: payment confirmed by the server and shown", /تم الدفع، شكراً لك/.test(await text()) && calls.some((c) => c.action === "pay_check"), (await text()).slice(0, 160));
  check("…the payment id is removed from the address bar", !/pay=/.test(page.url()), page.url());
  await tap("تم الدفع، شكراً لك"); await page.waitForTimeout(300);
  check("a reward is ready → the card says so", /عندك مكافأة جاهزة/.test(await text()));
  await tap("تمام 👍"); await page.waitForTimeout(400);
  check("…welcome closes for good, then the add-to-home-screen hint shows (web)", !/أهلاً فيك في تطبيق/.test(await text()) && /شاشتك الرئيسية/.test(await text()));
  await tap("لاحقاً"); await page.waitForTimeout(300);
  await tap("سجل الاستهلاك"); await page.waitForTimeout(300);
  check("🎟 package: used count, and tap → the orders that used it", /25 مستخدم/.test(await text()) && /−25/.test(await text()));
  await shot("2-home");
  await tap("#00048"); await page.waitForTimeout(1200);
  check("order details: items, package value, remaining, deliver-home button", /غترة/.test(await text()) && /0.600/.test(await text()) && /المطلوب دفعه/.test(await text()) && /وصّلوه لي البيت/.test(await text()));
  check("💳 order screen: pay this order with BenefitPay (2.400)", /ادفع الطلب ببنفت باي · 2\.400/.test(await text()));
  await shot("3-order");
  await tap("وصّلوه لي البيت"); await page.waitForTimeout(1000);
  await tap("تأكيد الحجز"); await page.waitForTimeout(1000);
  const dr = calls.find((c) => c.action === "request_delivery");
  check("delivery request sent with the order and the saved address", dr && dr.orderId === "o2" && dr.address === "منزل 1043 طريق 2120 مجمع 921", JSON.stringify(dr));
  await page.goto(base + "book"); await page.waitForTimeout(1500);
  check("booking screen pre-fills the customer's address", /احجز استلام من البيت/.test(await text()) && (await page.inputValue('[data-testid="address"]')) === "منزل 1043 طريق 2120 مجمع 921");
  await tap("ليلاً 8–12"); await page.fill('[data-testid="notes"]', "اتصل قبل"); await shot("4-book");
  await tap("تأكيد الحجز"); await page.waitForTimeout(1000);
  const bk = calls.find((c) => c.action === "book_pickup");
  check("pickup booked: today, night slot, note, deliver back", bk && bk.slot === "night" && bk.date === today && bk.notes === "اتصل قبل" && bk.drop === true, JSON.stringify(bk));
  check("…and the customer is told the shop will confirm", /أبشر! وصل طلبك/.test(await text()));
  // ⚡ urgent pickup from the home promo
  await page.goto(base); await page.waitForTimeout(1500);
  check("⚡ home promotes urgent pickup & delivery (hours & price)", /تحتاجها مستعجل/.test(await text()) && /جاهزة خلال 6 ساعات/.test(await text()) && /ضعف السعر العادي/.test(await text()));
  await tap("تحتاجها مستعجل"); await page.waitForTimeout(1200);
  check("…tapping it opens booking with ⚡ urgent already on", /توصيل مستعجل/.test(await text()) && await page.isChecked('[data-testid="urgent"] input, input[data-testid="urgent"]').catch(() => null) !== false);
  const nb = calls.filter((c) => c.action === "book_pickup").length;
  await tap("تأكيد الحجز"); await page.waitForTimeout(1000);
  const ub = calls.filter((c) => c.action === "book_pickup")[nb];
  check("the urgent booking is sent as urgent for today", ub && ub.urgent === true && ub.date === today, JSON.stringify(ub));
  await page.goto(base + "prices"); await page.waitForTimeout(1500);
  check("prices: live list and packages with per-piece price", /ثوب/.test(await text()) && /0.500/.test(await text()) && /0.338/.test(await text()) && /لحاف مجاني/.test(await text()));
  check("prices: the live offer shows on the package (66 pieces, +16 free)", /عرض العيد الوطني/.test(await text()) && /66/.test(await text()) && /\+16/.test(await text()));
  await shot("5-prices");
  await page.fill('input[placeholder*="ابحث"]', "عباية"); await page.waitForTimeout(400);
  check("search filters the price list", /عباية/.test(await text()) && !/جاكيت/.test(await text()));
  await page.goto(base + "account"); await page.waitForTimeout(1500);
  check("account shows the full card with the redeem button", /استبدال النقاط على واتساب/.test(await text()) && /التزامك بالدفع: 92%/.test(await text()));
  check("account: points earned / redeemed and stats (orders, pieces, spent)", /جمعت 1,500/.test(await text()) && /استبدلت 260/.test(await text()) && /212/.test(await text()) && /96\.500/.test(await text()));
  check("«how do I earn points» is open without a tap → rules + tier ladder with your tier marked", /كل 1 د.ب تدفعها = 10 نقطة/.test(await text()) && /كل 500 نقطة = 1.000/.test(await text()) && /بلاتيني/.test(await text()) && /مستواك الحالي/.test(await text()) && /خصم 20%/.test(await text()));
  await shot("6a-account");
  await tap("English"); await page.waitForTimeout(600);
  check("English switch works everywhere", /Account/.test(await text()) && /Sign out/.test(await text()));
  await shot("6-account-en");
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check("fits a phone screen (no sideways scroll)", over <= 1, over);
  check("the session renews itself while the app is used (no sign-in again)", (await page.evaluate(() => localStorage.getItem("l997c_token"))) === "tok-renewed");

  // ---- one-tap link from WhatsApp («دخول» → personal link) ----
  const fresh = async () => { await page.evaluate(() => { localStorage.removeItem("l997c_token"); localStorage.removeItem("l997c_pending"); localStorage.setItem("l997c_lang", "ar"); }); };
  await fresh(); await page.goto(base + "?t=good.sig"); await page.waitForTimeout(2000);
  check("one-tap link from WhatsApp signs the customer straight in", /هلا والله أم/.test(await text()) && calls.some((c) => c.action === "link_login" && c.t === "good.sig"), (await text()).slice(0, 80));
  check("…and the link is removed from the address bar", !/t=/.test(page.url()), page.url());
  await fresh(); await page.goto(base + "?t=old.sig"); await page.waitForTimeout(2000);
  check("a used link lands on sign-in with a clear message to ask for a new one", /مستخدم من قبل/.test(await text()) && /الدخول عبر واتساب/.test(await text()));
  check("sign-in screen offers «دخول» on WhatsApp as the easy way", /أرسل كلمة «دخول»/.test(await text()));
  await shot("7-login-link");
  await tap("أرسل «دخول» على واتساب"); await page.waitForTimeout(500);
  check("…its button opens WhatsApp with «دخول» ready", opened.some((u) => /wa\.me\/97339599902\?text=%D8%AF%D8%AE%D9%88%D9%84/.test(u)), opened.slice(-1)[0]);

  // ---- the customer's own link (?k=) from the shop's WhatsApp messages / the QR in the shop ----
  await fresh(); await page.goto(base + "?k=MyOwnKey_0123456789ab"); await page.waitForTimeout(2000);
  check("📱 personal link / shop QR signs the customer straight in (no code)", /هلا والله أم/.test(await text()) && calls.some((c) => c.action === "key_login" && c.k === "MyOwnKey_0123456789ab"));
  check("…and the key is removed from the address bar", !/k=/.test(page.url()), page.url());
  await fresh(); await page.goto(base + "?k=OldKeyOldKeyOldKey_00"); await page.waitForTimeout(2000);
  check("a reset / old personal link lands on sign-in with a clear message", /رابطك الشخصي تغيّر/.test(await text()) && /الدخول عبر واتساب/.test(await text()));
  await page.evaluate(() => localStorage.setItem("l997c_token", "tok")); await page.goto(base + "?k=OldKeyOldKeyOldKey_00"); await page.waitForTimeout(2000);
  check("an old link never signs out a customer who is already in", /هلا والله أم/.test(await text()));

  // ---- 💳 the WhatsApp booking link (…?k=…&buy=<package>): signs in and opens BenefitPay for that package in one tap ----
  await fresh(); const tapHits = []; page.on("request", (r) => { if (/checkout\.tap\.company\/\?token=PKG/.test(r.url())) tapHits.push(r.url()); });
  await page.goto(base + "?k=MyOwnKey_0123456789ab&buy=p1"); await page.waitForTimeout(3500);
  check("💳 booking link → BenefitPay page for the package, amount set by the server", tapHits.length >= 1 && calls.some((c) => c.action === "pay_start" && c.kind === "package" && c.packageId === "p1" && c.amount === undefined), JSON.stringify(calls.filter((c) => c.action === "pay_start").slice(-1)));
  check("…started once only", calls.filter((c) => c.action === "pay_start" && c.packageId === "p1").length === 1);

  // ---- the browser reloads the page while the customer is in WhatsApp: the pending code survives ----
  await fresh(); await page.goto(base); await page.waitForTimeout(1200);
  const before = calls.filter((c) => c.action === "login_check").length;
  await tap("الدخول عبر واتساب"); await page.waitForTimeout(300);
  await page.reload(); await page.waitForTimeout(1500);
  check("after a reload the app still waits for the same code", /997-482913/.test(await text()) || /هلا والله أم/.test(await text()));
  await page.waitForTimeout(4500);
  check("…and signs in as soon as it arrives", /هلا والله أم/.test(await text()) && calls.filter((c) => c.action === "login_check").length > before);
  check("no JavaScript errors", errors.length === 0, errors.slice(0, 2).join(" | "));
  await browser.close(); server.close();
  console.log(failures ? `\n${failures} check(s) FAILED` : "\nALL CUSTOMER-APP CHECKS PASSED");
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); server.close(); process.exit(2); });
