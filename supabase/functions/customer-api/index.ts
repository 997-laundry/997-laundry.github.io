// 997 Laundry — customer app API (Supabase Edge Function "customer-api").
// Deploy: Supabase → Edge Functions → Deploy a new function → name: customer-api → paste this file → Deploy.
//         Then open its settings and turn OFF "Verify JWT" (the app signs customers in itself — see below).
// Secrets: none new. It uses SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY (always present) and, optionally:
//   CUSTOMER_TOKEN_SECRET  long random text to sign customer sessions (default: derived from the service key)
//   WA_SHOP_NUMBER         the shop's WhatsApp number for the sign-in link (default: profile phone, then 97339599902)
//   WA_SHOP_ID             only if the project holds more than one shop
// Needs the WhatsApp assistant (whatsapp-bot) — sign-in works by the customer SENDING a one-time code to the shop's
// WhatsApp (no Meta template, no SMS cost). The message itself proves the phone number.
//
// Security model: customers never touch the database. Every answer is computed here with the service role and
// contains ONLY the signed-in customer's own data (their orders, packages, balance) + the public price list.

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-customer-token", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const r3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;
const enc = encodeURIComponent;
const LOGIN_TTL_MS = 10 * 60e3;          // a sign-in code is valid for 10 minutes
const SESSION_DAYS = 365;                // the app stays signed in for a year, renewed while it is used (customers practically never sign in again)
const RENEW_AFTER_DAYS = 7;              // home hands the app a fresh token at most once a week
const LINK_TTL_MS = 7 * 86400e3;          // a one-tap sign-in link from the WhatsApp assistant works once, up to 7 days («دخول» links: 30 minutes)
const KEY_DAYS = 120;                     // a customer's personal app link (?k=…, made by the system for its WhatsApp messages and QR) works this long
const SLOTS = ["morning", "noon", "evening", "night"];

// ---- catalog names (generated from src/app.js by tools/build.js — do not edit by hand) ----
// @@CATALOG_START
const CATALOG = {"thob_cotton":["ثوب","Thobe"],"thob_wool":["ثوب صوف","Thobe Wool"],"ghatra":["غترة","Ghutra"],"agal":["عقال","Agal"],"abaya_plain":["عباية","Abaya"],"abaya_emb":["عباية مطرزة","Abaya Embroidered"],"shirt":["قميص","Shirt"],"tshirt":["تيشيرت","T-Shirt"],"pants_long":["بنطلون","Pant"],"pants_short":["بنطلون قصير","Half Pant"],"jacket":["جاكيت","Jacket"],"overcoat":["كوت","Coat"],"suit2pcs":["بدلة","Suit"],"dress":["فستان","Dress"],"dress_long":["فستان طويل / سهرة","Dress Long / Evening"],"blouse":["بلوزة","Blouse"],"miniskirt":["تنورة قصيرة","Mini Skirt"],"skirtlong":["تنورة","Skirt (Flat / Pleated)"],"pullover":["فانلة / سويتر","Pullover / Sweater"],"necktie":["ربطة عنق","Necktie"],"kurta_pyjama":["كورتا","Kurta"],"undershirt2pcs":["بدلة داخلية (طقم)","Under Shirt 2Pcs"],"underwear":["ملابس داخلية","Underwear"],"socks":["جوارب","Socks"],"cap":["طاقية","Cap"],"bedsheet_single":["شرشف","Bedsheet"],"bedsheet_double":["شرشف دبل","Double Bedsheet"],"bedcover":["غطاء (كفر)","Cover"],"bedspread":["غطاء سرير كبير (مفرش)","Bed Spread"],"blanket_single":["بطانية","Blanket"],"blanket_double":["بطانية دبل","Double Blanket"],"duvet":["لحاف","Comforter"],"pillowcase":["كيس مخدة","Pillow Cover"],"bathtowel":["منشفة كبيرة","Bath Towel"],"bathrobe":["روب حمام","Bath Robe"],"curtain_per_m":["ستارة (لكل متر)","Curtain (per m)"],"tablecloth":["مفرش طاولة","Table Cloth"],"tablecloth_large":["غطاء طاولة كبير","Table Cloth Large"],"bisht":["بشت","Bisht"],"dupatta":["دوباتا","Dupatta"],"gahfiya":["قحفية","Gahfiya"],"tshirt_half":["تي شيرت نص كم","Half T-Shirt"],"carpet_m2":["سجاد (للمتر)","Carpet (per m²)"],"shaila":["شيلة","Shaila"],"jalabiya":["جلابية","Jalabiya"],"bdf_uniform":["بدلة قوة الدفاع","BDF Uniform"],"hoodie_jacket":["جاكيت هودي","Hoodie Jacket"],"overcoat_long":["معطف","Overcoat"],"shoes":["حذاء","Shoes"],"small_towel":["منشفة صغيرة","Small Towel"]};
// @@CATALOG_END
const SERVICE_NAMES = { washiron: ["غسيل وكي", "Wash & Iron"], iron: ["كي", "Iron"], wash: ["غسيل", "Wash"], dryclean: ["تنظيف جاف", "Dry clean"] };

// ---- the system's finance engine (src/finance.js, copied here by tools/build.js — do not edit by hand) ----
// Every money figure the app shows (what is owed now, per order, package pieces left, loyalty points and tier)
// comes from the SAME functions the system uses, so the app and the customer file always show the same numbers.
const FIN = (() => {
  const self = {};
// @@FINANCE_START
/* ==========================================================================
   997 Laundry — finance.js
   محرك الحسابات المالية الموحّد: كل الشاشات (الرئيسية، التقارير، المالية، الإغلاق)
   تحسب أرقامها من هنا حتى تتطابق دائماً. دوال نقية بلا DOM — قابلة للاختبار بـ Node.

   التعريفات:
   - المبيعات (Sales): قيمة الطلبات المؤكَّد دفعها (جاهز/مُسلَّم) بتاريخ تأكيد الدفع + الباقات المباعة.
     الإيراد الصافي = المبيعات بدون ضريبة القيمة المضافة.
   - المحصّل (Collected): النقد/البطاقة/التحويل الداخل فعلياً بالفترة (دفعات طلبات، إيداعات أرصدة،
     سداد ديون، بيع باقات) ناقص المبالغ المُرجَعة للعملاء.
   - ديون العملاء (Receivables): مجموع الأرصدة السالبة الآن.
   - الربح التقديري = الإيراد الصافي − المصروفات − مكافآت/عمولات الموظفين.
   ========================================================================== */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.L997Finance = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const CASH_METHODS = ["cash", "card", "benefitpay", "bank_transfer"];

  // تصنيفات المصروفات الثابتة — مجمّعة حتى يخرج تقرير نهاية الشهر مرتباً
  const EXPENSE_GROUPS = [
    { id: "operating", ar: "مصروفات تشغيل المحل", en: "Shop operating costs" },
    { id: "salaries", ar: "الرواتب والأجور", en: "Salaries & wages" },
    { id: "government", ar: "الجهات الحكومية والرسوم", en: "Government fees" },
    { id: "inventory", ar: "مشتريات المخزون", en: "Stock purchases" },
    { id: "other", ar: "مصروفات أخرى", en: "Other expenses" },
  ];
  const EXPENSE_CATEGORIES = [
    { id: "rent", group: "operating", ar: "إيجار المحل", en: "Shop rent" },
    { id: "ewa", group: "operating", ar: "كهرباء وماء (EWA)", en: "Electricity & water (EWA)" },
    { id: "supplies", group: "operating", ar: "مواد تنظيف ومستلزمات", en: "Cleaning supplies" },
    { id: "maintenance", group: "operating", ar: "صيانة وإصلاح المكائن", en: "Maintenance & repairs" },
    { id: "transport", group: "operating", ar: "توصيل ومواصلات ووقود", en: "Delivery, transport & fuel" },
    { id: "telecom", group: "operating", ar: "إنترنت واتصالات", en: "Internet & phone" },
    { id: "marketing", group: "operating", ar: "تسويق وإعلانات", en: "Marketing & ads" },
    { id: "bank_fees", group: "operating", ar: "رسوم بنكية وأجهزة الدفع", en: "Bank & card-machine fees" },
    { id: "salary", group: "salaries", ar: "رواتب", en: "Salaries" },
    { id: "advance", group: "salaries", ar: "سلفة راتب", en: "Salary advance" },
    { id: "cr", group: "government", ar: "السجل التجاري (وزارة الصناعة والتجارة)", en: "Commercial registration (MOIC)" },
    { id: "lmra", group: "government", ar: "هيئة تنظيم سوق العمل (LMRA)", en: "Labour Market Regulatory Authority (LMRA)" },
    { id: "sio", group: "government", ar: "التأمينات الاجتماعية (SIO)", en: "Social Insurance (SIO)" },
    { id: "municipality", group: "government", ar: "البلدية", en: "Municipality" },
    { id: "residency", group: "government", ar: "الجوازات والإقامات (NPRA)", en: "Residency & visas (NPRA)" },
    { id: "health", group: "government", ar: "الفحص الطبي والتأمين الصحي", en: "Medical checks & health insurance" },
    { id: "gov_other", group: "government", ar: "رسوم حكومية أخرى", en: "Other government fees" },
    { id: "inventory", group: "inventory", ar: "مشتريات مخزون", en: "Stock purchases" },
    { id: "other", group: "other", ar: "أخرى", en: "Other" },
  ];
  // تصنيف المصروف: catId المحفوظ، أو يُستنتج من النص للمصروفات القديمة
  function expenseCategory(e) {
    const byId = EXPENSE_CATEGORIES.find((c) => c.id === e.catId);
    if (byId) return byId;
    const txt = String(e.category || "");
    if (e.purchaseId || txt === "مشتريات مخزون") return EXPENSE_CATEGORIES.find((c) => c.id === "inventory");
    const exact = EXPENSE_CATEGORIES.find((c) => c.ar === txt || c.en === txt);
    if (exact) return exact;
    if (/راتب|رواتب|salary/i.test(txt)) return EXPENSE_CATEGORIES.find((c) => c.id === "salary");
    if (/إيجار|rent/i.test(txt)) return EXPENSE_CATEGORIES.find((c) => c.id === "rent");
    if (/كهرباء|ماء|EWA/i.test(txt)) return EXPENSE_CATEGORIES.find((c) => c.id === "ewa");
    if (/سجل|LMRA|تأمينات|بلدية|إقام|جواز|حكوم/i.test(txt)) return EXPENSE_CATEGORIES.find((c) => c.id === "gov_other");
    return EXPENSE_CATEGORIES.find((c) => c.id === "other");
  }
  const r3 = (n) => { const x = Number(n) || 0; return Math.round((x + (x >= 0 ? Number.EPSILON : -Number.EPSILON)) * 1000) / 1000; };
  const pad = (n) => String(n).padStart(2, "0");

  // تاريخ اليوم بتوقيت البحرين دائماً (UTC+3 ثابت، بلا توقيت صيفي) — مهما كان ضبط المنطقة الزمنية في الجهاز.
  // يمنع اختفاء طلبات بعد منتصف الليل، واختلاف «اليوم» بين جهازين مضبوطين على مناطق مختلفة.
  const BH_MS = 3 * 3600000;
  const ymd = (d) => d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate());
  function localDay(v) {
    const d = v instanceof Date ? v : new Date(v);
    return ymd(new Date(d.getTime() + BH_MS));
  }
  function todayStr() { return localDay(new Date()); }
  function addDays(dayStr, n) {
    const [y, m, d] = String(dayStr).split("-").map(Number);
    return ymd(new Date(Date.UTC(y, m - 1, d + n)));
  }
  function monthBounds(dayStr) {
    const [y, m] = dayStr.split("-").map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return { from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(last)}`, key: `${y}-${pad(m)}` };
  }
  function inRange(iso, from, to) {
    if (!iso) return false;
    if (!from && !to) return true;
    const day = localDay(iso);
    return (!from || day >= from) && (!to || day <= to);
  }

  const pay = (o) => o.payment || {};
  // تاريخ تحصيل الطلب: وقت تأكيد الدفع (وليس وقت إنشاء الطلب)
  function orderPaidAt(o) { return o.paidAt || o.readyAt || o.deliveredAt || o.createdAt; }
  // الطلب يُحسب مبيعاً فقط بعد تأكيد دفعه (جاهز أو مُسلَّم) — الملغي والمستلم غير المدفوع لا يُحسبان
  // «الدفع لاحقاً»: الطلب الجاهز غير المدفوع (paymentConfirmed === false) لا يُحسب مبيعاً حتى يُدفع عند التسليم
  function isSale(o) { return (o.status === "ready" || o.status === "delivered") && o.paymentConfirmed !== false; }
  function isUnpaidOpen(o) { return o.status === "received" || (o.status === "ready" && o.paymentConfirmed === false); }
  // المبلغ المحصَّل نقداً/بطاقة/تحويل على الطلب نفسه (الدفع من الرصيد ليس نقداً جديداً)
  function orderCashIn(o) {
    const p = pay(o);
    if (!CASH_METHODS.includes(p.method)) return 0;
    if (o.status === "cancelled" && !o.refund) return 0; // بيانات قديمة: الإلغاء كان يستبعد التحصيل
    return r3(p.paid);
  }

  // سعر الباقة: محفوظ بالحركة الجديدة، أو يُستنتج من سجل الباقة المطابق (للبيانات القديمة)
  function packagePrice(tx, customerPackages) {
    if (tx.price !== undefined) return r3(tx.price);
    const cp = (customerPackages || []).find((p) => p.customerId === tx.customerId && p.purchasedAt === tx.at);
    return cp ? r3(cp.price) : 0;
  }

  // حركات النقد بسجل الأرصدة: إيداع/سداد دين (+)، استرداد نقدي (−)، عكس حركة نقدية، بيع باقة (+)
  function ledgerCashEffect(tx, customerPackages) {
    if (!CASH_METHODS.includes(tx.method)) return 0;
    if (tx.type === "credit" || tx.type === "cash_refund" || (tx.type === "reversal" && tx.cashRev)) return r3(tx.amount);
    if (tx.type === "package_purchase") return packagePrice(tx, customerPackages);
    return 0;
  }

  function addTo(obj, key, v) { obj[key] = r3((obj[key] || 0) + v); }

  function summarize(data, from, to) {
    const orders = data.orders || [], ledger = data.ledger || [], expenses = data.expenses || [];
    const payroll = data.payroll || [], pkgs = data.customerPackages || [];
    const s = {
      salesOrders: 0, grossOrderSales: 0, vat: 0, discounts: 0, urgentFees: 0,
      packageSales: 0, packageCount: 0, salesTotal: 0, netRevenue: 0,
      paidFromBalance: 0, creditGiven: 0, ordersCreated: 0,
      cashIn: 0, cashOut: 0, collected: 0, collectedBy: {}, refundsBy: {}, salesCashBy: {}, depositsBy: {},
      orderPayments: 0, deposits: 0, refunds: 0,
      expenses: 0, expensesBy: {}, expensesByCat: {}, expensesByGroup: {}, expensesByGroupCat: {}, salariesByEmployee: {},
      staffCosts: 0, advances: 0, deductions: 0, profit: 0, expectedCash: 0,
      piecesByService: {}, piecesByGarment: {}, salesByDay: {}, salesByMonth: {}, salesList: [],
    };

    orders.forEach((o) => {
      const p = pay(o);
      if (inRange(o.createdAt, from, to) && o.status !== "cancelled") s.ordersCreated++;
      const paidAt = orderPaidAt(o);
      if (isSale(o) && inRange(paidAt, from, to)) {
        const total = r3(p.total);
        s.salesOrders++;
        s.grossOrderSales = r3(s.grossOrderSales + total);
        s.vat = r3(s.vat + (Number(p.vat) || 0));
        s.discounts = r3(s.discounts + (Number(p.discount) || 0));
        s.urgentFees = r3(s.urgentFees + (Number(p.urgentFee) || 0));
        if (p.method === "balance") s.paidFromBalance = r3(s.paidFromBalance + total);
        if (o.debtRecorded) s.creditGiven = r3(s.creditGiven + (Number(p.outstanding) || 0));
        addTo(s.salesByDay, localDay(paidAt), total);
        addTo(s.salesByMonth, localDay(paidAt).slice(0, 7), total);
        (o.items || []).forEach((it) => { addTo(s.piecesByService, it.serviceId, it.qty); addTo(s.piecesByGarment, it.clothingId, it.qty); });
        s.salesList.push(o);
      }
      const cin = orderCashIn(o);
      if (cin > 0 && inRange(paidAt, from, to)) {
        s.orderPayments = r3(s.orderPayments + cin);
        addTo(s.collectedBy, p.method, cin);
        addTo(s.salesCashBy, p.method, cin);
      }
      // استرداد نقدي عند إلغاء طلب مدفوع
      if (o.refund && o.refund.mode === "cash" && inRange(o.refund.at, from, to)) {
        const amt = r3(o.refund.amount);
        s.refunds = r3(s.refunds + amt);
        addTo(s.refundsBy, o.refund.method, amt);
      }
    });

    ledger.forEach((tx) => {
      if (!inRange(tx.at, from, to)) return;
      if (tx.type === "package_purchase") {
        const price = packagePrice(tx, pkgs);
        s.packageSales = r3(s.packageSales + price);
        s.packageCount++;
        addTo(s.salesByDay, localDay(tx.at), price);
        addTo(s.salesByMonth, localDay(tx.at).slice(0, 7), price);
      }
      const eff = ledgerCashEffect(tx, pkgs);
      if (eff > 0) {
        if (tx.type === "package_purchase") addTo(s.salesCashBy, tx.method, eff);
        else { s.deposits = r3(s.deposits + eff); addTo(s.depositsBy, tx.method, eff); }
        addTo(s.collectedBy, tx.method, eff);
      } else if (eff < 0) {
        s.refunds = r3(s.refunds - eff);
        addTo(s.refundsBy, tx.method, -eff);
      }
    });

    expenses.forEach((e) => {
      if (e.voided || !inRange(e.date, from, to)) return; // المصروف الملغي لا يدخل الحسابات
      const a = r3(e.amount);
      s.expenses = r3(s.expenses + a);
      addTo(s.expensesBy, e.method || "cash", a);
      addTo(s.expensesByCat, e.category || "—", a);
      const cat = expenseCategory(e);
      addTo(s.expensesByGroup, cat.group, a);
      s.expensesByGroupCat[cat.group] = s.expensesByGroupCat[cat.group] || {};
      addTo(s.expensesByGroupCat[cat.group], cat.id, a);
      if (cat.group === "salaries" && e.employeeId) addTo(s.salariesByEmployee, e.employeeId, a);
    });

    payroll.forEach((p) => {
      if (!inRange(p.date, from, to)) return;
      const a = Math.abs(Number(p.amount ?? p.net) || 0);
      if (p.type === "bonus" || p.type === "commission") s.staffCosts = r3(s.staffCosts + a);
      else if (p.type === "advance") s.advances = r3(s.advances + a);
      else if (p.type === "deduction") s.deductions = r3(s.deductions + a);
    });

    s.salesTotal = r3(s.grossOrderSales + s.packageSales);
    s.netRevenue = r3(s.salesTotal - s.vat);
    s.cashIn = r3(Object.values(s.collectedBy).reduce((a, v) => a + v, 0));
    s.cashOut = s.refunds;
    s.collected = r3(s.cashIn - s.cashOut);
    // الرواتب والسلف تدخل كمصروفات فعلية عند صرفها؛ المكافآت جزء من الراتب المصروف (لا تُخصم مرتين)
    s.profit = r3(s.netRevenue - s.expenses);
    s.expectedCash = r3((s.collectedBy.cash || 0) - (s.refundsBy.cash || 0) - (s.expensesBy.cash || 0));
    s.avgOrder = s.salesOrders ? r3(s.grossOrderSales / s.salesOrders) : 0;
    return s;
  }

  // صورة الوضع الحالي (لا تعتمد على فترة): ديون العملاء، الأرصدة المدفوعة مقدماً، الطلبات المفتوحة
  function snapshot(data, now) {
    const customers = data.customers || [], orders = data.orders || [];
    const nowMs = now ? new Date(now).getTime() : Date.now();
    const debtors = customers.filter((c) => Number(c.balance) < 0);
    const open = orders.filter(isUnpaidOpen);
    const ready = orders.filter((o) => o.status === "ready");
    return {
      receivables: r3(debtors.reduce((a, c) => a - Number(c.balance), 0)),
      debtorsCount: debtors.length,
      prepaid: r3(customers.filter((c) => Number(c.balance) > 0).reduce((a, c) => a + Number(c.balance), 0)),
      openCount: open.length,
      openValue: r3(open.reduce((a, o) => a + Number(pay(o).total || 0), 0)),
      readyCount: ready.length,
      readyOver3Days: ready.filter((o) => nowMs - new Date(orderPaidAt(o)).getTime() > 3 * 86400000).length,
    };
  }

  // دفعات سداد خُصصت لطلب بعينه (غير معكوسة): رقم الطلب → المبلغ
  function targetedPayments(ledger, customerId) {
    const out = {};
    (ledger || []).forEach((tx) => {
      if (!tx || !tx.settles || !tx.orderId || tx.reversedBy || (customerId && tx.customerId !== customerId)) return;
      out[tx.orderId] = r3((out[tx.orderId] || 0) + (Number(tx.amount) || 0));
    });
    return out;
  }
  // توزيع دين العميل الحالي على طلباته الآجلة. الدفعة المخصصة لطلب تُطرح منه أولاً؛ وغير المخصصة تسدد
  // الأقدم أولاً، فيبقى الدين على الأحدث. مجموع المتبقي على الطلبات = دين العميل دائماً (لا يُحسب مبلغ مرتين).
  function allocateDebts(customers, orders, ledger) {
    const out = {};
    (customers || []).forEach((c) => {
      let left = r3(Math.max(0, -Number(c.balance) || 0));
      const tp = targetedPayments(ledger, c.id);
      (orders || [])
        .filter((o) => o.customerId === c.id && o.debtRecorded && o.status !== "cancelled")
        .sort((a, b) => String(orderPaidAt(b)).localeCompare(String(orderPaidAt(a))))
        .forEach((o) => {
          const open = r3(Math.max(0, (Number(pay(o).outstanding) || 0) - (tp[o.id] || 0)));
          const owed = r3(Math.min(open, left));
          out[o.id] = owed;
          left = r3(left - owed);
        });
    });
    return out;
  }

  // ملف العميل: كل طلباته مع المدفوع والمتبقي لكل طلب، وملخص ما عليه الآن
  function customerSummary(customer, orders, ledger) {
    const mine = (orders || []).filter((o) => o.customerId === customer.id)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const owedNow = allocateDebts([customer], mine, ledger);
    const rows = mine.map((o) => {
      const total = r3(pay(o).total);
      let paid = 0, remaining = 0, state = "paid";
      if (o.status === "cancelled") state = "cancelled";
      else if (o.paymentConfirmed === false || (o.status === "received" && !o.paymentConfirmed)) {
        remaining = total;
        state = o.status === "ready" ? "due_now" : "in_progress";
      } else {
        remaining = o.debtRecorded ? r3(owedNow[o.id] || 0) : 0;
        paid = r3(total - remaining);
        if (remaining > 0) state = paid > 0 ? "partial" : "debt";
      }
      return { order: o, total, paid, remaining, state };
    });
    const sum = (f) => r3(rows.reduce((a, r) => a + f(r), 0));
    const balance = r3(customer.balance);
    const debt = r3(Math.max(0, -balance));
    const dueNow = sum((r) => (r.state === "due_now" ? r.remaining : 0));
    return {
      rows,
      ordersCount: rows.filter((r) => r.state !== "cancelled").length,
      totalSpent: sum((r) => (r.state === "paid" || r.state === "debt" || r.state === "partial" ? r.total : 0)),
      counts: {
        open: rows.filter((r) => r.order.status === "received").length,
        ready: rows.filter((r) => r.order.status === "ready").length,
        delivered: rows.filter((r) => r.order.status === "delivered").length,
        cancelled: rows.filter((r) => r.order.status === "cancelled").length,
      },
      totalPaid: sum((r) => r.paid),
      debt, prepaid: r3(Math.max(0, balance)),
      dueNow,
      inProgress: sum((r) => (r.state === "in_progress" ? r.remaining : 0)),
      totalOwed: r3(debt + dueNow),
    };
  }

  // باقات العميل: المستهلك من كل باقة يُحسب من الطلبات الفعلية (غير الملغاة) — مع سجل الاستخدام لكل طلب
  // ويُقارن بالرصيد المخزّن للتأكد من سلامته
  function packageUsage(customerPackages, orders, customerId) {
    return (customerPackages || []).filter((cp) => !customerId || cp.customerId === customerId)
      .sort((a, b) => String(b.purchasedAt).localeCompare(String(a.purchasedAt)))
      .map((cp) => {
        const uses = [];
        (orders || []).forEach((o) => {
          if (o.status === "cancelled") return;
          const qty = (o.items || []).filter((it) => it.fromPackageId === cp.id).reduce((a, it) => a + (Number(it.qty) || 0) * (Number(it.pkgW) > 0 ? Number(it.pkgW) : 1), 0);
          if (qty > 0) uses.push({ orderId: o.id, number: o.number, at: o.createdAt, qty });
        });
        uses.sort((a, b) => String(b.at).localeCompare(String(a.at)));
        const used = uses.reduce((a, u) => a + u.qty, 0);
        const total = Number(cp.totalPieces) || 0;
        const remaining = Math.max(0, total - used);
        return { pkg: cp, total, used, remaining, stored: Number(cp.remainingPieces) || 0, consistent: remaining === (Number(cp.remainingPieces) || 0), uses, finished: remaining <= 0 };
      });
  }

  // راتب الموظف لشهر معيّن: الأساسي + العمولة الثابتة + المكافآت والعمولات − الخصومات − السلف (السلف صُرفت مسبقاً)
  function salaryDue(emp, payroll, expenses, monthKey) {
    const inMonth = (d) => d && localDay(d).slice(0, 7) === monthKey;
    const tx = (payroll || []).filter((p) => p.employeeId === emp.id && inMonth(p.date));
    const sum = (ty) => r3(tx.filter((p) => p.type === ty).reduce((a, p) => a + Math.abs(Number(p.amount ?? p.net) || 0), 0));
    const salary = r3(emp.salary), commission = r3(emp.commission);
    const bonuses = r3(sum("bonus") + sum("commission")), deductions = sum("deduction"), advances = sum("advance");
    const net = r3(salary + commission + bonuses - deductions - advances);
    const paid = (expenses || []).find((e) => !e.voided && e.catId === "salary" && e.employeeId === emp.id && e.period === monthKey) || null;
    return { salary, commission, bonuses, deductions, advances, net, gross: r3(net + advances), paid };
  }

  // أيام فيها حركة (بيع/تحصيل/مصروف) ولم يُعتمد إغلاقها — لتذكير المدير
  function unclosedDays(data, closures, from, to) {
    const days = new Set();
    const add = (iso) => { if (iso && inRange(iso, from, to)) days.add(localDay(iso)); };
    (data.orders || []).forEach((o) => { if (isSale(o)) add(orderPaidAt(o)); if (o.refund) add(o.refund.at); });
    (data.ledger || []).forEach((tx) => { if (ledgerCashEffect(tx, data.customerPackages) !== 0) add(tx.at); });
    (data.expenses || []).forEach((e) => { if (!e.voided) add(e.date); });
    const closed = new Set((closures || []).filter((c) => c.type === "daily").map((c) => c.forDate));
    return [...days].filter((d) => !closed.has(d)).sort();
  }

  // ملخص وردية موظف: كل حركة مالية قام بها هو (byId) بين بداية الوردية ونهايتها
  // النقد المتوقع بالدرج = نقد الاستلام + النقد المحصّل − النقد المُرجَع − المصروفات النقدية
  function shiftSummary(data, shift, untilIso) {
    const uid = shift.employeeId;
    const t0 = new Date(shift.startAt).getTime();
    const t1 = new Date(shift.endAt || untilIso || new Date().toISOString()).getTime();
    const inWin = (iso) => { if (!iso) return false; const t = new Date(iso).getTime(); return t >= t0 && t <= t1; };
    const s = { orders: 0, sales: 0, inBy: {}, outBy: {}, expensesBy: {}, deposits: 0, refunds: 0, expenses: 0, delivered: 0 };
    (data.orders || []).forEach((o) => {
      const p = pay(o);
      if (o.paymentById === uid && inWin(o.paidAt)) {
        if (isSale(o)) { s.orders++; s.sales = r3(s.sales + r3(p.total)); }
        const cin = orderCashIn(o);
        if (cin > 0) addTo(s.inBy, p.method, cin);
      }
      if (o.deliveredById === uid && inWin(o.deliveredAt)) s.delivered++;
      if (o.refund && o.refund.byId === uid && o.refund.mode === "cash" && inWin(o.refund.at)) {
        addTo(s.outBy, o.refund.method, r3(o.refund.amount)); s.refunds = r3(s.refunds + r3(o.refund.amount));
      }
    });
    (data.ledger || []).forEach((tx) => {
      if (tx.byId !== uid || !inWin(tx.at)) return;
      const eff = ledgerCashEffect(tx, data.customerPackages);
      if (eff > 0) { addTo(s.inBy, tx.method, eff); if (tx.type !== "package_purchase") s.deposits = r3(s.deposits + eff); }
      else if (eff < 0) { addTo(s.outBy, tx.method, -eff); s.refunds = r3(s.refunds - eff); }
    });
    (data.expenses || []).forEach((e) => {
      if (e.voided || e.byId !== uid || !inWin(e.date)) return;
      addTo(s.expensesBy, e.method || "cash", r3(e.amount)); s.expenses = r3(s.expenses + r3(e.amount));
    });
    s.cashIn = r3(s.inBy.cash || 0);
    s.collected = r3(Object.values(s.inBy).reduce((a, v) => a + v, 0) - s.refunds);
    s.opening = r3(shift.openingCash);
    s.expectedCash = r3(s.opening + (s.inBy.cash || 0) - (s.outBy.cash || 0) - (s.expensesBy.cash || 0));
    s.hours = Math.max(0, Math.round(((t1 - t0) / 3600000) * 100) / 100);
    return s;
  }

  /* ⭐ الولاء والالتزام — محسوبة دائماً من السجلات نفسها (لا تُخزَّن)، فلا تختلف بين الأجهزة ولا تحتاج «تحديثاً» يدوياً:
     • النقاط: تُكتسب على المبلغ المدفوع فعلاً (الطلبات المدفوعة + الباقات المشتراة) — الدين لا يكسب نقاطاً حتى يُسدَّد،
       وتُخصم عند الاستبدال (حركة رصيد بها loyaltyPoints).
     • الالتزام (0–100): طلبات سُجّلت ديناً، ودين مستحق الآن، وعمر أقدم دين.
     • الفئة: حسب ما صرفه العميل في آخر 90 يوماً، وتنزل درجة واحدة إذا كان التزامه بالدفع ضعيفاً. */
  const LOYALTY_DEFAULT = {
    on: true, perBD: 10, redeemPoints: 500, redeemValue: 1, lateDays: 14,
    tiers: [
      { id: "bronze", ar: "برونزي", en: "Bronze", min: 0, discount: 5 },
      { id: "silver", ar: "فضي", en: "Silver", min: 25, discount: 10 },
      { id: "gold", ar: "ذهبي", en: "Gold", min: 60, discount: 15 },
      { id: "platinum", ar: "بلاتيني", en: "Platinum", min: 120, discount: 20 },
    ],
  };
  function loyaltyCfg(settings) {
    const l = (settings && settings.loyalty) || {}, n = (v, d) => (Number.isFinite(Number(v)) && Number(v) >= 0 && v !== "" && v !== null ? Number(v) : d);
    const tiers = Array.isArray(l.tiers) && l.tiers.length ? l.tiers : LOYALTY_DEFAULT.tiers;
    return { on: l.on !== false, perBD: n(l.perBD, 10), redeemPoints: Math.max(1, Math.floor(n(l.redeemPoints, 500))), redeemValue: r3(n(l.redeemValue, 1)), lateDays: Math.floor(n(l.lateDays, 14)),
      tiers: tiers.map((t) => ({ ...t, min: Number(t.min) || 0, discount: Number(t.discount) || 0 })).sort((a, b) => a.min - b.min) };
  }
  function customerStats(customers, orders, ledger, customerPackages, settings, today) {
    const cfg = loyaltyCfg(settings), day = today || todayStr(), from90 = addDays(day, -89), out = {};
    const owedById = allocateDebts(customers, orders, ledger);
    const byC = new Map(), txByC = new Map(), pkByC = new Map();
    (orders || []).forEach((o) => { if (!byC.has(o.customerId)) byC.set(o.customerId, []); byC.get(o.customerId).push(o); });
    (ledger || []).forEach((t) => { if (!txByC.has(t.customerId)) txByC.set(t.customerId, []); txByC.get(t.customerId).push(t); });
    (customerPackages || []).forEach((p) => { if (!pkByC.has(p.customerId)) pkByC.set(p.customerId, []); pkByC.get(p.customerId).push(p); });
    (customers || []).forEach((c) => {
      const os = (byC.get(c.id) || []).filter((o) => o.status !== "cancelled"), txs = txByC.get(c.id) || [], pks = pkByC.get(c.id) || [];
      let spent = 0, spent90 = 0, paid = 0, pieces = 0, debtOrders = 0, oldestDebt = "", dueNow = 0, last = "", first = "", orders30 = 0;
      os.forEach((o) => {
        const p = pay(o), total = r3(p.total), at = String(o.createdAt || "");
        pieces += (o.items || []).reduce((a, it) => a + (Number(it.qty) || 0), 0);
        if (!last || at > last) last = at;
        if (!first || at < first) first = at;
        if (localDay(at) >= addDays(day, -29)) orders30++;
        if (!isSale(o)) { if (o.status === "ready" && o.paymentConfirmed === false) dueNow = r3(dueNow + total); return; }
        const owed = o.debtRecorded ? r3(owedById[o.id] || 0) : 0;
        spent = r3(spent + total);
        if (localDay(orderPaidAt(o)) >= from90) spent90 = r3(spent90 + total);
        paid = r3(paid + total - owed);
        if (o.debtRecorded) debtOrders++;
        if (owed > 0) { const d = localDay(orderPaidAt(o)); if (!oldestDebt || d < oldestDebt) oldestDebt = d; }
      });
      let pkgSpent = 0;
      txs.forEach((t) => { if (t.type === "package_purchase") { const pr = packagePrice(t, customerPackages); pkgSpent = r3(pkgSpent + pr); if (localDay(t.at) >= from90) spent90 = r3(spent90 + pr); } });
      const redeemed = txs.reduce((a, t) => a + (t.reversedBy ? 0 : Number(t.loyaltyPoints) || 0), 0); // a reversed redemption gives the points back
      const earned = Math.floor((paid + pkgSpent) * cfg.perBD);
      const bal = r3(Number(c.balance) || 0), owedTotal = r3(Math.max(0, -bal) + dueNow);
      const overdueDays = oldestDebt ? Math.max(0, Math.round((new Date(day + "T12:00:00Z") - new Date(oldestDebt + "T12:00:00Z")) / 86400000)) : 0;
      const sales = os.filter(isSale).length;
      let commitment = 100;
      if (sales) commitment -= Math.round((debtOrders / sales) * 40);
      if (bal < 0) commitment -= 10;
      commitment -= Math.min(50, overdueDays > cfg.lateDays ? overdueDays : Math.round(overdueDays / 2));
      commitment = Math.max(0, Math.min(100, commitment));
      let ti = 0; cfg.tiers.forEach((t, i) => { if (spent90 >= t.min) ti = i; });
      if (commitment < 60 && ti > 0) ti--;
      const tier = cfg.tiers[ti], next = cfg.tiers[ti + 1] || null;
      const points = Math.max(0, earned - redeemed);
      out[c.id] = {
        orders: os.length, sales, pieces, spent, spent90, paid, pkgSpent, packages: pks.length, activePackages: pks.filter((p) => Number(p.remainingPieces) > 0 && !(p.expiresAt && p.expiresAt < day)).length,
        owed: owedTotal, debtOrders, overdueDays, commitment, commitmentLabel: commitment >= 85 ? "excellent" : commitment >= 60 ? "good" : "late",
        lastOrderAt: last, firstOrderAt: first, since: c.createdAt || first, orders30, daysSinceLast: last ? Math.round((new Date(day + "T12:00:00Z") - new Date(localDay(last) + "T12:00:00Z")) / 86400000) : null,
        tier: tier.id, tierIndex: ti, tierName: { ar: tier.ar, en: tier.en }, tierDiscount: tier.discount, nextTier: next ? { id: next.id, ar: next.ar, en: next.en, need: r3(Math.max(0, next.min - spent90)) } : null,
        pointsEarned: earned, pointsRedeemed: redeemed, points, pointsValue: r3(Math.floor(points / cfg.redeemPoints) * cfg.redeemValue),
        cardNo: "997-" + String(c.phone || c.id || "").replace(/\D/g, "").slice(-6).padStart(6, "0"),
      };
    });
    return out;
  }

  /* ---------- 🏦 مطابقة كشف البنك مع مدفوعات النظام ----------
     bank: [{ id, at, amount, ref, link }] تحويلات داخلة · pays: [{ key, at, amount, ref }] دفعات BenefitPay/تحويل في النظام
     الترتيب: ربط يدوي ← رقم العملية ← نفس المبلغ بأقرب وقت (ساعة، 6، 24، 72) ← تحويل واحد عن أكثر من طلب (خلال 4 ساعات)
     ← نفس المبلغ متأخر حتى 7 أيام (أو فرق تقريب ≤ 0.015). كل دفعة تُستخدم مرة واحدة فقط. */
  function bankMatch(bank, pays) {
    const ms = (x) => new Date(x).getTime() || 0;
    const B = (bank || []).map((b) => ({ ...b, t: ms(b.at), amount: r3(b.amount) })).sort((a, b) => a.t - b.t);
    const P = (pays || []).map((p) => ({ ...p, t: ms(p.at), amount: r3(p.amount) }));
    const used = new Set(), out = new Map();
    const normRef = (r) => String(r || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    const take = (b, list, how) => { list.forEach((p) => used.add(p.key)); out.set(b.id, { bank: b, pays: list, how }); };
    const free = (b) => !out.has(b.id);
    B.forEach((b) => {
      const keys = [].concat((b.link && b.link.keys) || []);
      if (!keys.length) return;
      const list = keys.map((k) => P.find((p) => p.key === k && !used.has(p.key))).filter(Boolean);
      if (list.length) take(b, list, "manual");
    });
    B.forEach((b) => {
      const r = normRef(b.ref);
      if (!free(b) || r.length < 6) return;
      const p = P.find((x) => !used.has(x.key) && normRef(x.ref).length >= 6 && (normRef(x.ref) === r || r.endsWith(normRef(x.ref)) || normRef(x.ref).endsWith(r)));
      if (p) take(b, [p], "ref");
    });
    [1, 6, 24, 72].forEach((h) => B.forEach((b) => {
      if (!free(b)) return;
      const c = P.filter((p) => !used.has(p.key) && Math.abs(p.amount - b.amount) < 0.0005 && Math.abs(p.t - b.t) <= h * 3600e3);
      if (c.length) take(b, [c.reduce((x, y) => (Math.abs(y.t - b.t) < Math.abs(x.t - b.t) ? y : x))], "amount");
    }));
    B.forEach((b) => {
      if (!free(b)) return;
      const c = P.filter((p) => !used.has(p.key) && p.amount < b.amount && Math.abs(p.t - b.t) <= 4 * 3600e3).sort((x, y) => Math.abs(x.t - b.t) - Math.abs(y.t - b.t)).slice(0, 12);
      const pick = (start, k, sum, acc) => {
        if (k === 0) return Math.abs(sum - b.amount) < 0.0015 ? acc : null;
        for (let i = start; i < c.length; i++) { const r = pick(i + 1, k - 1, sum + c[i].amount, acc.concat(c[i])); if (r) return r; }
        return null;
      };
      for (const k of [2, 3, 4]) { const r = pick(0, k, 0, []); if (r) { take(b, r, "combo"); break; } }
    });
    B.forEach((b) => {
      if (!free(b)) return;
      const c = P.filter((p) => !used.has(p.key) && Math.abs(p.amount - b.amount) <= 0.0155 && Math.abs(p.t - b.t) <= 7 * 86400e3);
      if (c.length) take(b, [c.reduce((x, y) => (Math.abs(y.t - b.t) < Math.abs(x.t - b.t) ? y : x))], "late");
    });
    return { matches: [...out.values()], unmatchedBank: B.filter(free), unmatchedPays: P.filter((p) => !used.has(p.key)) };
  }

  return { CASH_METHODS, r3, LOYALTY_DEFAULT, loyaltyCfg, customerStats, localDay, todayStr, addDays, monthBounds, inRange, orderPaidAt, isSale, isUnpaidOpen, packagePrice, summarize, snapshot, allocateDebts, targetedPayments, customerSummary, packageUsage, EXPENSE_GROUPS, EXPENSE_CATEGORIES, expenseCategory, salaryDue, unclosedDays, shiftSummary, bankMatch };
});
// @@FINANCE_END
  return self.L997Finance;
})();

/* ===================== Supabase (service role) ===================== */
function db(env, f) {
  const base = env.SUPABASE_URL, key = env.SUPABASE_SERVICE_ROLE_KEY;
  const call = async (path, opt) => {
    const r = await f(`${base}/rest/v1/${path}`, { ...(opt || {}), headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...((opt && opt.headers) || {}) } });
    const t = await r.text();
    let body = null; try { body = t ? JSON.parse(t) : null; } catch (e) { body = t; }
    if (!r.ok) { const err = new Error(`db ${r.status}: ${typeof body === "string" ? body : JSON.stringify(body)}`.slice(0, 300)); err.status = r.status; throw err; }
    return body;
  };
  return {
    get: (path) => call(path),
    post: (path, body) => call(path, { method: "POST", body: JSON.stringify(body), headers: { Prefer: "return=minimal" } }),
  };
}
async function records(D, shop, collection, extra) {
  const rows = await D.get(`records?shop_id=eq.${shop}&collection=eq.${collection}&deleted=eq.false&select=record_id,data${extra || ""}`);
  return (rows || []).map((r) => r.data);
}
async function doc(D, shop, collection) { const d = await records(D, shop, collection, "&record_id=eq._"); return d[0] || {}; }
async function shopId(env, D) {
  if (env.WA_SHOP_ID) return env.WA_SHOP_ID;
  const rows = await D.get("shops?select=id&limit=1");
  return rows && rows[0] ? rows[0].id : null;
}
async function insertRecord(D, shop, collection, data) {
  await D.post("records", { shop_id: shop, collection, record_id: data.id, data });
}

/* ===================== small helpers ===================== */
const uid = () => (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
function bhToday() {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Bahrain", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
const addDays = (ymd, n) => { const d = new Date(ymd + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const digits = (v) => String(v || "").replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632)).replace(/\D/g, "");
const clean = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n || 300);
function pkgTrips(cp, dlv) {
  const n = cp && cp.dlvTrips !== undefined && cp.dlvTrips !== null && cp.dlvTrips !== "" ? Math.max(0, Math.floor(Number(cp.dlvTrips) || 0)) : dlv.pkgFree;
  return { n, period: cp && cp.dlvPeriod === "total" ? "total" : "month" };
}
function dlvCfg(settings) {
  const d = settings.delivery || {}, n = (v, def) => (v === undefined || v === null || v === "" || !Number.isFinite(Number(v)) ? def : Math.max(0, Number(v)));
  return { on: d.on !== false, fee: r3(n(d.fee, 0.5)), pkgFree: Math.floor(n(d.pkgFree, 4)), pkgFee: r3(n(d.pkgFee, 0.5)), freeOver: r3(n(d.freeOver, 0)) };
}

/* ===================== customer sessions (signed, stateless) ===================== */
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64uText = (s) => b64u(new TextEncoder().encode(s));
const unb64u = (s) => new TextDecoder().decode(Uint8Array.from(atob(String(s).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));
async function hmac(env, text) {
  const secret = env.CUSTOMER_TOKEN_SECRET || `customer-api-v1:${env.SUPABASE_SERVICE_ROLE_KEY}`;
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(text)));
}
const sameText = (a, b) => { if (a.length !== b.length) return false; let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i); return x === 0; };
async function signToken(env, payload) { const body = b64uText(JSON.stringify(payload)); return `${body}.${await hmac(env, "s:" + body)}`; }
async function readToken(env, token) {
  const [body, sig] = String(token || "").split(".");
  if (!body || !sig || !sameText(sig, await hmac(env, "s:" + body))) return null;
  try { const p = JSON.parse(unb64u(body)); return p && p.exp > Date.now() ? p : null; } catch (e) { return null; }
}

// one-tap link made by the WhatsApp assistant: base64url({p: phone, exp, n: nonce}).hmac("m:" + body) — same secret
async function readLink(env, t) {
  const [body, sig] = String(t || "").split(".");
  if (!body || !sig || body.length > 400 || !sameText(sig, await hmac(env, "m:" + body))) return null;
  try { const p = JSON.parse(unb64u(body)); return p && /^\d{8,15}$/.test(String(p.p)) && /^[a-f0-9]{8,32}$/.test(String(p.n)) && Number(p.exp) > 0 && Number(p.exp) < Date.now() + LINK_TTL_MS + 60e3 ? p : null; } catch (e) { return null; }
}
// finds the customer by phone (adds a new one the first time) and issues the app session
async function sessionFor(env, D, shop, phone, name) {
  let cust = (await records(D, shop, "customers", `&data->>phone=eq.${phone}&limit=1`))[0];
  if (!cust) {
    const th = (await D.get(`wa_threads?shop_id=eq.${shop}&phone=eq.${phone}&select=name&limit=1`).catch(() => []))[0];
    cust = { id: uid(), name: clean((th && th.name) || name || "", 60) || "عميل التطبيق", phone, area: "", address: "", notes: "أُضيف عبر تطبيق العملاء", balance: 0, openingBalance: 0, createdAt: new Date().toISOString(), source: "app" };
    await insertRecord(D, shop, "customers", cust);
  }
  const token = await signToken(env, { c: cust.id, p: phone, exp: Date.now() + SESSION_DAYS * 86400e3 });
  return { ok: true, token, customer: { id: cust.id, name: cust.name, phone } };
}

/* ===================== public data: prices, packages, delivery policy ===================== */
function catalog(settings, profile, garments, lang) {
  // an item added by staff carries its own prices until the owner sets them in the price list (the price list wins)
  const own = {}; (garments || []).forEach((g) => { if (g && g.id && g.prices) Object.entries(g.prices).forEach(([sv, v]) => { own[`${g.id}_${sv}`] = v; }); });
  const prices = { ...own, ...(settings.prices || {}) }, active = settings.garmentActive || {}, svcOn = settings.serviceActive || {};
  const on = (s) => (svcOn[s] !== undefined ? svcOn[s] !== false : s !== "wash");
  const names = { ...CATALOG }, cats = {};
  (garments || []).forEach((g) => { if (g && g.id && g.active !== false) { names[g.id] = [g.name || g.id, g.nameEn || g.name || g.id]; cats[g.id] = g.cat || ""; } });
  const services = ["washiron", "iron", "wash", "dryclean"].filter(on);
  const items = Object.keys(names).filter((id) => active[id] !== false).map((id) => ({
    id, ar: names[id][0], en: names[id][1], cat: cats[id] || "",
    prices: Object.fromEntries(services.filter((s) => Number(prices[`${id}_${s}`]) > 0).map((s) => [s, r3(prices[`${id}_${s}`])])),
  })).filter((x) => Object.keys(x.prices).length);
  const dlv = dlvCfg(settings);
  // 🎉 offers from Settings → Packages → Offers: live ones plus those starting within two weeks (never after their last day)
  const day = bhToday(), soonLimit = addDays(day, 14);
  const offers = (settings.offers || []).filter((o) => o && o.active !== false && o.title && (!o.to || day <= o.to) && (!o.from || o.from <= soonLimit))
    .map((o) => ({ id: String(o.id || ""), title: String(o.title), titleEn: String(o.titleEn || ""), kind: o.kind === "discount" || o.kind === "info" ? o.kind : "bonus", value: Number(o.value) || 0,
      scope: o.scope === "iron" || o.scope === "washiron" ? o.scope : "all", from: o.from || "", to: o.to || "", details: String(o.details || ""), live: !o.from || o.from <= day }));
  const packages = (settings.packageDefs || []).filter((p) => !p.private).map((p) => {
    const t = pkgTrips(p, dlv);
    const o = offers.find((x) => x.live && x.kind !== "info" && x.value > 0 && (x.scope === "all" || x.scope === p.serviceType));
    return { id: p.id, name: p.name, service: p.serviceType, pieces: Number(p.pieceCount) || 0, price: r3(p.price), perPiece: p.pieceCount ? r3(p.price / p.pieceCount) : 0,
      validDays: Number(p.validDays) || 0, trips: t.n, tripsPeriod: t.period, bonus: p.bonus || "", itemsLimited: Array.isArray(p.garments) && p.garments.length > 0,
      offer: o ? { title: o.title, titleEn: o.titleEn, to: o.to, bonusPieces: o.kind === "bonus" ? Math.floor(o.value) : 0, price: o.kind === "discount" ? r3(Number(p.price) * (1 - Math.min(90, o.value) / 100)) : r3(p.price) } : null };
  });
  const waNum = digits(profile.whatsapp || profile.phone) || "97339599902";
  return {
    shop: { nameAr: profile.nameAr || "مغسلة 997", nameEn: profile.nameEn || "997 Laundry", area: profile.region || "الرفاع", address: profile.address || "", phone: waNum.startsWith("973") ? waNum : "973" + waNum, hours: (settings.waBot && settings.waBot.hoursText) || "مفتوح 24 ساعة" },
    services: services.map((s) => ({ id: s, ar: SERVICE_NAMES[s][0], en: SERVICE_NAMES[s][1] })),
    items, packages, offers,
    delivery: { on: dlv.on, fee: dlv.fee, pkgFree: dlv.pkgFree, pkgFee: dlv.pkgFee, freeOver: dlv.freeOver, slots: SLOTS },
    // ⚡ urgent service (express cleaning + pickup / delivery at the earliest time): on unless the shop set 0 hours
    urgent: { hours: Number(settings.urgentHours) || 6, normalHours: Number(settings.normalHours) || 24, percent: settings.urgentPercent === undefined ? 100 : Number(settings.urgentPercent) || 0, on: settings.urgentHours === undefined || Number(settings.urgentHours) > 0 },
    lang: lang === "en" ? "en" : "ar",
  };
}

/* ===================== the signed-in customer's own data ===================== */
function nameOf(id, garments) {
  const g = (garments || []).find((x) => x && x.id === id);
  if (g) return [g.name || id, g.nameEn || g.name || id];
  return CATALOG[id] || [id, id];
}
function receiptUrl(o, base) { return o.receiptPub && o.receiptPub.token ? `${base}r.html?t=${o.receiptPub.token}` : ""; }
// row = the order's line in FIN.customerSummary (the customer file): state + what is still to pay on it
function orderView(o, garments, base, full, row) {
  const items = (o.items || []).map((it) => {
    const nm = nameOf(it.clothingId, garments), sv = SERVICE_NAMES[it.serviceId] || [it.serviceId, it.serviceId];
    return { ar: nm[0], en: nm[1], serviceAr: sv[0], serviceEn: sv[1], qty: Number(it.qty) || 0, total: r3(it.total), fromPackage: !!it.fromPackageId,
      value: it.fromPackageId ? r3((Number(it.listUnit) || 0) * (Number(it.qty) || 0)) : r3(it.total), urgent: !!it.urgent };
  });
  const p = o.payment || {}, d = o.delivery || null;
  const rem = row ? row.remaining : 0, state = row ? row.state : "paid";
  const v = {
    id: o.id, number: o.number, status: o.status, createdAt: o.createdAt, readyAt: o.readyAt || ((o.statusHistory || []).find((h) => h.status === "ready") || {}).at || "",
    deliveredAt: o.deliveredAt || "", urgent: o.priority === "urgent" || (o.items || []).some((it) => it.urgent),
    pieces: items.reduce((a, it) => a + it.qty, 0), total: r3(p.total), owed: rem, payState: state, paid: state === "paid",
    payLater: !!o.payLater || p.method === "unpaid", fromPackage: items.some((it) => it.fromPackage),
    delivery: d ? { pickup: !!d.pickup, drop: !!d.drop, address: d.address || "", date: d.date || "", slot: d.slot || "", status: d.drop ? d.dropStatus || "pending" : "" } : null,
    receipt: receiptUrl(o, base),
    discount: r3(p.discount), before: r3((Number(p.total) || 0) + (Number(p.discount) || 0)), paidSoFar: row ? row.paid : r3(p.total),
  };
  if (full) {
    v.items = items;
    v.extras = (o.extras || []).map((l) => ({ label: l.label || l.name || l.id, total: r3(l.total), free: !!l.free }));
    v.subtotal = r3(p.subtotal); v.urgentFee = r3(p.urgentFee);
    v.history = (o.statusHistory || []).map((h) => ({ status: h.status, at: h.at }));
    v.packageValue = r3(items.filter((it) => it.fromPackage).reduce((a, it) => a + it.value, 0));
  }
  return v;
}
// u = FIN.packageUsage line: pieces used/left counted from the actual orders (the system heals its stored count the same way)
function packageView(u, dlv, today) {
  const cp = u.pkg, t = pkgTrips(cp, dlv);
  return { id: cp.id, name: cp.name, service: cp.serviceType, total: u.total, left: u.remaining, used: u.used,
    uses: u.uses.slice(0, 6).map((x) => ({ number: x.number, at: x.at, qty: x.qty })),
    expiresAt: cp.expiresAt || "", expired: !!(cp.expiresAt && cp.expiresAt < today), trips: t.n, tripsPeriod: t.period, purchasedAt: cp.purchasedAt || "" };
}

/* ===================== ⭐ loyalty card: FIN.customerStats — the very function behind the system's loyalty page ===================== */
function loyaltyOf(cust, orders, ledger, pkgs, settings, today) {
  const cfg = FIN.loyaltyCfg(settings);
  if (!cfg.on) return null;
  const st = FIN.customerStats([cust], orders, ledger, pkgs, settings, today)[cust.id];
  if (!st) return null;
  const tier = cfg.tiers.find((t) => t.id === st.tier) || cfg.tiers[0];
  return { cardNo: st.cardNo, points: st.points, value: st.pointsValue, earned: st.pointsEarned, redeemed: st.pointsRedeemed,
    toNextReward: st.points >= cfg.redeemPoints ? 0 : cfg.redeemPoints - st.points,
    tier: st.tier, tierAr: st.tierName.ar, tierEn: st.tierName.en || st.tierName.ar, tierDiscount: st.tierDiscount, commitment: st.commitment, spent90: st.spent90,
    next: st.nextTier ? { ar: st.nextTier.ar, en: st.nextTier.en || st.nextTier.ar, need: st.nextTier.need } : null,
    tiers: cfg.tiers.map((t) => ({ id: t.id, ar: t.ar, en: t.en || t.ar, min: t.min, discount: t.discount })),
    redeemPoints: cfg.redeemPoints, redeemValue: cfg.redeemValue, perBD: cfg.perBD, tierMin: tier ? tier.min : 0 };
}

// everything the app shows about this customer's money, from the system's engine
async function mine(D, shop, cust, withLedgerPkgs) {
  const [orders, ledger, pkgs] = await Promise.all([
    records(D, shop, "orders", `&data->>customerId=eq.${enc(cust.id)}&order=updated_at.desc&limit=1000`),
    records(D, shop, "ledger", `&data->>customerId=eq.${enc(cust.id)}`),
    withLedgerPkgs ? records(D, shop, "customer_packages", `&data->>customerId=eq.${enc(cust.id)}`) : Promise.resolve([])]);
  const sum = FIN.customerSummary(cust, orders, ledger);
  const rowOf = {}; sum.rows.forEach((r) => { rowOf[r.order.id] = r; });
  return { orders, ledger, pkgs, sum, rowOf };
}


/* ===================== 💳 online payment — BenefitPay through Tap Payments (CBB-licensed gateway) =====================
   The amount is ALWAYS worked out here from the customer's own file (what they owe now) or from the public package
   price — never taken from the app. Tap shows the BenefitPay page (QR on a computer, the BenefitPay app on a phone).
   A payment counts only after this function reads the charge back from Tap itself (status CAPTURED, same amount,
   BHD, our reference): the webhook body and the return link are never trusted on their own. Each paid charge is
   ADDED once to records/online_payments (insert only; a repeat hits the primary key and is ignored) and the system
   records it in the customer's account automatically (Reports → 🏦 Bank shows it with the bank transfer).
   Secret: TAP_SECRET_KEY (Supabase → Edge Functions → Secrets). Without it the app shows payment as "coming soon". */
const TAP_API = "https://api.tap.company/v2";
const PAY_MIN = 0.1, PAY_MAX = 500;
const payOn = (env) => /^sk_(live|test)_[A-Za-z0-9]{10,}$/.test(String(env.TAP_SECRET_KEY || ""));
// a test key (sk_test_) is for the owner's trial only: hidden from customers (the app asks with ?paytest=1), and a test payment is marked test — the system never counts it
const payTest = (env) => /^sk_test_/.test(String(env.TAP_SECRET_KEY || ""));
async function tap(env, f, path, body) {
  const r = await f(`${TAP_API}${path}`, { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${env.TAP_SECRET_KEY}`, "Content-Type": "application/json", accept: "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) { j = null; }
  if (!r.ok || !j) { const e = new Error(`tap ${r.status}`); e.status = r.status; throw e; }
  return j;
}
function payTarget(target, settings, sum, m) {
  if (target.kind === "order") { // one order — also before it is ready (pay in advance from the WhatsApp link)
    const row = m && m.rowOf[target.orderId];
    if (!row || row.order.status === "cancelled") return { error: "bad order" };
    const amount = r3(row.remaining);
    return amount >= PAY_MIN ? { kind: "order", amount, orderId: row.order.id, orderNumber: String(row.order.number || ""), label: `طلب #${row.order.number}` } : { error: "nothing to pay" };
  }
  if (target.kind === "owed") {
    const amount = r3(sum.totalOwed);
    return amount >= PAY_MIN ? { kind: "owed", amount, label: "سداد المستحق" } : { error: "nothing to pay" };
  }
  if (target.kind === "package") {
    const def = (settings.packageDefs || []).find((p) => p.id === target.packageId && !p.private);
    if (!def || !(Number(def.price) > 0)) return { error: "bad package" };
    const day = bhToday();
    const o = (settings.offers || []).find((x) => x && x.active !== false && (!x.from || x.from <= day) && (!x.to || day <= x.to) && x.kind !== "info" && Number(x.value) > 0 && (x.scope === "all" || !x.scope || x.scope === def.serviceType));
    const price = o && o.kind === "discount" ? r3(Number(def.price) * (1 - Math.min(90, Number(o.value)) / 100)) : r3(def.price);
    const bonus = o && o.kind !== "discount" ? Math.floor(Number(o.value)) : 0;
    return { kind: "package", amount: price, packageId: def.id, packageName: def.name, pieces: (Number(def.pieceCount) || 0) + bonus, offerId: o ? String(o.id || "") : "", label: `باقة ${def.name}` };
  }
  return { error: "bad target" };
}
// reads the charge from Tap and, when it is really paid, adds the confirmation once
async function settlePay(D, shop, env, f, intent) {
  const ch = await tap(env, f, `/charges/${encodeURIComponent(intent.chargeId)}`);
  const status = String(ch.status || "").toUpperCase();
  const paid = status === "CAPTURED" && r3(ch.amount) === r3(intent.amount) && String(ch.currency).toUpperCase() === "BHD" && ch.metadata && ch.metadata.pay === intent.id;
  if (paid) {
    const ok = { id: `${intent.id}_ok`, kind: "paid", payId: intent.id, chargeId: ch.id, customerId: intent.customerId, customerName: intent.customerName, target: intent.target,
      packageId: intent.packageId || "", packageName: intent.packageName || "", orderId: intent.orderId || "", orderNumber: intent.orderNumber || "", pieces: intent.pieces || 0, offerId: intent.offerId || "", amount: r3(intent.amount),
      ref: String((ch.reference && (ch.reference.payment || ch.reference.track)) || ch.id).slice(0, 40), method: "benefitpay", paidAt: new Date().toISOString(), source: "tap", ...(ch.live_mode === false || payTest(env) ? { test: true } : {}) };
    try { await insertRecord(D, shop, "online_payments", ok); } catch (e) { if (e.status !== 409) throw e; } // 409 = already recorded
    return "paid";
  }
  return ["INITIATED", "IN_PROGRESS", "PENDING", ""].includes(status) ? "pending" : "failed";
}
async function payIntent(D, shop, id) {
  if (!/^pay_[A-Za-z0-9]{16,40}$/.test(String(id || ""))) return null;
  return (await records(D, shop, "online_payments", `&record_id=eq.${enc(id)}&limit=1`))[0] || null;
}

/* ===================== actions ===================== */
async function act(action, body, env, f, base) {
  const D = db(env, f);
  const shop = await shopId(env, D);
  if (!shop) return json(500, { error: "no shop" });
  const lang = body.lang === "en" ? "en" : "ar";

  if (action === "catalog") {
    const [settings, profile, garments] = await Promise.all([doc(D, shop, "settings"), doc(D, shop, "profile"), records(D, shop, "custom_garments")]);
    return json(200, catalog(settings, profile, garments, lang));
  }

  if (action === "login_start") {
    const n = new Uint32Array(1); crypto.getRandomValues(n);
    const code = `997-${String(n[0] % 1000000).padStart(6, "0")}`, exp = Date.now() + LOGIN_TTL_MS;
    const nonce = `${exp}.${await hmac(env, `l:${code}:${exp}`)}`;
    const profile = await doc(D, shop, "profile");
    let num = digits(env.WA_SHOP_NUMBER || profile.whatsapp || profile.phone || "97339599902");
    if (num.length === 8) num = "973" + num;
    const text = `رمز دخول تطبيق مغسلة 997: ${code}`;
    return json(200, { code, nonce, expiresAt: exp, shopNumber: num, text, link: `https://wa.me/${num}?text=${enc(text)}` });
  }

  if (action === "login_check") {
    const code = String(body.code || ""), [expS, sig] = String(body.nonce || "").split("."), exp = Number(expS);
    if (!/^997-\d{6}$/.test(code) || !exp || !sig || !sameText(sig, await hmac(env, `l:${code}:${exp}`))) return json(400, { error: "bad code" });
    if (Date.now() > exp) return json(410, { error: "expired" });
    const since = new Date(exp - LOGIN_TTL_MS - 60e3).toISOString();
    const six = code.slice(4);
    const msgs = await D.get(`wa_messages?shop_id=eq.${shop}&dir=eq.in&body=ilike.*${six}*&at=gte.${enc(since)}&select=phone,body,at&order=at.desc&limit=5`);
    const hit = (msgs || []).find((m) => new RegExp(`997[-\\s]?${six}`).test(String(m.body || "")));
    if (!hit) return json(200, { ok: false, waiting: true });
    return json(200, await sessionFor(env, D, shop, digits(hit.phone), body.name));
  }

  // one-tap sign-in: the WhatsApp assistant sent this customer a personal link (?t=…) to their own WhatsApp,
  // so opening it proves the phone like the code does. Signed, 30 minutes, and usable once.
  if (action === "link_login") {
    const link = await readLink(env, body.t);
    if (!link) return json(400, { error: "bad link" });
    if (Date.now() > link.exp) return json(410, { error: "expired" });
    const tag = `[#${link.n}]`;
    const used = await D.get(`wa_messages?shop_id=eq.${shop}&phone=eq.${link.p}&dir=eq.note&body=like.*${enc(tag)}*&select=id&limit=1`);
    if (used && used.length) return json(410, { error: "used" });
    const out = await sessionFor(env, D, shop, link.p, "");
    await D.post("wa_messages", { shop_id: shop, phone: link.p, dir: "note", who: "app", body: `📱 دخل تطبيق العملاء برابط واتساب ${tag}` }).catch(() => {});
    return json(200, out);
  }

  // personal app link: the system puts https://…/app/?k=<key> in its WhatsApp messages and shows it as a QR in the shop.
  // The key is random (128 bit), lives on the customer's file (appKey), is renewed by the system and can be reset by staff.
  if (action === "key_login") {
    const k = String(body.k || "");
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(k)) return json(400, { error: "bad link" });
    const c = (await records(D, shop, "customers", `&data->>appKey=eq.${enc(k)}&limit=1`))[0];
    if (!c || !c.appKey || c.appKey !== k) return json(410, { error: "expired" });
    const at = Date.parse(c.appKeyAt || "");
    if (!at || Date.now() - at > KEY_DAYS * 86400e3) return json(410, { error: "expired" });
    let phone = digits(c.phone); if (phone.length === 8) phone = "973" + phone;
    if (!/^\d{8,15}$/.test(phone)) return json(400, { error: "bad link" });
    const token = await signToken(env, { c: c.id, p: digits(c.phone), exp: Date.now() + SESSION_DAYS * 86400e3 });
    await D.post("wa_messages", { shop_id: shop, phone, dir: "note", who: "app", body: "📱 دخل تطبيق العملاء برابطه الشخصي" }).catch(() => {});
    return json(200, { ok: true, token, customer: { id: c.id, name: c.name, phone } });
  }

  if (action === "pay_info") { const on = payOn(env) && (!payTest(env) || body.test === true); return json(200, { on, test: on && payTest(env), methods: on ? ["benefitpay"] : [] }); }

  // ---- everything below needs a signed-in customer ----
  const tok = await readToken(env, body.token);
  if (!tok) return json(401, { error: "sign in" });
  const cust = (await records(D, shop, "customers", `&data->>id=eq.${enc(tok.c)}&limit=1`))[0];
  if (!cust || digits(cust.phone) !== tok.p) return json(401, { error: "sign in" });
  const today = bhToday();



  if (action === "pay_start") {
    if (!payOn(env)) return json(503, { error: "payments off" });
    const target = { kind: body.kind === "package" ? "package" : body.kind === "order" ? "order" : "owed", packageId: String(body.packageId || ""), orderId: String(body.orderId || "") };
    const [settings, m] = await Promise.all([doc(D, shop, "settings"), mine(D, shop, cust, false)]);
    const t = payTarget(target, settings, m.sum, m);
    if (t.error) return json(400, { error: t.error });
    if (t.amount < PAY_MIN || t.amount > PAY_MAX) return json(400, { error: "amount out of range" });
    const rnd = new Uint8Array(12); crypto.getRandomValues(rnd);
    const id = "pay_" + [...rnd].map((b) => b.toString(16).padStart(2, "0")).join("");
    let local = digits(cust.phone); if (local.startsWith("973") && local.length === 11) local = local.slice(3);
    const fnUrl = `${env.SUPABASE_URL}/functions/v1/customer-api?tap=1`;
    const ch = await tap(env, f, "/charges", {
      amount: t.amount, currency: "BHD", customer_initiated: true, threeDSecure: true, save_card: false,
      description: `997 Laundry — ${t.label}`, statement_descriptor: "997 Laundry",
      reference: { transaction: id, order: id }, metadata: { pay: id, c: cust.id },
      receipt: { email: false, sms: false },
      customer: { first_name: String(cust.name || "Customer").slice(0, 40), phone: { country_code: "973", number: local } },
      source: { id: "src_benefitpay" },
      post: { url: fnUrl }, redirect: { url: `${base}app/?pay=${id}` },
    });
    const url = ch && ch.transaction && ch.transaction.url;
    if (!ch.id || !url || !/^https:\/\/[a-z0-9.-]*tap\.company\//i.test(url)) return json(502, { error: "gateway" });
    await insertRecord(D, shop, "online_payments", { id, kind: "intent", customerId: cust.id, customerName: cust.name, target: t.kind, packageId: t.packageId || "", packageName: t.packageName || "", orderId: t.orderId || "", orderNumber: t.orderNumber || "",
      pieces: t.pieces || 0, offerId: t.offerId || "", amount: t.amount, chargeId: ch.id, createdAt: new Date().toISOString(), source: "app" });
    return json(200, { ok: true, id, url, amount: t.amount });
  }

  if (action === "pay_check") {
    const intent = await payIntent(D, shop, body.id);
    if (!intent || intent.kind !== "intent" || intent.customerId !== cust.id) return json(404, { error: "not found" });
    const done = (await records(D, shop, "online_payments", `&record_id=eq.${enc(intent.id + "_ok")}&limit=1`))[0];
    if (done) return json(200, { status: "paid", amount: intent.amount, target: intent.target, packageName: intent.packageName || "", orderNumber: intent.orderNumber || "" });
    if (!payOn(env)) return json(200, { status: "pending", amount: intent.amount });
    const status = await settlePay(D, shop, env, f, intent);
    return json(200, { status, amount: intent.amount, target: intent.target, packageName: intent.packageName || "", orderNumber: intent.orderNumber || "" });
  }

  if (action === "home" || action === "me") {
    const [settings, garments, m, reqs] = await Promise.all([doc(D, shop, "settings"), records(D, shop, "custom_garments"), mine(D, shop, cust, true),
      records(D, shop, "suspended_orders", `&data->>customerId=eq.${enc(cust.id)}`)]);
    const { orders, ledger, pkgs, sum, rowOf } = m;
    const dlv = dlvCfg(settings), bal = r3(Number(cust.balance) || 0);
    const live = orders.filter((o) => o.status !== "cancelled").sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const renew = tok.exp - Date.now() < (SESSION_DAYS - RENEW_AFTER_DAYS) * 86400e3 ? await signToken(env, { c: cust.id, p: tok.p, exp: Date.now() + SESSION_DAYS * 86400e3 }) : undefined;
    const usage = FIN.packageUsage(pkgs, orders, cust.id);
    return json(200, {
      renew,
      customer: { id: cust.id, name: cust.name, phone: digits(cust.phone), area: cust.area || "", address: cust.address || "", since: cust.createdAt || "" },
      // the customer file's own figures: debt (on account) + due now (ready, not paid) = owed now; in progress = to pay on pickup
      balance: bal, debt: sum.debt, credit: sum.prepaid, dueNow: sum.dueNow, inProgress: sum.inProgress, owedTotal: sum.totalOwed,
      stats: { orders: sum.ordersCount, spent: sum.totalSpent, paid: sum.totalPaid, open: sum.counts.open, ready: sum.counts.ready, delivered: sum.counts.delivered,
        pieces: live.reduce((a, o) => a + (o.items || []).reduce((n, it) => n + (Number(it.qty) || 0), 0), 0) },
      active: live.filter((o) => o.status !== "delivered").map((o) => orderView(o, garments, base, false, rowOf[o.id])),
      recent: live.filter((o) => o.status === "delivered").slice(0, 10).map((o) => orderView(o, garments, base, false, rowOf[o.id])),
      packages: usage.filter((u) => u.remaining > 0).map((u) => packageView(u, dlv, today)),
      requests: reqs.filter((r) => r.kind === "pickup" || r.kind === "dropreq").map((r) => ({ id: r.id, kind: r.kind, date: r.date || "", slot: r.slot || "", address: r.address || "", status: r.status || "new", confirmed: !r.needsConfirm, orderNumber: r.orderNumber || "", urgent: !!r.urgent })),
      loyalty: loyaltyOf(cust, orders, ledger, pkgs, settings, today),
    });
  }

  if (action === "orders") {
    const [garments, m] = await Promise.all([records(D, shop, "custom_garments"), mine(D, shop, cust, false)]);
    return json(200, { orders: m.orders.filter((o) => o.status !== "cancelled").sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 200).map((o) => orderView(o, garments, base, false, m.rowOf[o.id])) });
  }

  if (action === "order") {
    const [garments, m] = await Promise.all([records(D, shop, "custom_garments"), mine(D, shop, cust, false)]);
    const o = m.orders.find((x) => x.id === String(body.id || ""));
    if (!o || o.customerId !== cust.id) return json(404, { error: "not found" });
    return json(200, { order: orderView(o, garments, base, true, m.rowOf[o.id]) });
  }

  if (action === "packages") {
    const [settings, m] = await Promise.all([doc(D, shop, "settings"), mine(D, shop, cust, true)]);
    const dlv = dlvCfg(settings);
    return json(200, { packages: FIN.packageUsage(m.pkgs, m.orders, cust.id).map((u) => packageView(u, dlv, today)) });
  }

  if (action === "book_pickup") {
    const urgent = body.urgent === true; // ⚡ at the earliest time today, cleaned as urgent
    const date = urgent ? today : /^\d{4}-\d{2}-\d{2}$/.test(String(body.date || "")) ? body.date : today;
    if (date < today || date > addDays(today, 30)) return json(400, { error: "bad date" });
    const slot = SLOTS.includes(body.slot) ? body.slot : "evening";
    const area = clean(body.area, 60), addr = clean(body.address, 240), loc = /^-?\d{1,2}\.\d+,-?\d{1,3}\.\d+$/.test(String(body.location || "")) ? String(body.location) : "";
    const address = [area, addr, loc ? `https://maps.google.com/?q=${loc}` : ""].filter(Boolean).join(" — ") || [cust.area, cust.address].filter(Boolean).join(" — ");
    if (!address) return json(400, { error: "address" });
    const open = (await records(D, shop, "suspended_orders", `&data->>customerId=eq.${enc(cust.id)}&data->>kind=eq.pickup`))[0];
    if (open) return json(200, { ok: true, already: true, request: { id: open.id, date: open.date || "", slot: open.slot || "", address: open.address || "" } });
    const now = new Date().toISOString(), id = uid();
    const req = { id, kind: "pickup", source: "app", needsConfirm: true, customerId: cust.id, customerName: cust.name, address, date, slot, drop: body.drop !== false,
      ...(urgent ? { urgent: true } : {}), notes: [urgent ? "⚡ مستعجل — استلام بأقرب وقت وتنظيف مستعجل" : "", clean(body.notes, 300)].filter(Boolean).join(" · "), status: "new", items: [], extras: [], createdAt: now, suspendedAt: now, createdBy: "التطبيق" };
    await insertRecord(D, shop, "suspended_orders", req);
    return json(200, { ok: true, request: { id, date, slot, address, urgent } });
  }

  if (action === "request_delivery") {
    const o = (await records(D, shop, "orders", `&data->>id=eq.${enc(String(body.orderId || ""))}&limit=1`))[0];
    if (!o || o.customerId !== cust.id || ["delivered", "cancelled"].includes(o.status)) return json(404, { error: "not found" });
    const urgent = body.urgent === true; // ⚡ deliver at the earliest time today
    const date = urgent ? today : /^\d{4}-\d{2}-\d{2}$/.test(String(body.date || "")) ? body.date : today;
    if (date < today || date > addDays(today, 30)) return json(400, { error: "bad date" });
    const slot = SLOTS.includes(body.slot) ? body.slot : "evening";
    const loc = /^-?\d{1,2}\.\d+,-?\d{1,3}\.\d+$/.test(String(body.location || "")) ? String(body.location) : "";
    const address = [clean(body.area, 60), clean(body.address, 240), loc ? `https://maps.google.com/?q=${loc}` : ""].filter(Boolean).join(" — ") || (o.delivery && o.delivery.address) || [cust.area, cust.address].filter(Boolean).join(" — ");
    if (!address) return json(400, { error: "address" });
    const dup = (await records(D, shop, "suspended_orders", `&data->>customerId=eq.${enc(cust.id)}&data->>kind=eq.dropreq`)).find((r) => r.orderId === o.id);
    if (dup) return json(200, { ok: true, already: true });
    const now = new Date().toISOString(), id = uid();
    await insertRecord(D, shop, "suspended_orders", { id, kind: "dropreq", source: "app", needsConfirm: true, customerId: cust.id, customerName: cust.name, orderId: o.id, orderNumber: o.number,
      address, date, slot, ...(urgent ? { urgent: true } : {}), notes: [urgent ? "⚡ توصيل مستعجل — بأقرب وقت" : "", clean(body.notes, 300)].filter(Boolean).join(" · "), status: "new", items: [], extras: [], createdAt: now, suspendedAt: now, createdBy: "التطبيق" });
    return json(200, { ok: true, urgent });
  }

  if (action === "feedback") {
    const rating = Math.max(1, Math.min(5, Math.round(Number(body.rating) || 0)));
    const msg = clean(body.message, 1000);
    if (!body.rating && !msg) return json(400, { error: "empty" });
    const o = body.orderId ? (await records(D, shop, "orders", `&data->>id=eq.${enc(String(body.orderId))}&limit=1`))[0] : null;
    const note = `${rating <= 2 ? "⚠️ تقييم منخفض" : "⭐ تقييم"} من تطبيق العملاء: ${"★".repeat(rating)}${"☆".repeat(5 - rating)}${o && o.customerId === cust.id ? ` — طلب #${o.number}` : ""}${msg ? ` — ${msg}` : ""}`;
    // shows in the system's WhatsApp inbox on this customer's chat (staff see it with the conversation)
    const phone = digits(cust.phone);
    await D.post("wa_messages", { shop_id: shop, phone, dir: "note", who: "app", body: note.slice(0, 4000) });
    try { await D.post("wa_threads", { shop_id: shop, phone, name: cust.name, customer_id: cust.id, last_text: note.slice(0, 200), last_at: new Date().toISOString(), unread: 1, waiting: rating <= 3, flag: rating <= 2 ? "complaint" : null }); } catch (e) { /* the chat exists already */ }
    return json(200, { ok: true });
  }

  return json(400, { error: "unknown action" });
}

export async function handle(req, env, deps) {
  deps = deps || {};
  const f = deps.fetch || fetch;
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json(405, { error: "POST only" });
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return json(500, { error: "server not configured" });
  let body = {};
  try { body = await req.json(); } catch (e) { return json(400, { error: "bad json" }); }
  // Tap's webhook (post.url): only the charge id is used — the charge is read back from Tap before anything is recorded
  if (new URL(req.url).searchParams.get("tap") === "1") {
    try {
      const chId = String(body.id || "");
      if (!/^chg_[A-Za-z0-9_]{8,80}$/.test(chId) || !payOn(env)) return json(200, { ok: true });
      const D = db(env, f), shop = await shopId(env, D);
      const ch = await tap(env, f, `/charges/${encodeURIComponent(chId)}`);
      const intent = ch && ch.metadata ? await payIntent(D, shop, ch.metadata.pay) : null;
      if (intent && intent.kind === "intent" && intent.chargeId === chId) await settlePay(D, shop, env, f, intent);
    } catch (e) { console.error("tap webhook", e && e.message); }
    return json(200, { ok: true });
  }
  if (!body.token) body.token = req.headers.get("x-customer-token") || "";
  const base = env.SITE_URL || "https://997-laundry.github.io/";
  try { return await act(String(body.action || ""), body, env, f, base.endsWith("/") ? base : base + "/"); }
  catch (e) { console.error("customer-api", e && e.message); return json(500, { error: "server error" }); }
}

if (typeof Deno !== "undefined" && Deno.serve) {
  Deno.serve((req) => handle(req, { SUPABASE_URL: Deno.env.get("SUPABASE_URL"), SUPABASE_SERVICE_ROLE_KEY: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), CUSTOMER_TOKEN_SECRET: Deno.env.get("CUSTOMER_TOKEN_SECRET"), WA_SHOP_NUMBER: Deno.env.get("WA_SHOP_NUMBER"), WA_SHOP_ID: Deno.env.get("WA_SHOP_ID"), SITE_URL: Deno.env.get("SITE_URL"), TAP_SECRET_KEY: Deno.env.get("TAP_SECRET_KEY") }));
}
