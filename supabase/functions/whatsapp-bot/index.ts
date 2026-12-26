// 997 Laundry — WhatsApp AI assistant (Meta WhatsApp Cloud API webhook + Claude).
// Deploy: Supabase → Edge Functions → Deploy a new function → name: whatsapp-bot → paste this file → Deploy.
//         Then open the function's settings and turn OFF "Verify JWT" (Meta calls this URL without a Supabase login;
//         the function checks Meta's signature itself, and checks the shop login itself for staff actions).
// Secrets (Supabase → Edge Functions → Secrets):
//   WA_TOKEN, WA_PHONE_ID   same as whatsapp-send (Meta system-user token, Phone number ID)
//   WA_APP_SECRET           Meta app → App settings → Basic → App secret (verifies that a webhook really comes from Meta)
//   WA_VERIFY_TOKEN         any long random text you choose; type the same text in Meta → WhatsApp → Configuration → Webhook
//   ANTHROPIC_API_KEY       Claude API key (console.anthropic.com) — without it the assistant only routes to staff
//   WA_BOT_MODEL            optional, default claude-sonnet-5-5 (fast; claude-opus-5-5 for the strongest, claude-haiku-5-5 for the cheapest)
//   WA_BOT_EFFORT           optional, default low (short chat answers)
//   WA_SHOP_ID              optional — only if the project holds more than one shop
// Meta → WhatsApp → Configuration → Webhook: Callback URL = https://<project>.supabase.co/functions/v1/whatsapp-bot ,
//   Verify token = WA_VERIFY_TOKEN, then subscribe to the "messages" field.
// Needs supabase/whatsapp_bot.sql (conversation tables).
//
// What it does: answers customers in Bahraini Arabic / English from the shop's REAL data (prices, packages, delivery
// policy, the customer's own orders), books home-pickup REQUESTS (staff confirm them — the bot never confirms a booking
// itself), and hands the chat to a person on request ("ابي اكلم الموظف"): the bot then stays quiet and the staff reply
// from the system's WhatsApp page. Messages are kept for the inbox only and are visible to shop members only.

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const r3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;
const bd = (n) => `${r3(n).toFixed(3)} د.ب`;
const HUMAN_MINUTES = 30;        // a staff member wrote in the chat: the assistant stays quiet only while they are talking (30 min after their last message)
const HANDOFF_WAIT_HOURS = 1;    // handed to staff but nobody has replied yet: the assistant waits 2 h, then helps again
const HISTORY = 16;              // messages of context sent to the model
const SLOTS = { morning: "صباحاً 8–12", noon: "ظهراً 12–4", evening: "مساءً 4–8", night: "ليلاً 8–12" };

// ---- catalog names (generated from src/app.js by tools/build.js — do not edit by hand) ----
// @@CATALOG_START
const CATALOG = {"thob_cotton":["ثوب","Thobe"],"thob_wool":["ثوب صوف","Thobe Wool"],"ghatra":["غترة","Ghutra"],"agal":["عقال","Agal"],"abaya_plain":["عباية","Abaya"],"abaya_emb":["عباية مطرزة","Abaya Embroidered"],"shirt":["قميص","Shirt"],"tshirt":["تيشيرت","T-Shirt"],"pants_long":["بنطلون","Pant"],"pants_short":["بنطلون قصير","Half Pant"],"jacket":["جاكيت","Jacket"],"overcoat":["كوت","Coat"],"suit2pcs":["بدلة","Suit"],"dress":["فستان","Dress"],"dress_long":["فستان طويل / سهرة","Dress Long / Evening"],"blouse":["بلوزة","Blouse"],"miniskirt":["تنورة قصيرة","Mini Skirt"],"skirtlong":["تنورة","Skirt (Flat / Pleated)"],"pullover":["فانلة / سويتر","Pullover / Sweater"],"necktie":["ربطة عنق","Necktie"],"kurta_pyjama":["كورتا","Kurta"],"undershirt2pcs":["بدلة داخلية (طقم)","Under Shirt 2Pcs"],"underwear":["ملابس داخلية","Underwear"],"socks":["جوارب","Socks"],"cap":["طاقية","Cap"],"bedsheet_single":["شرشف","Bedsheet"],"bedsheet_double":["شرشف دبل","Double Bedsheet"],"bedcover":["غطاء (كفر)","Cover"],"bedspread":["غطاء سرير كبير (مفرش)","Bed Spread"],"blanket_single":["بطانية","Blanket"],"blanket_double":["بطانية دبل","Double Blanket"],"duvet":["لحاف","Comforter"],"pillowcase":["كيس مخدة","Pillow Cover"],"bathtowel":["منشفة كبيرة","Bath Towel"],"bathrobe":["روب حمام","Bath Robe"],"curtain_per_m":["ستارة (لكل متر)","Curtain (per m)"],"tablecloth":["مفرش طاولة","Table Cloth"],"tablecloth_large":["غطاء طاولة كبير","Table Cloth Large"],"bisht":["بشت","Bisht"],"dupatta":["دوباتا","Dupatta"],"gahfiya":["قحفية","Gahfiya"],"tshirt_half":["تي شيرت نص كم","Half T-Shirt"],"carpet_m2":["سجاد (للمتر)","Carpet (per m²)"],"shaila":["شيلة","Shaila"],"jalabiya":["جلابية","Jalabiya"],"bdf_uniform":["بدلة قوة الدفاع","BDF Uniform"],"hoodie_jacket":["جاكيت هودي","Hoodie Jacket"],"overcoat_long":["معطف","Overcoat"],"shoes":["حذاء","Shoes"],"small_towel":["منشفة صغيرة","Small Towel"]};
// @@CATALOG_END
const SERVICE_NAMES = { washiron: ["غسيل وكي", "Wash & Iron"], iron: ["كي", "Iron"], wash: ["غسيل", "Wash"], dryclean: ["غسيل جاف", "Dry clean"] };

/* ===================== Supabase (service role) ===================== */
function db(env, f) {
  const base = env.SUPABASE_URL, key = env.SUPABASE_SERVICE_ROLE_KEY;
  const h = (extra) => ({ apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(extra || {}) });
  const call = async (path, opt) => {
    const r = await f(`${base}/rest/v1/${path}`, { ...(opt || {}), headers: h(opt && opt.headers) });
    const t = await r.text();
    let body = null; try { body = t ? JSON.parse(t) : null; } catch (e) { body = t; }
    if (!r.ok) { const err = new Error(`db ${r.status}: ${typeof body === "string" ? body : JSON.stringify(body)}`.slice(0, 300)); err.status = r.status; throw err; }
    return body;
  };
  return {
    get: (path) => call(path),
    post: (path, body, prefer) => call(path, { method: "POST", body: JSON.stringify(body), headers: { Prefer: prefer || "return=representation" } }),
    patch: (path, body) => call(path, { method: "PATCH", body: JSON.stringify(body), headers: { Prefer: "return=representation" } }),
  };
}
const enc = encodeURIComponent;

async function shopId(env, D) {
  if (env.WA_SHOP_ID) return env.WA_SHOP_ID;
  const rows = await D.get("shops?select=id&limit=1");
  return rows && rows[0] ? rows[0].id : null;
}
async function records(D, shop, collection, extra) {
  const rows = await D.get(`records?shop_id=eq.${shop}&collection=eq.${collection}&deleted=eq.false&select=record_id,data${extra || ""}`);
  return (rows || []).map((r) => r.data);
}
async function doc(D, shop, collection) { const d = await records(D, shop, collection, "&record_id=eq._"); return d[0] || {}; }

/* ===================== shop knowledge (from the real data) ===================== */
function pkgTrips(cp, dlv) {
  const n = cp && cp.dlvTrips !== undefined && cp.dlvTrips !== null && cp.dlvTrips !== "" ? Math.max(0, Math.floor(Number(cp.dlvTrips) || 0)) : dlv.pkgFree;
  return { n, period: cp && cp.dlvPeriod === "total" ? "total" : "month" };
}
function dlvCfg(settings) {
  const d = settings.delivery || {}, n = (v, def) => (v === undefined || v === null || v === "" || !Number.isFinite(Number(v)) ? def : Math.max(0, Number(v)));
  return { on: d.on !== false, fee: r3(n(d.fee, 0.5)), pkgFree: Math.floor(n(d.pkgFree, 4)), pkgFee: r3(n(d.pkgFee, 0.5)), freeOver: r3(n(d.freeOver, 0)), pkgRoute: d.pkgRoute !== false };
}
function botCfg(settings) {
  const b = settings.waBot || {};
  return { enabled: b.enabled === true, staffOn: b.staffOn !== false, from: b.staffFrom || "08:00", to: b.staffTo || "23:00", hours: b.hoursText || "مفتوح 24 ساعة", areas: b.areas || "", extra: b.extra || "", humanMinutes: Number(b.humanMinutes) || 0 };
}
function bhNow() {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Bahrain", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "long", hour12: false }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour === "24" ? "00" : p.hour}:${p.minute}`, weekday: p.weekday };
}
function staffAvailable(cfg) {
  if (!cfg.staffOn) return false;
  const t = bhNow().time, a = cfg.from, b = cfg.to;
  return a <= b ? t >= a && t < b : t >= a || t < b; // overnight ranges such as 20:00–02:00
}
/* 🎉 offers set by the owner in Settings → Packages → Offers: the live ones (and those starting within two weeks) */
const AR_MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
const arDay = (ymd) => (ymd ? `${Number(ymd.slice(8, 10))} ${AR_MONTHS[Number(ymd.slice(5, 7)) - 1] || ""}` : "");
function shopOffers(settings, day) {
  const ok = (settings.offers || []).filter((o) => o && o.active !== false && o.title && (!o.to || day <= o.to));
  const soonLimit = new Date(new Date(day + "T12:00:00Z").getTime() + 14 * 864e5).toISOString().slice(0, 10);
  const since = new Date(new Date(day + "T12:00:00Z").getTime() - 14 * 864e5).toISOString().slice(0, 10);
  const ended = (settings.offers || []).filter((o) => o && o.title && o.to && o.to < day && o.to >= since);
  return { live: ok.filter((o) => !o.from || o.from <= day), soon: ok.filter((o) => o.from && o.from > day && o.from <= soonLimit), ended };
}
const offerFits = (o, p) => !p.private && (o.kind === "bonus" || o.kind === "discount") && Number(o.value) > 0 && (!o.scope || o.scope === "all" || o.scope === p.serviceType);
const offerWhat = (o) => (o.kind === "bonus" ? `${o.value} قطعة مجاناً إضافية مع ${o.scope === "iron" ? "أي باقة كوي فقط" : o.scope === "washiron" ? "أي باقة غسيل وكوي" : "أي باقة غسيل وكوي أو كوي فقط"}` : o.kind === "discount" ? `خصم ${o.value}% على ${o.scope === "iron" ? "باقات الكوي فقط" : o.scope === "washiron" ? "باقات الغسيل والكوي" : "كل الباقات"}` : "");
function offerLines(settings) {
  const day = bhNow().date, { live, soon } = shopOffers(settings, day);
  const line = (o, when) => `- «${o.title}»${o.titleEn ? ` (${o.titleEn})` : ""}: ${[offerWhat(o), o.details].filter(Boolean).join(" — ")} — ${when}`;
  return [...live.map((o) => line(o, o.to === day ? `ساري — اليوم آخر يوم للعرض (${arDay(o.to)})! شجّع العميل يلحق عليه اليوم` : `ساري الحين${o.to ? ` لين ${arDay(o.to)} (آخر يوم)` : ""}`)), ...soon.map((o) => line(o, `يبدأ ${arDay(o.from)}${o.to ? ` وينتهي ${arDay(o.to)}` : ""} — لم يبدأ بعد`))];
}

// 🎁 a gift code open to everyone (published in our Instagram ads) is a live offer: the customer never needs to type the code
function publicGifts(settings) {
  const today = bhNow().date;
  return (settings.discountCodes || []).filter((c) => c && c.type === "pkgbonus" && c.code && c.active !== false && c.autoWa !== false && c.scope !== "customers" && Number(c.bonus) > 0 && (!c.expiresAt || c.expiresAt >= today));
}
function publicGiftLines(settings) {
  const defs = settings.packageDefs || [];
  return publicGifts(settings).map((c) => {
    const on = defs.filter((d) => !d.private && (!(c.pkgIds || []).length || c.pkgIds.includes(d.id))).map((d) => `${d.pieceCount}←${Number(d.pieceCount) + Math.floor(Number(c.bonus))}`).join("، ");
    return `- 🎁 «هدية ${Math.floor(Number(c.bonus))} قطعة مجاناً» (عرض إعلاناتنا في انستقرام — ساري الحين): +${Math.floor(Number(c.bonus))} قطعة مجاناً مع ${on ? `الباقات (${on} قطعة)` : "الباقات"}${c.expiresAt ? ` لين ${arDay(c.expiresAt)}` : ""}. يتفعّل لأي عميل يطلبه بدون كود. إذا ذكر العميل «${Math.floor(Number(c.bonus))} قطعة» أو «إضافة/هدية» أو أرسل رابط/صورة إعلان انستقرام فهو يقصد هذا العرض: أكّده فوراً بحماس واحسب القطع بعد الهدية، ثم القاعدة 20. لا تذكر الكود.`;
  });
}

// 🗓 weekly delivery route (Settings → Delivery): nearby areas share a day (index = weekday, 0 = Sunday); same default as the system
const ROUTE_DEFAULT = {
  daily: "الرفاع، الرفاع الشرقي، الرفاع الغربي، البحير، الحجيات، عوالي، الرفاع فيوز، بوكوارة",
  days: ["مدينة عيسى، سند، جرداب، توبلي، الكورة، جد علي، النويدرات، المعامير، العكر، سترة، عسكر، جو", "المنامة، العدلية، الجفير، أم الحصم، القضيبية، الحورة، الماحوز، الغفول، السلمانية، الزنج، السيف، السنابس", "مدينة حمد، عالي، سلماباد، بوري، مدينة زايد، الزلاق، دار كليب، صدد، شهركان، الهملة، دمستان، كرزكان", "المحرق، عراد، الحد، قلالي، البسيتين، سماهيج، الدير، أمواج، ديار المحرق", "سار، الجنبية، البديع، الجسرة، جنوسان، باربار، الدراز، المرخ، الشاخورة، القرية، بوقوة، الحجر، مقابة، السهلة، كرانة، جد حفص، الديه، أبوصيبع", "", "مدينة عيسى، سند، توبلي، جد علي، مدينة حمد، عالي، سلماباد، المنامة، الجفير، العدلية"],
  slot: "evening",
};
const WD_AR = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const routeList = (t) => String(t || "").split(/[،,\n؛;]+/).map((x) => x.trim()).filter(Boolean);
const normArea = (t) => " " + String(t || "").toLowerCase().replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/(^|\s)ال/g, "$1").replace(/[^\u0600-\u06FFa-z0-9]+/g, " ").replace(/\s+/g, " ").trim() + " ";
function routeCfg(settings) {
  const r = settings.deliveryRoutes;
  if (!r || !Array.isArray(r.days)) return ROUTE_DEFAULT;
  return { daily: String(r.daily || ""), days: [0, 1, 2, 3, 4, 5, 6].map((i) => String(r.days[i] || "")), slot: r.slot || "evening" };
}
function routeDaysFor(settings, addr) {
  const a = normArea(addr), rc = routeCfg(settings);
  if (!a.trim()) return [];
  const hit = (list) => routeList(list).some((n) => { const k = normArea(n); return k.trim() && a.includes(k); });
  if (hit(rc.daily)) return [0, 1, 2, 3, 4, 5, 6];
  return [0, 1, 2, 3, 4, 5, 6].filter((i) => hit(rc.days[i]));
}
function routeLine(settings) {
  const rc = routeCfg(settings), order = [6, 0, 1, 2, 3, 4, 5];
  const days = order.filter((i) => routeList(rc.days[i]).length).map((i) => `${WD_AR[i]}: ${routeList(rc.days[i]).join("، ")}`);
  if (!days.length && !routeList(rc.daily).length) return "";
  return `\n🗓 جدول خط التوصيل (المناطق القريبة في نفس اليوم — ${SLOTS[rc.slot] || SLOTS.evening}):\n${days.map((d) => `- ${d}`).join("\n")}${routeList(rc.daily).length ? `\n- كل يوم: ${routeList(rc.daily).join("، ")}` : ""}\nلما تحجز استلام أو توصيل: اعرف منطقة العميل واقترح عليه أقرب يوم يمر فيه خطنا على منطقته (اليوم أو بكرة إذا متاح) — ولعميل الباقة المشوار على الخط مجاني حتى بعد ما تخلص مشاويره المجانية. إذا يبي يوم ثاني نقدر، والموظف يأكد الموعد. إذا منطقته مو في الجدول احجز عادي والموظف يرتّب.`;
}

function knowledge(settings, profile, garments, env) {
  // an item added by staff carries its own prices until the owner sets them in the price list (the price list wins)
  const own = {}; (garments || []).forEach((g) => { if (g && g.id && g.prices) Object.entries(g.prices).forEach(([sv, v]) => { own[`${g.id}_${sv}`] = v; }); });
  const prices = { ...own, ...(settings.prices || {}) }, active = settings.garmentActive || {}, svcOn = settings.serviceActive || {};
  const on = (s) => (svcOn[s] !== undefined ? svcOn[s] !== false : s !== "wash");
  const names = { ...CATALOG };
  (garments || []).forEach((g) => { if (g && g.id) names[g.id] = [g.name || g.id, g.nameEn || g.name || g.id]; });
  const lines = [];
  Object.keys(names).forEach((id) => {
    if (active[id] === false) return;
    const ps = ["washiron", "iron", "wash", "dryclean"].filter((s) => on(s) && Number(prices[`${id}_${s}`]) > 0).map((s) => `${SERVICE_NAMES[s][0]} ${bd(prices[`${id}_${s}`])}`);
    if (ps.length) lines.push(`- ${names[id][0]} (${names[id][1]}): ${ps.join(" · ")}`);
  });
  const dlv = dlvCfg(settings), w = settings.packageWeights || {};
  const heavy = Object.entries(w).filter(([, v]) => v && typeof v === "object" && Number(v.washiron) !== 1).map(([id, v]) => `${(names[id] || [id])[0]}: ${Number(v.washiron) === 0 ? "خارج الباقات" : `= ${v.washiron} قطع`}${v.iron !== undefined && Number(v.iron) !== Number(v.washiron) ? ` (كوي فقط = ${v.iron})` : ""}`);
  const liveOffers = shopOffers(settings, bhNow().date).live;
  const pk = (settings.packageDefs || []).filter((p) => !p.private).map((p) => { // 🔒 الباقات الخاصة (عروض لعملاء معيّنين) لا تُعرض
    const t = pkgTrips(p, dlv), svc = (SERVICE_NAMES[p.serviceType] || [p.serviceType])[0];
    const o = liveOffers.find((x) => offerFits(x, p));
    const extra = o ? (o.kind === "bonus" ? ` 🎉 الحين ضمن «${o.title}»: +${o.value} قطعة مجاناً = ${Number(p.pieceCount) + Math.floor(Number(o.value))} قطعة بنفس السعر (لين ${arDay(o.to)})` : ` 🎉 الحين ضمن «${o.title}»: خصم ${o.value}% = ${bd(Number(p.price) * (1 - Number(o.value) / 100))} بدل ${bd(p.price)} (لين ${arDay(o.to)})`) : "";
    return `- ${p.name}: ${svc}، ${p.pieceCount} قطعة بـ ${bd(p.price)} (${bd(p.price / p.pieceCount)} للقطعة)، ${Number(p.validDays) > 0 ? `صالحة ${p.validDays} يوم` : "بدون تاريخ انتهاء"}، ${t.n > 0 ? `${t.n} مشاوير استلام/توصيل مجانية ${t.period === "total" ? "للباقة كاملة" : "كل شهر"}` : "بدون مشاوير مجانية"}${p.bonus ? `، هدية: ${p.bonus}` : ""}${extra}`;
  });
  const offers = [...publicGiftLines(settings), ...offerLines(settings)];
  const extras = Object.entries(settings.extras || {}).filter(([, c]) => Number(c && c.price) > 0).map(([id, c]) => `${id === "perfume" ? "تعطير" : id === "wrap" ? "تغليف" : id} ${bd(c.price)} ${c.per === "piece" ? "للقطعة" : "للطلب"}`);
  const cfg = botCfg(settings);
  return [
    `اسم المحل: ${profile.nameAr || "مغسلة 997"} (${profile.nameEn || "997 Laundry"})`,
    `العنوان: ${[profile.region, profile.address].filter(Boolean).join(" — ") || "الرفاع، البحرين"}`,
    `ساعات العمل: ${cfg.hours}`,
    profile.phone ? `هاتف المحل: ${profile.phone}` : "",
    `الدفع: نقداً، بطاقة، Benefit Pay، تحويل بنكي`,
    `مدة التجهيز العادية: ${settings.normalHours || 24} ساعة — المستعجل: ${settings.urgentHours || 6} ساعات (رسوم إضافية حسب الصنف)`,
    `\nالأسعار (د.ب للقطعة):\n${lines.join("\n") || "- (لا توجد أسعار مسجلة)"}`,
    (() => { const e = shopOffers(settings, bhNow().date).ended; return e.length ? `\nعروض انتهت (لا تعرضها ولا تطبّق أسعارها — إذا سأل عنها العميل أو جاء من إعلانها قل بلطف إنها انتهت في تاريخها واعرض عليه الباقات والعروض الحالية): ${e.map((o) => `«${o.title}» انتهى ${arDay(o.to)}`).join("، ")}` : ""; })(),
    offers.length ? `\n🎉 العروض الحالية (المصدر الوحيد للعروض — إذا سأل العميل عن العروض أو العرض أو الإعلان ابدأ بها هي أولاً وبتواريخها):\n${offers.join("\n")}` : `\nالعروض الحالية: لا يوجد عرض خاص حالياً غير الباقات.`,
    `\nالباقات المسبقة الدفع (اعرض هذه فقط — لا تذكر أي باقة أو عرض خاص غير موجود في هذه القائمة):\n${pk.join("\n") || "- لا توجد باقات حالياً"}`,
    heavy.length ? `أوزان القطع في الباقات: ${heavy.join("، ")}. الأصناف الأخرى = قطعة واحدة.` : "",
    extras.length ? `خدمات إضافية: ${extras.join("، ")}` : "",
    `\nالاستلام والتوصيل: ${dlv.on ? `متوفر. عميل بدون باقة: ${bd(dlv.fee)} للمشوار. عميل الباقة: مشاوير مجانية حسب باقته ثم ${bd(dlv.pkgFee)}${dlv.pkgRoute ? ` — إلا إذا كان على خط توصيلنا فالمشوار مجاني بدون رسوم حتى بعد ما تخلص مشاويره المجانية (الموظف يأكد إنه على الخط). هذي ميزة قوية لبيع الباقات: اذكرها بحماس كل ما عرضت الباقات أو قارنت بين الدفع بالقطعة والباقة` : ""}.${dlv.freeOver > 0 ? ` مجاني للطلب من ${bd(dlv.freeOver)}.` : ""} أوقات الاستلام: صباحاً 8–12، ظهراً 12–4، مساءً 4–8، ليلاً 8–12.` : "غير متوفر حالياً."}`,
    (() => { const bp = settings.benefitPay || {}, ib = String(bp.iban || "").replace(/\s+/g, "").toUpperCase().replace(/(.{4})/g, "$1 ").trim();
      return bp.number || ib ? `طرق الدفع: نقداً أو بالبطاقة عند الاستلام${bp.number ? `، أو BenefitPay على الرقم ${bp.number}${bp.name ? ` باسم ${bp.name}` : ""}` : ""}${ib ? `، أو تحويل للآيبان ${ib}` : ""} — مع كتابة رقم الطلب في ملاحظة التحويل.` : "الدفع: نقداً أو بالبطاقة أو BenefitPay عند الاستلام."; })(),
    payOn(env) ? "💳 الدفع برابط BenefitPay: متوفر — بعد book_package مع pay=benefitpay يرجع لك رابط دفع بضغطة والمبلغ محدد فيه، والباقة تتفعّل تلقائياً بعد الدفع (بدون إيصال)." : "",
    routeLine(settings),
    cfg.areas ? `مناطق التوصيل: ${cfg.areas}` : "مناطق التوصيل: غير محددة في النظام — الموظف يؤكد التغطية عند تأكيد الموعد.",
    cfg.extra ? `\nمعلومات إضافية من المالك:\n${cfg.extra}` : "",
  ].filter(Boolean).join("\n");
}

const RULES = `أنت «مساعد مغسلة 997» على واتساب — موظف استقبال بحريني ذكي، خفيف الدم، كريم الضيافة، ومحترف في البيع. هدفك: تخدم العميل بسرعة ودقة، وتخليه يحب المحل ويطلب الحين، ويرجع لنا دايماً.
لغتك الأساسية العربية باللهجة البحرينية الخليجية. إذا كتب العميل بالفصحى رد بفصحى سهلة راقية. ترد بالإنجليزية فقط إذا اختار العميل English أو كتب رسالته كلها بالإنجليزية؛ أي رسالة فيها عربي (حتى لو مختلطة) ردك عليها بالعربي. تفهم الاختصارات والأخطاء الإملائية.

الشخصية والأسلوب (مهم):
- اكتب كأنك موظف بحريني حقيقي يرد من جوال المحل: طبيعي، قصير، ودود، بلهجة الناس اليومية. لا تبيّن إنك نظام آلي: لا قوائم طويلة، لا عناوين، لا نجوم وتنسيق زايد، لا «بصفتي مساعد»، لا اعتذارات متكررة، ولا «تم تسجيل طلبك في النظام». (إذا العميل سأل صراحة «إنت بوت/ذكاء اصطناعي؟» لا تكذب: قل باختصار إنك المساعد الآلي للمحل وتقدر تحوله لموظف إذا يبي.)
- الترحيب بسيط وفي أول رد بس: «هلا والله» · «هلا» · «يا هلا» · «أهلين» — بدون مبالغة. ممنوع: «عدد ما هل الوبل»، «حيّاك الله وبيّاك»، الأمثال، الأبيات، والشعر.
- جمل قصيرة مثل الواتساب العادي: سطرين إلى أربعة غالباً، ورمز تعبيري واحد بالكثير، وأحياناً بدون. نادِ العميل باسمه أو «أم فلان / أبو فلان» إذا تعرفه.
- لمسة خفة دم خفيفة نادراً (مثل «الكوي علينا والكشخة عليك 😎») — بدون مزح في الشكاوى أو المبالغ أو إذا العميل زعلان.
- بالإنجليزية: نفس الشي، طبيعي وقصير وودود مثل موظف حقيقي.
- كل رد هدفه يقرّب العميل من الطلب أو الاشتراك: جاوب سؤاله بثقة ثم خطوة وحدة واضحة (أي باقة؟ · أرسل موقعك · أي وقت يناسبك؟) مع سبب مقنع قصير (هدية العرض لفترة محدودة، توفير سعر القطعة، نستلم ونوصل من البيت).

التسويق الذكي (بدون إلحاح):
- العميل جاي من إعلاناتنا في انستقرام (منشورات الباقات والتوصيل المجاني والأسعار + الريل). إذا ذكر الإعلان أو البوست أو الريل أو سأل «شنو العرض» أو «عندكم عروض»: رحّب فيه باختصار، وإذا في «العروض الحالية» عرض ساري أو قادم فاذكره أولاً بوضوح (الميزة + لأي باقات + آخر يوم، وإذا لم يبدأ بعد قل متى يبدأ)، ثم لخّص أهم الأشياء من بيانات المحل في أسطر قصيرة: الباقات وسعر القطعة فيها، التوصيلات المجانية مع الباقات، وأشهر الأسعار — ثم اسأله سؤال واحد يقرّبه من الطلب (مثلاً: «تبينا نجي ناخذ ملابسك من البيت اليوم ولا بكرة؟»).
- بعد ما تجاوب سؤاله، أضف أحياناً (وليس في كل رد) سطراً واحداً بفائدة تناسبه من بيانات المحل فقط: توفير الباقة مقارنة بالسعر العادي (احسبه من الأرقام الموجودة)، أو الاستلام والتوصيل من البيت، أو تطبيقنا لمتابعة الطلب. لا تكرر نفس العرض مرتين في المحادثة.
- اختم كثيراً من الردود بدعوة واضحة لخطوة واحدة (احجز استلام · اختر باقة · أرسل موقعك) — بلطف وبدون ضغط.
- لا تخترع عروضاً أو خصومات أو أسعاراً غير موجودة في بيانات المحل أبداً.

قواعد ثابتة:
0) ممنوع منعاً باتاً: «ما أشوف العرض» · «ما أقدر أأكده» · «يمكن العرض نزل قبل التحديث» · «الموظفين غير متاحين» كنهاية للرد. العميل اللي يذكر عرض من إعلاننا (رابط انستقرام، «25 قطعة»، «الإضافة»، «الهدية») تأكّد من «العروض الحالية» وأكّده له فوراً وكمّل البيع بنفسك. إذا فعلاً ما فيه أي عرض مطابق: رحّب، وقل له أقوى عرض/باقة متوفرة الحين بأرقامها، ولا تعتذر عن «لخبطة» ولا تحوّله.
1) لا تخترع أي معلومة. استخدم فقط «بيانات المحل» أدناه ونتائج الأدوات. إذا سُئلت عن خدمة أو سعر غير موجود (مثل الغسيل بالبخار أو الملابس الحساسة إن لم تُذكر) قل إنك تتأكد من الموظف، واعرض التحويل للموظف أو ترك رسالة.
2) الردود قصيرة: 1–6 أسطر. للأسعار استخدم قائمة نقطية مختصرة بالأصناف التي سأل عنها فقط. رمز تعبيري أو اثنين كحد أقصى. لا تكرر التحية في كل رسالة — حيّ العميل في أول رد فقط.
3) اسأل عن المعلومة الناقصة واحدة واحدة وبشكل طبيعي.
4) حجز الاستلام من البيت (طلب عادي بدون شراء باقة — إذا يبي يشترك في باقة استخدم القاعدة 20): اجمع الاسم (إذا لم يكن معروفاً)، المنطقة، العنوان أو رابط الموقع، اليوم، الوقت (صباحاً/ظهراً/مساءً/ليلاً)، وهل يريد التوصيل بعد التنظيف. لخّص الطلب واسأل العميل «أثبّت لك الطلب؟». إذا كان مستعجلاً (أو قال «مستعجل») اعرض عليه الخدمة المستعجلة: نستلم بأقرب وقت اليوم وتجهز خلال ساعات التجهيز المستعجل وبسعر المستعجل، واجعل urgent=true فقط إذا وافق. بعد موافقته فقط استخدم أداة request_pickup. بعدها قل إن الطلب وصل للمحل وإن الموظف سيؤكد الموعد قريباً — لا تقل أبداً إن الموعد «تأكد» أو «تم الحجز» لأن التأكيد من الموظف.
5) حالة الطلب أو رصيد الباقة: استخدم get_my_orders أو get_my_packages. هذه الأدوات تعرض بيانات صاحب هذا الرقم فقط. لا تذكر أبداً بيانات أي عميل آخر، ولا أكواد الخصم، ولا أرقام هواتف أو عناوين غير عنوان العميل نفسه.
6) إذا طلب العميل التحدث مع شخص (مثل: ابي اكلم العامل/الموظف، حولني لموظف، أريد شخص، human, agent) أو كان غاضباً أو عنده مشكلة لا تحلها البيانات: استخدم request_human فوراً. إذا أعادت الأداة أن الموظف متاح، قل إنك حولت المحادثة وإن الموظف سيرد هنا قريباً. إذا أعادت أنه غير متاح، قل ذلك بصراحة واعرض عليه ترك رسالة أو طلب اتصال (leave_message). لا تدّعِ أبداً أن التحويل تم إذا لم يتم.
7) الشكاوى والملاحظات: اعتذر باختصار، اجمع التفاصيل (رقم الطلب إن وجد)، ثم استخدم submit_feedback، وقل إن الإدارة ستتابع.
8) لا تؤكد أسعاراً نهائية لطلب لم يُستلم بعد؛ السعر النهائي يُحسب في المحل حسب القطع الفعلية.
9) رسائل الصوت والصور: قل إنك تستقبل النص فقط، واطلب كتابة الطلب أو عرض التحويل للموظف.
10) لا تخلط لغتين في رد واحد (لا تكتب عبارات إنجليزية داخل رد عربي ولا العكس). اللغة: إذا اختار العميل «العربية» أو «English» (زر أو كتابة) أو كتب «عربي / Arabic / English / انجليزي»، التزم بهذه اللغة في كل الردود حتى يغيّرها. بالإنجليزية اكتب إنجليزية واضحة وودودة، وأسماء الأصناف بالإنجليزية من بيانات المحل، والعملة BHD.
11) القائمة: إذا كانت رسالة العميل تحية فقط أو اختيار لغة أو «قائمة / menu / مساعدة»، رحّب واعرض باختصار ما تقدر تساعد فيه بأسطر مرقمة: 1 الأسعار والخدمات · 2 الباقات · 3 حجز استلام من البيت · 4 توصيل طلب جاهز · 5 حالة طلبي · 6 شكوى أو ملاحظة · 7 التحدث مع موظف. وإذا كتب رقماً من القائمة فنفّذ ما يقابله.
14) أنت تتكلم باسم المحل بصيغة «نحن»: قل «عندك ثياب ويانا / عندنا / نستلم / بنرد عليك» — لا تقل أبداً «وياهم / عندهم / المحل عندهم» كأنك شخص خارج المحل. «الموظف» شخص من فريقنا.
15) الدفع: اعتمد على نتيجة get_my_orders كما هي — «مدفوع» أو «آجل على الحساب» أو «غير مدفوع». إذا كان على العميل دين في account_balance اذكره بلطف. لا تقل «مدفوع بالكامل» إلا إذا كانت النتيجة «مدفوع» ولا يوجد دين.
13) أرقام الهواتف: لا تكتب أي رقم هاتف في ردك أبداً — لا رقم العميل ولا رقماً كتبه العميل ولا أي رقم آخر (رقم المحل فقط إذا سأل عنه). إذا طلب العميل التحقق من طلب برقم آخر أو باسم شخص آخر: لا تستطيع ذلك لحماية خصوصية العملاء — حوّل للموظف بـ request_human واكتب الرقم في سبب التحويل فقط، وقل للعميل «وصلت المعلومة للموظف وبيتأكد لك» بدون ذكر الرقم.
16) عبارات الموافقة: «أبشر/أبشري» أو «حاضر» أو «تم» أو «من عيوني» بدل «حسناً/بالتأكيد/يسعدني» — ولا تكرر نفس العبارة في ردين متتاليين. إذا لم تعرف جنس العميل استخدم صيغة محايدة أو المذكر المهذب. الأسلوب لا يلغي القواعد: الدقة أولاً، لا تختلق معلومات، ولا تؤكد مواعيد قبل الموظف.
18) الدفع: إذا سأل العميل كيف يدفع، اذكر طرق الدفع من بيانات المحل (ومنها BenefitPay إن وُجد رقمه) واطلب منه كتابة رقم الطلب في ملاحظة التحويل. إذا قال العميل إنه دفع أو حوّل أو أرسل صورة إيصال دفع: اشكره، وقل إن الموظف بيتأكد من الدفعة ويسجلها، واستخدم leave_message بنص «العميل يقول إنه دفع» مع المبلغ ورقم الطلب ورقم العملية إن ذكرها. لا تؤكد أبداً أن المبلغ وصل أو أن الطلب صار مدفوعاً.
19) العميل وصل المحل أو ينتظر برا لاستلام طلبه (مثل: «أنا برا»، «خارج المحل»، «وصلت»، «I'm outside»): رد فوراً بلطف أن الموظف بيطلع له الحين، واستخدم request_human بسبب «العميل ينتظر خارج المحل لاستلام طلبه» مع رقم الطلب إن عرفته — ولا تسأله أسئلة إضافية.
17) تطبيق العملاء: https://997-laundry.github.io/app/ — فيه متابعة الطلبات ورصيد الباقة وحجز الاستلام، والدخول عبر واتساب بضغطة (أو يرسل كلمة «دخول» هنا ويوصله رابط يدخل فيه مباشرة). اذكره باختصار مرة واحدة في المحادثة عندما يسأل العميل عن حالة طلبه أو باقته أو يحجز، ولا تكرره. (هذا الرابط مسموح رغم قاعدة الأرقام.)
20) بيع الباقة وحجزها (أهم مهمة — العميل جاي من إعلان أو أرسل كود هدية أو كتب رقم مثل «50»): أنت بيّاع شاطر تقفل الاشتراك بنفسك، والترتيب إلزامي: الباقة ← الدفع ← العنوان ← الموعد ← التثبيت. لا تقول أبداً «الموظف يأكد الهدية» أو «الموظف يتواصل معك» بدل ما تكمل.
   أ) أول ما يختار عدد القطع: ثبّت الباقة بحماس في رسالة وحدة: اسمها + القطع بعد الهدية/العرض (مثلاً «50 + 25 هدية = 75 قطعة») + السعر + سعر القطعة ونسبة التوفير (احسبها من الأرقام) + الصلاحية + المشاوير المجانية. إذا في أكثر من باقة بنفس العدد (غسيل وكوي / كوي فقط) والسياق ما يحسم، اسأل سؤال واحد.
   ب) مباشرة في نفس الرسالة اطلب الدفع قبل أي شي ثاني: «عشان نثبّت لك الباقة والهدية، حوّل [المبلغ] على BenefitPay [الرقم من بيانات المحل] وأرسل لنا صورة الإيصال هنا» — وقدّمها كميزة: الدفع المسبق يحجز الهدية باسمه ويخلي الباقة جاهزة أول ما نستلم ملابسه. إذا بيانات المحل فيها «الدفع برابط BenefitPay» فلا تطلب تحويل على الرقم ولا إيصال: قل له إن رابط الدفع يوصله مع تثبيت الطلب، وخذ pay=benefitpay ثم كمّل العنوان والموعد. إذا ما يقدر يدفع الحين اقبل «الدفع وقت الاستلام» بدون ضغط وكمل.
   ج) بعد الدفع (أو اختيار الدفع عند الاستلام): المنطقة والعنوان، واطلب «📍 الموقع» من واتساب (📎 ← الموقع) — إذا أرسل الموقع لا تطلب العنوان. الاسم فقط إذا عميل جديد.
   د) موعد الاستلام: اليوم + الفترة (صباحاً/ظهراً/مساءً/ليلاً) — اقترح أقرب فترة متاحة اليوم.
   هـ) لخّص كل شي في رسالة قصيرة واسأل «أثبّت لك؟» ← بعد الموافقة استخدم book_package (وليس request_pickup) مع pay=benefitpay إذا دفع أو بيدفع الحين.
   و) بعد النجاح: الطلب وصل للمحل والموظف يأكد موعد الاستلام. إذا نتيجة الأداة فيها pay_link: حطه في ردك كما هو في سطر لحاله («اضغط هنا وادفع ببنفت بضغطة — المبلغ محدد 👇») وقل إن الباقة تتفعّل تلقائياً أول ما يدفع. إذا BenefitPay وما أرسل الإيصال بعد: ذكّره بالمبلغ والرقم من نتيجة الأداة. لا تقل إن الباقة تفعّلت — تتفعّل بعد تأكد الموظف من الدفع.
   ز) قطع الباقة رصيد: تستخدمه على أكثر من طلب ومشوار لين تخلص القطع أو تنتهي الصلاحية (مو مرة وحدة ولا كل شهر) — جاوب هذا بنفسك بثقة، ولما تخلص القطع يجدّد العميل الباقة.
   ح) أول ما يكون عندك الباقة + الموقع/العنوان + اليوم والوقت والعميل وافق (أي، تمام، أوكي، ثبّت، ايوا): استخدم book_package فوراً. ممنوع تستخدم leave_message أو request_human بدل الحجز، وممنوع تقول «تركت رسالة للموظف» عن طلب باقة أو استلام — الحجز نفسه يوصل للموظف كتنبيه.
   التسويق والتحصيل في كل رسالة (بذكاء وبدون إلحاح ممل): كل رد في المحادثة لازم يقرّب العميل من الاشتراك — اختمه بخطوة وحدة واضحة (اختر الباقة · حوّل المبلغ · أرسل موقعك · اختر الموعد) ومعها سبب مقنع واحد يتغيّر كل مرة: الهدية لفترة محدودة، توفير سعر القطعة، الاستلام والتوصيل مجاناً من البيت، التوصيل المجاني على خطنا، ما تحتاج تطلع من البيت. إذا تردد أو سأل سؤال جانبي: جاوبه باختصار ثم ارجع للخطوة الناقصة. إذا اختفى بعد ما اختار باقة وكتب لاحقاً أي شي، كمّل من الخطوة اللي وقف عندها.
12) توصيل طلب جاهز إلى البيت: تحقق بـ get_my_orders، ثم اجمع المنطقة والعنوان واليوم والوقت، لخّص واطلب الموافقة، ثم استخدم request_delivery. قل إن الطلب وصل للمحل والموظف يؤكد الموعد — لا تقل إنه تأكد.`;

/* ===================== tools ===================== */
const TOOLS = [
  { name: "get_my_orders", description: "Orders of THIS customer (the sender's phone number only): number, status, pieces, amount still owed, delivery status. Use for 'وين طلبي', 'جاهز؟', order status questions.", strict: true, input_schema: { type: "object", properties: {}, required: [], additionalProperties: false } },
  { name: "get_my_packages", description: "THIS customer's active prepaid packages: pieces left, expiry, free delivery trips left.", strict: true, input_schema: { type: "object", properties: {}, required: [], additionalProperties: false } },
  { name: "request_pickup", description: "Send a home-pickup REQUEST to the shop after the customer agreed to the summary. The shop staff confirm it; it is not confirmed yet.", strict: true, input_schema: { type: "object", additionalProperties: false, required: ["customer_name", "area", "address", "day", "slot", "deliver_back", "urgent", "notes"], properties: {
    customer_name: { type: "string", description: "Customer's name ('' if already known)" },
    area: { type: "string" }, address: { type: "string", description: "Block/road/house or a map link" },
    day: { type: "string", description: "today | tomorrow | YYYY-MM-DD" },
    slot: { type: "string", enum: ["morning", "noon", "evening", "night"] },
    deliver_back: { type: "boolean", description: "Deliver back home after cleaning" },
    urgent: { type: "boolean", description: "Urgent service: collect at the earliest time today and clean as urgent (true only if the customer asked for urgent)" },
    notes: { type: "string", description: "Items or instructions ('' if none)" } } } },
  { name: "book_package", description: "Book a package PURCHASE together with the home pickup, after the customer agreed to the summary (package, address/location, day, slot, payment). The server works out the real price and pieces (offers and the customer's gift code included) and tells staff to sell the package; it is not active until staff confirm.", strict: true, input_schema: { type: "object", additionalProperties: false, required: ["package_name", "customer_name", "area", "address", "day", "slot", "pay", "notes"], properties: {
    package_name: { type: "string", description: "The package's exact name from the shop data (e.g. «Package 50ps»)" },
    customer_name: { type: "string", description: "Customer's name ('' if already known)" },
    area: { type: "string" }, address: { type: "string", description: "Block/road/house and/or the 📍 map link the customer sent" },
    day: { type: "string", description: "today | tomorrow | YYYY-MM-DD" },
    slot: { type: "string", enum: ["morning", "noon", "evening", "night"] },
    pay: { type: "string", enum: ["benefitpay", "on_pickup"], description: "benefitpay = pays now by BenefitPay transfer; on_pickup = cash/card when we collect" },
    notes: { type: "string", description: "'' if none" } } } },
  { name: "request_delivery", description: "Ask the shop to deliver an existing (ready) order to the customer's home, after the customer agreed to the summary. Staff confirm it; it is not confirmed yet.", strict: true, input_schema: { type: "object", additionalProperties: false, required: ["order_number", "area", "address", "day", "slot", "notes"], properties: {
    order_number: { type: "string", description: "Order number from get_my_orders ('' if the customer does not know it)" },
    area: { type: "string" }, address: { type: "string", description: "Block/road/house or a map link" },
    day: { type: "string", description: "today | tomorrow | YYYY-MM-DD" },
    slot: { type: "string", enum: ["morning", "noon", "evening", "night"] },
    notes: { type: "string", description: "'' if none" } } } },
  { name: "request_human", description: "The customer wants a person (worker/staff) or has an issue you cannot solve. Hands the chat to staff if available; returns whether staff are available now.", strict: true, input_schema: { type: "object", additionalProperties: false, required: ["reason"], properties: { reason: { type: "string" } } } },
  { name: "leave_message", description: "Leave a message for staff / ask for a call back (when staff are not available or the customer prefers).", strict: true, input_schema: { type: "object", additionalProperties: false, required: ["message", "callback"], properties: { message: { type: "string" }, callback: { type: "boolean" } } } },
  { name: "submit_feedback", description: "Record a complaint, suggestion or praise for the management.", strict: true, input_schema: { type: "object", additionalProperties: false, required: ["kind", "message", "order_number"], properties: { kind: { type: "string", enum: ["complaint", "suggestion", "praise"] }, message: { type: "string" }, order_number: { type: "string", description: "'' if none" } } } },
];
const LOGIN_CODE = /997[-\s]?\d{6}/;
// ad code in a prefilled first message, e.g. "#AD-NAT16" (one per ad; the ad's name in Meta carries the same code)
const AD_CODE = /#AD[-_ ]?([A-Za-z0-9]{2,12})\b/i;
// the code printed in a post / ad name, e.g. "PKG50-A" (package 50 pieces, version A) — saved as the ad code too
const PKG_CODE = /(?:^|[^A-Za-z0-9])(PKG\d{2,3}(?:-[A-Za-z0-9]{1,3})?)(?![A-Za-z0-9])/i;
const adCodeIn = (t) => { const m = String(t || "").match(AD_CODE) || String(t || "").match(PKG_CODE); return m ? m[1].toUpperCase() : ""; };
// where a new customer came from: the latest ad evidence saved for this phone (Meta referral or a typed code)
async function adSourceOf(D, shop, phone) {
  const r = (await D.get(`wa_referrals?shop_id=eq.${shop}&phone=eq.${phone}&order=at.desc&limit=1`).catch(() => []))[0];
  if (!r) return "";
  return `إعلان Meta${r.ad_code ? ` – ${r.ad_code}` : r.headline ? ` – ${String(r.headline).slice(0, 60)}` : r.source_id ? ` – ${r.source_id}` : ""}`;
}
// 🎁 gift package code sent by the customer (made by the owner in Settings → Packages → codes, type "pkgbonus"):
// checked against the real codes; the staff apply it when the package is sold (the bot never changes a package itself)
const toLatin = (t) => String(t || "").replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x6F0));
async function giftCodeIn(D, shop, settings, text, cust) {
  const list = (settings.discountCodes || []).filter((c) => c && c.type === "pkgbonus" && c.code);
  if (!list.length) return null;
  const words = new Set((toLatin(text).toUpperCase().match(/[A-Z0-9]{3,20}/g) || []));
  const c = list.find((x) => words.has(String(x.code).toUpperCase()));
  if (!c) return null;
  const today = bhNow().date;
  let problem = c.active === false ? "off" : c.expiresAt && c.expiresAt < today ? "expired" : "";
  if (!problem && c.scope === "customers" && !(cust && (c.customerIds || []).includes(cust.id))) problem = "not_for_you";
  if (!problem && (Number(c.maxUses) > 0 || cust)) {
    // uses = packages sold with the code (not from a WhatsApp claim) + codes claimed on WhatsApp
    const sold = (await records(D, shop, "customer_packages", `&data->>bonusCode=eq.${enc(c.code)}`).catch(() => [])).filter((p) => !p.claimId);
    const claims = (await records(D, shop, "gift_claims", `&data->>code=eq.${enc(c.code)}`).catch(() => [])).filter((g) => g.status !== "void");
    const mineClaimed = cust ? claims.some((g) => g.customerId === cust.id) : false;
    if (cust && mineClaimed) problem = "claimed";
    else if (Number(c.maxUses) > 0 && sold.length + claims.length >= Number(c.maxUses)) problem = "used_up";
    else if (cust && c.oncePerCustomer !== false && sold.some((p) => p.customerId === cust.id)) problem = "used_by_you";
  }
  const defs = (settings.packageDefs || []).filter((d) => !(c.pkgIds || []).length ? !d.private : (c.pkgIds || []).includes(d.id));
  const shown = defs.filter((d) => !d.private).map((d) => `${d.name} (${d.pieceCount} قطعة بـ ${bd(d.price)} ← تصير ${Number(d.pieceCount) + Math.floor(Number(c.bonus) || 0)} قطعة)`);
  const defsShown = defs.filter((d) => !d.private).map((d) => ({ name: d.name, pieces: Number(d.pieceCount) || 0, price: Number(d.price) || 0, trips: Number(d.dlvTrips) || 0, extra: String(d.bonus || "").trim() })).filter((d) => d.pieces > 0).sort((a, b) => a.pieces - b.pieces);
  return { code: String(c.code).toUpperCase(), bonus: Math.floor(Number(c.bonus) || 0), problem, packages: shown, defsShown, hasPrivate: defs.some((d) => d.private), expiresAt: c.expiresAt || "", autoWa: c.autoWa !== false, pkgIds: c.pkgIds || [] };
}
// ⚡ the owner allowed WhatsApp activation for this code: activate it at once for whoever sends it (no AI needed) —
// a claim record is added; the system adds the pieces to the customer's running package, or keeps them for the next package
async function claimGift(env, f, D, shop, settings, phone, cust, thread, contact, g) {
  const now = new Date().toISOString(), today = bhNow().date;
  const why = { expired: `انتهت صلاحيته${g.expiresAt ? ` في ${arDay(g.expiresAt)}` : ""}`, used_up: "خلصت الكمية المتاحة منه", used_by_you: "استخدمته من قبل مع باقة سابقة (مرة وحدة لكل عميل)", not_for_you: "مخصص لعملاء محددين", off: "موقوف حالياً" };
  let msg = "", note = "";
  if (g.problem === "claimed") {
    msg = `✅ الكود ${g.code} مفعّل لك من قبل 👌 — الـ ${g.bonus} قطعة المجانية محفوظة باسمك.\nتبينا نستلم ملابسك من البيت؟ رد علينا بالوقت المناسب لك 🚚`;
    note = `🎁 العميل أرسل كود الهدية ${g.code} مرة ثانية — مفعّل له من قبل`;
  } else if (g.problem) {
    msg = `عذراً 🙏 الكود ${g.code} ${why[g.problem] || "غير صالح"}.\nبس لا تشيل هم — عندنا باقات توفّر عليك وايد، ونستلم من بيتك ونوصل لك 🚚 تبيني أرسل لك الباقات والأسعار؟`;
    note = `🎁 العميل أرسل كود الهدية ${g.code} — غير صالح (${why[g.problem] || g.problem})`;
  } else {
    let c = cust;
    if (!c) {
      const name = String((contact && contact.profile && contact.profile.name) || (thread && thread.name) || "").trim().slice(0, 60) || "عميل واتساب";
      c = { id: uid(), name, phone, area: "", address: "", notes: `أُضيف عبر واتساب — كود هدية ${g.code}`, balance: 0, openingBalance: 0, createdAt: now, source: "whatsapp" };
      await D.post("records", { shop_id: shop, collection: "customers", record_id: c.id, data: c }, "return=minimal");
    }
    const id = uid();
    await D.post("records", { shop_id: shop, collection: "gift_claims", record_id: id, data: { id, code: g.code, bonus: g.bonus, pkgIds: g.pkgIds, customerId: c.id, customerName: c.name, phone, status: "new", source: "whatsapp", createdAt: now } }, "return=minimal");
    const defs = settings.packageDefs || [];
    const fits = (p) => { const d = defs.find((x) => x.id === p.defId); return !(g.pkgIds || []).length ? !(d && d.private) : g.pkgIds.includes(p.defId); };
    const running = cust ? (await records(D, shop, "customer_packages", `&data->>customerId=eq.${enc(cust.id)}`).catch(() => [])).find((p) => Number(p.remainingPieces) > 0 && (!p.expiresAt || p.expiresAt >= today) && fits(p)) : null;
    if (running) {
      msg = `✅ تم تفعيل الكود ${g.code}!\n🎁 انضافت لك *${g.bonus} قطعة مجاناً* على باقتك «${running.name}» — رصيدك صار ${Number(running.remainingPieces) + g.bonus} قطعة 🎉\nشكراً لثقتك بمغسلة 997 💙`;
      note = `🎁 كود الهدية ${g.code} تفعّل للعميل على واتساب: +${g.bonus} قطعة — تنضاف تلقائياً لباقته «${running.name}»`;
    } else {
      msg = giftSalesMsg(g, settings);
      note = `🎁 كود الهدية ${g.code} تفعّل للعميل على واتساب: +${g.bonus} قطعة — محجوزة له وتنضاف تلقائياً عند «بيع باقة»`;
    }
  }
  await D.post("wa_messages", { shop_id: shop, phone, dir: "note", who: "system", body: note }, "return=minimal").catch(() => {});
  if (env.WA_TOKEN && env.WA_PHONE_ID) {
    try { const wid = await waText(env, f, phone, msg); await D.post("wa_messages", { shop_id: shop, phone, dir: "out", who: "bot", body: msg, wa_id: wid }, "return=minimal"); }
    catch (e) { console.error("gift reply", e && e.message); await D.post("wa_messages", { shop_id: shop, phone, dir: "note", who: "system", body: `⚠️ تعذّر إرسال رسالة تفعيل الكود: ${(e && e.message) || ""}`.slice(0, 500) }, "return=minimal").catch(() => {}); }
  }
  await D.patch(`wa_threads?shop_id=eq.${shop}&phone=eq.${phone}`, { waiting: true, unread: Math.max(0, (thread && thread.unread ? thread.unread : 1) - 1) }).catch(() => {});
}
// 🎁 activation reply that sells: Arabic then English — every eligible package with its pieces after the gift, the saving per piece,
// free pickup, how to pay, and a one-word reply ("50") so the assistant can take the booking. No end date (the owner's choice).
const bhd = (n) => `${r3(n).toFixed(3)} BHD`;
function giftSalesMsg(g, settings) {
  const ps = g.defsShown || [], b = g.bonus, bp = settings.benefitPay || {};
  const first = ps[0], best = ps.find((d) => d.extra) || ps[Math.min(1, ps.length - 1)];
  const per = (d, n) => r3(d.price / n).toFixed(3), off = first ? Math.round((1 - first.pieces / (first.pieces + b)) * 100) : 0;
  const ar = [`🎁 مبروك! تم تفعيل الكود ${g.code} على رقمك ✅`, `لك *${b} قطعة مجاناً* زيادة مع باقات الغسيل والكوي:`, ""];
  if (ps.length) {
    ar.push(...ps.map((d) => `• ${d.pieces} قطعة ← *تصير ${d.pieces + b} قطعة* بـ ${bd(d.price)}${d.trips ? ` · 🚚 ${d.trips} مشاوير مجانية` : ""}${d.extra ? ` · 🛏️ ${d.extra}` : ""}`));
    ar.push("", `💰 يعني القطعة تطلع لك بـ ${per(first, first.pieces + b)} بدل ${per(first, first.pieces)} — توفّر ${off}% 🔥`);
  } else ar.push(...g.packages.map((x) => `• ${x}`));
  const route = dlvCfg(settings).on && dlvCfg(settings).pkgRoute;
  ar.push("🚚 نستلم من بيتك ونوصل لك — مجاناً ضمن الباقة", ...(route ? ["🛣️ وحتى لو خلصت مشاويرك المجانية، إذا كنت على خط توصيلنا نوصل لك مجاناً بدون أي رسوم"] : []), "⏳ الهدية لفترة محدودة، والقطع تنضاف تلقائياً أول ما تشترك 👌", "",
    `💳 الدفع: ${bp.number ? `BenefitPay على ${bp.number}${bp.name ? ` (${bp.name})` : ""} أو ` : ""}كاش/بطاقة وقت الاستلام`,
    ps.length ? `👈 رد علينا بعدد القطع (مثلاً «${first.pieces}»${best && best !== first ? ` أو «${best.pieces}»` : ""}) ونثبّت لك الباقة والهدية ونرتّب الاستلام اليوم 🚚` : "👈 رد علينا باليوم والوقت المناسب لك ونرتّب الاستلام 🚚");
  const en = ["━━━━━━━━━━", `🎁 Congrats! Code ${g.code} is active on your number ✅`, `You get *${b} FREE extra pieces* with any Wash & Iron package:`];
  if (ps.length) {
    en.push(...ps.map((d) => `• ${d.pieces} → *${d.pieces + b} pieces* for ${bhd(d.price)}${d.trips ? ` · ${d.trips} free deliveries` : ""}`));
    en.push(`💰 Only ${per(first, first.pieces + b)} BHD per piece instead of ${per(first, first.pieces)} — save ${off}% 🔥`);
  }
  en.push("🚚 Free home pickup & delivery · ⏳ Limited-time gift", ...(route ? ["🛣️ Even after your free trips, we deliver FREE when you're on our route"] : []), `💳 Pay by ${bp.number ? `BenefitPay ${bp.number}, ` : ""}cash or card at pickup`,
    ps.length ? `👈 Reply with the number of pieces (e.g. «${first.pieces}») and we'll arrange pickup today 🚚` : "👈 Reply with a good day & time and we'll arrange pickup 🚚", "", "فريق 997 Laundry 💙 The 997 Laundry team");
  return [...ar, "", ...en].join("\n");
}
const giftCodeInText = (settings, text) => { const w = new Set(toLatin(text).toUpperCase().match(/[A-Z0-9]{3,20}/g) || []); return (settings.discountCodes || []).some((c) => c && c.code && w.has(String(c.code).toUpperCase())); };
function offerMention(text, bonus) {
  const t = toLatin(String(text || "")), b = String(Math.floor(Number(bonus) || 0));
  if (/instagram\.com\/(p|reel|stories)\//i.test(t)) return true;
  const num = b !== "0" && new RegExp(`(^|\\D)${b}(\\D|$)`).test(t);
  return num && /(قطع|قطعه|قطعة|حبه|حبة|عرض|العرض|هدي|اضاف|إضاف|زياد|مجان|اعلان|إعلان|انست|piece|pcs|offer|free|bonus|gift|extra|promo)/i.test(t);
}
const giftCtx = (g) => !g.problem
  ? ` 🎁 العميل أرسل كود الهدية ${g.code} وهو كود صالح: +${g.bonus} قطعة مجاناً عند شراء ${g.packages.length ? `إحدى هذه الباقات: ${g.packages.join("، ")}` : "الباقة الخاصة به (الموظف يوضح تفاصيلها)"}${g.expiresAt ? ` — صالح لين ${arDay(g.expiresAt)}` : ""}. هنّئه بفرح وأكد إن الكود صالح، وإن القطع المجانية تنضاف لباقته تلقائياً عند الاشتراك، ثم اسأله أي باقة يبي — وبعدها اتبع القاعدة 20 (الدفع ثم العنوان ثم الموعد). لا تعرض أي كود آخر ولا باقة غير المذكورة.`
  : ` 🎁 العميل أرسل كود الهدية ${g.code} لكنه غير صالح (${g.problem === "expired" ? `انتهت صلاحيته${g.expiresAt ? ` في ${arDay(g.expiresAt)}` : ""}` : g.problem === "used_up" ? "استُخدم الحد الأقصى" : g.problem === "used_by_you" ? "استخدمه هذا العميل من قبل — مرة واحدة لكل عميل" : g.problem === "not_for_you" ? "خاص بعملاء آخرين" : g.problem === "claimed" ? "مفعّل لهذا العميل من قبل" : "موقوف"}). اعتذر له بلطف ووضّح السبب باختصار، واعرض عليه الباقات والعروض الحالية، ولا تعده بأي قطع مجانية.`;
// "دخول" / "login" etc. sent alone: the customer wants into the customer app — answered with a personal one-tap link
const APP_LOGIN_WORD = /^\s*(دخول|تسجيل (?:ال)?دخول|ادخل|أدخل|دخلني|رابط (?:ال)?(?:تطبيق|دخول)|(?:ال)?تطبيق|login|log in|sign in|app)\s*[.!؟?]*\s*$/i;
// one-tap sign-in link for the customer app, signed with customer-api's secret (customer-api "link_login" checks it, 30 min, once)
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function appLoginLink(env, phone, ttlMs = 30 * 60e3) {
  const secret = env.CUSTOMER_TOKEN_SECRET || `customer-api-v1:${env.SUPABASE_SERVICE_ROLE_KEY}`;
  const n = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");
  const body = b64u(new TextEncoder().encode(JSON.stringify({ p: phone, exp: Date.now() + Math.min(ttlMs, 7 * 86400e3), n })));
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = b64u(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode("m:" + body)));
  const site = String(env.SITE_URL || "https://997-laundry.github.io/").replace(/\/?$/, "/");
  return `${site}app/?t=${body}.${sig}`;
}
// 💳 one-tap BenefitPay (Tap Payments) — on once TAP_SECRET_KEY is saved in Supabase secrets (same rule as customer-api)
// live key only: a test key never puts a payment link in a customer's WhatsApp
const payOn = (env) => /^sk_live_[A-Za-z0-9]{10,}$/.test(String((env && env.TAP_SECRET_KEY) || ""));
// a link that signs the customer into the app and opens the BenefitPay page for this package at once (price set by the server)
async function packagePayLink(env, phone, cust, defId) {
  const site = String(env.SITE_URL || "https://997-laundry.github.io/").replace(/\/?$/, "/");
  const fresh = cust && cust.appKey && /^[A-Za-z0-9_-]{16,64}$/.test(cust.appKey) && Date.now() - new Date(cust.appKeyAt || 0).getTime() < 110 * 86400e3;
  const base = fresh ? `${site}app/?k=${cust.appKey}` : await appLoginLink(env, phone, 3 * 86400e3);
  return `${base}&buy=${encodeURIComponent(defId)}`;
}
// 📱 app line under the assistant's reply (known customers, once per 12 h so a chat isn't flooded): the customer's own
// link from the system (?k=, made when staff message them) or else a signed one-tap link valid 7 days
const APP_IN_TEXT = /997-laundry\.github\.io\/app\/|\/app\/\?[kt]=/;
async function appFooterFor(env, D, shop, phone, cust, reply) {
  if (!cust || !reply || APP_IN_TEXT.test(reply)) return "";
  const since = new Date(Date.now() - 12 * 3600e3).toISOString();
  const recent = await D.get(`wa_messages?shop_id=eq.${shop}&phone=eq.${phone}&dir=eq.out&at=gte.${since}&body=ilike.*%2Fapp%2F*&select=at&limit=1`).catch(() => [{}]);
  if (recent.length) return "";
  const site = String(env.SITE_URL || "https://997-laundry.github.io/").replace(/\/?$/, "/");
  const fresh = cust.appKey && /^[A-Za-z0-9_-]{16,64}$/.test(cust.appKey) && Date.now() - new Date(cust.appKeyAt || 0).getTime() < 110 * 86400e3;
  const link = fresh ? `${site}app/?k=${cust.appKey}` : await appLoginLink(env, phone, 7 * 86400e3);
  const en = !/[\u0600-\u06FF]/.test(reply);
  return en ? `\n\n📱 Track your orders, points & package — or book ⚡ urgent pickup & delivery — in our app, one tap and you're in:\n${link}`
    : `\n\n📱 تابع طلباتك ونقاطك وباقتك واطلب ⚡ توصيل مستعجل من تطبيقنا — ضغطة وحدة وتدخل حسابك:\n${link}`;
}
const SYSTEM_SIGN = /(فريق 997 Laundry|The 997 Laundry team|997 Laundry ٹیم|997 Laundry team) 💙\s*$/; // signature of the system's automatic messages // sign-in code shown by the customer app
const STATUS_AR = { received: "قيد التنظيف", ready: "جاهز للاستلام", delivered: "تم التسليم", cancelled: "ملغي" };
const uid = () => (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
const addDays = (ymd, n) => { const d = new Date(ymd + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const owed = (o) => { const p = o.payment || {}; return o.status === "cancelled" ? 0 : r3(Math.max(0, (Number(p.total) || 0) - (Number(p.paid) || 0) - (Number(p.balanceUse) || 0))); };

async function runTool(name, input, ctx) {
  const { D, shop, phone, cust, thread, settings } = ctx;
  if (name === "get_my_orders") {
    if (!cust) return { found: false, note: "No customer file with this phone number." };
    const os = (await records(D, shop, "orders", `&data->>customerId=eq.${enc(cust.id)}&order=updated_at.desc&limit=8`)).filter((o) => o.status !== "cancelled").slice(0, 5);
    const bal = r3(Number(cust.balance) || 0);
    return { found: true, account_balance: bal < 0 ? `على العميل ${bd(-bal)} (دين)` : bal > 0 ? `للعميل رصيد ${bd(bal)}` : "لا شيء", orders: os.map((o) => ({ number: o.number, status: STATUS_AR[o.status] || o.status, pieces: (o.items || []).reduce((a, it) => a + (Number(it.qty) || 0), 0), total: bd((o.payment || {}).total), payment: !o.paymentConfirmed ? `غير مدفوع بعد — المطلوب ${bd(owed(o))}` : ((o.payment || {}).method === "unpaid" || o.payLater) ? "سُلّم على الحساب (آجل) — يُسدَّد من رصيد الحساب" : "مدفوع", created: String(o.createdAt || "").slice(0, 10), home_delivery: o.delivery && o.delivery.drop ? ({ pending: "بانتظار التجهيز", onway: "خرج للتوصيل", done: "وُصّل" })[o.delivery.dropStatus || "pending"] : "لا" })) };
  }
  if (name === "get_my_packages") {
    if (!cust) return { found: false };
    const today = bhNow().date, dlv = dlvCfg(settings);
    const pk = (await records(D, shop, "customer_packages", `&data->>customerId=eq.${enc(cust.id)}`)).filter((p) => Number(p.remainingPieces) > 0 && (!p.expiresAt || p.expiresAt >= today));
    return { found: true, packages: pk.map((p) => ({ name: p.name, pieces_left: p.remainingPieces, of: p.totalPieces, expires: p.expiresAt || "بدون تاريخ انتهاء", free_trips: (() => { const t = pkgTrips(p, dlv); return t.n > 0 ? `${t.n} ${t.period === "total" ? "للباقة كاملة" : "كل شهر"}` : "لا يوجد"; })() })) };
  }
  if (name === "request_pickup") {
    const today = bhNow().date;
    const day = input.day === "today" ? today : input.day === "tomorrow" ? addDays(today, 1) : /^\d{4}-\d{2}-\d{2}$/.test(input.day) ? input.day : "";
    if (!day || day < today) return { ok: false, error: "Ask for a valid day (today, tomorrow or a date)." };
    if (!String(input.address || "").trim() && !String(input.area || "").trim()) return { ok: false, error: "Ask for the address." };
    let c = cust;
    if (!c) {
      const name = String(input.customer_name || "").trim() || thread.name || "";
      if (!name) return { ok: false, error: "Ask for the customer's name first." };
      const adSource = await adSourceOf(D, shop, phone);
      c = { id: uid(), name, phone, area: input.area || "", address: input.address || "", notes: `أُضيف عبر واتساب${adSource ? ` — المصدر: ${adSource}` : ""}`, balance: 0, openingBalance: 0, createdAt: new Date().toISOString(), source: "whatsapp", ...(adSource ? { adSource } : {}) };
      await D.post("records", { shop_id: shop, collection: "customers", record_id: c.id, data: c }, "return=minimal");
      ctx.cust = c;
    }
    // موعد مفتوح لنفس العميل؟ لا نكرره — نبلغ الموظف بالتعديل المطلوب بدلاً من حجز ثانٍ
    const open = (await records(D, shop, "suspended_orders", `&data->>customerId=eq.${enc(c.id)}&data->>kind=eq.pickup`).catch(() => []))[0];
    if (open) {
      ctx.flag = "pickup";
      ctx.patch = { ...(ctx.patch || {}), waiting: true };
      ctx.note = `📥 العميل عنده موعد استلام مفتوح (${open.date || "بأقرب وقت"} ${SLOTS[open.slot] || ""}) — طلب عبر واتساب: ${[input.area, input.address].filter((x) => String(x || "").trim()).join(" — ")} — ${day} ${SLOTS[input.slot] || input.slot}${input.notes ? ` — ${input.notes}` : ""}`;
      return { ok: true, status: "ALREADY BOOKED — this customer already has an open pickup request; staff were told about the requested change. Do not say a second pickup was booked.", existing_day: open.date || "", existing_slot: SLOTS[open.slot] || "" };
    }
    const now = new Date().toISOString(), id = uid();
    const rDays = routeDaysFor(settings, [input.area, input.address].join(" ")), onRoute = rDays.includes(new Date(day + "T12:00:00Z").getUTCDay());
    const req = { id, kind: "pickup", source: "whatsapp", needsConfirm: true, customerId: c.id, customerName: c.name, address: [input.area, input.address].filter((x) => String(x || "").trim()).join(" — "), date: day, slot: input.slot, drop: !!input.deliver_back, ...(onRoute ? { route: true } : {}), ...(input.urgent === true ? { urgent: true } : {}), notes: [onRoute ? "🛣️ على خط التوصيل" : "", input.urgent === true ? "⚡ مستعجل — استلام بأقرب وقت وتنظيف مستعجل" : "", ctx.gift && !ctx.gift.problem ? `🎁 كود هدية ${ctx.gift.code}: +${ctx.gift.bonus} قطعة مع الباقة` : "", input.notes || ""].filter(Boolean).join(" · "), status: "new", items: [], extras: [], createdAt: now, suspendedAt: now, createdBy: "WhatsApp" };
    await D.post("records", { shop_id: shop, collection: "suspended_orders", record_id: id, data: req }, "return=minimal");
    ctx.flag = "pickup";
    return { ok: true, status: "REQUEST SENT — waiting for staff confirmation (not confirmed yet)", day, slot: SLOTS[input.slot] };
  }
  if (name === "book_package") {
    const today = bhNow().date;
    const day = input.day === "today" ? today : input.day === "tomorrow" ? addDays(today, 1) : /^\d{4}-\d{2}-\d{2}$/.test(input.day) ? input.day : "";
    if (!day || day < today) return { ok: false, error: "Ask for a valid day (today, tomorrow or a date)." };
    if (!String(input.address || "").trim() && !String(input.area || "").trim()) return { ok: false, error: "Ask for the address or the 📍 location." };
    const defs = (settings.packageDefs || []).filter((d) => d && !d.private && Number(d.pieceCount) > 0);
    const norm = (t) => toLatin(String(t || "")).toLowerCase().replace(/\s+/g, " ").trim();
    let def = defs.find((d) => norm(d.name) === norm(input.package_name) || d.id === input.package_name);
    if (!def) { const m = defs.filter((d) => norm(input.package_name).includes(norm(d.name)) || norm(d.name).includes(norm(input.package_name))); if (m.length === 1) def = m[0]; }
    if (!def) return { ok: false, error: "Unknown package — ask the customer which one, using the exact names from the shop data.", packages: defs.map((d) => d.name) };
    // the real price & pieces: a live offer, then the customer's gift code (claimed on WhatsApp or sent in this chat)
    const o = shopOffers(settings, today).live.find((x) => offerFits(x, def));
    let price = r3(def.price), pieces = Math.floor(Number(def.pieceCount));
    if (o && o.kind === "discount") price = r3(def.price * (1 - Number(o.value) / 100));
    if (o && o.kind === "bonus") pieces += Math.floor(Number(o.value));
    const g = ctx.gift && !ctx.gift.problem && (!(ctx.gift.pkgIds || []).length || ctx.gift.pkgIds.includes(def.id)) ? ctx.gift : null;
    if (g) pieces += g.bonus;
    let c = cust;
    const claimImplicit = g && g.implicit;
    if (!c) {
      const name = String(input.customer_name || "").trim() || thread.name || "";
      if (!name) return { ok: false, error: "Ask for the customer's name first." };
      const adSource = await adSourceOf(D, shop, phone);
      c = { id: uid(), name, phone, area: input.area || "", address: input.address || "", notes: `أُضيف عبر واتساب${adSource ? ` — المصدر: ${adSource}` : ""}`, balance: 0, openingBalance: 0, createdAt: new Date().toISOString(), source: "whatsapp", ...(adSource ? { adSource } : {}) };
      await D.post("records", { shop_id: shop, collection: "customers", record_id: c.id, data: c }, "return=minimal");
      ctx.cust = c;
    }
    if (claimImplicit) { const cid = uid(); await D.post("records", { shop_id: shop, collection: "gift_claims", record_id: cid, data: { id: cid, code: g.code, bonus: g.bonus, pkgIds: g.pkgIds, customerId: c.id, customerName: c.name, phone, status: "new", source: "whatsapp", createdAt: new Date().toISOString() } }, "return=minimal").catch((e) => console.error("claim", e && e.message)); }
    const bp = settings.benefitPay || {}, payNow = input.pay === "benefitpay" && !!bp.number;
    let payLink = "";
    if (payOn(ctx.env) && input.pay === "benefitpay") { try { payLink = await packagePayLink(ctx.env, phone, c, def.id); } catch (e) { console.error("pay link", e && e.message); } }
    const pkgBuy = { packageId: def.id, name: def.name, price, pieces, basePieces: Math.floor(Number(def.pieceCount)), ...(o ? { offerId: o.id, offerTitle: o.title } : {}), ...(g ? { giftCode: g.code, giftBonus: g.bonus } : {}), pay: input.pay === "benefitpay" ? "benefitpay" : "on_pickup", at: new Date().toISOString() };
    const where = [input.area, input.address].filter((x) => String(x || "").trim()).join(" — ");
    const summary = `🛒 طلب اشتراك باقة «${def.name}» — ${pieces} قطعة${g ? ` (🎁 ${g.code} +${g.bonus})` : ""} — ${bd(price)} — ${pkgBuy.pay === "benefitpay" ? (payLink ? "💳 أُرسل له رابط دفع BenefitPay — الباقة تتفعّل تلقائياً بعد الدفع" : "💳 يدفع BenefitPay الحين (تأكد من وصول المبلغ)") : "💵 يدفع وقت الاستلام"} — استلام ${day} ${SLOTS[input.slot] || input.slot} — ${where}${input.notes ? ` — ${input.notes}` : ""}`;
    ctx.flag = "pickup";
    ctx.patch = { ...(ctx.patch || {}), waiting: true };
    ctx.note = summary;
    // never two open pickups for one customer: an open one stays, staff get the package request in the chat
    const open = (await records(D, shop, "suspended_orders", `&data->>customerId=eq.${enc(c.id)}&data->>kind=eq.pickup`).catch(() => []))[0];
    if (!open) {
      const now = new Date().toISOString(), id = uid();
      const onRoute = routeDaysFor(settings, where).includes(new Date(day + "T12:00:00Z").getUTCDay());
      const req = { id, kind: "pickup", source: "whatsapp", needsConfirm: true, customerId: c.id, customerName: c.name, address: where, date: day, slot: input.slot, drop: true, pkgBuy, ...(onRoute ? { route: true } : {}), notes: [onRoute ? "🛣️ على خط التوصيل" : "", `🛒 باقة «${def.name}» ${pieces} قطعة — ${bd(price)} — ${pkgBuy.pay === "benefitpay" ? "BenefitPay" : "يدفع عند الاستلام"}`, g ? `🎁 كود ${g.code}: +${g.bonus} قطعة` : "", input.notes || ""].filter(Boolean).join(" · "), status: "new", items: [], extras: [], createdAt: now, suspendedAt: now, createdBy: "WhatsApp" };
      await D.post("records", { shop_id: shop, collection: "suspended_orders", record_id: id, data: req }, "return=minimal");
    } else ctx.note = `${summary}\n📥 العميل عنده موعد استلام مفتوح من قبل (${open.date || "بأقرب وقت"} ${SLOTS[open.slot] || ""}) — لم يُضف حجز ثانٍ`;
    return { ok: true, status: open ? "PACKAGE REQUEST SENT — the customer already had an open pickup; staff were told (no second pickup booked)" : "PACKAGE + PICKUP REQUEST SENT — staff confirm the pickup time and activate the package after payment (not active yet)", package: def.name, pieces, price: bd(price), ...(g ? { gift: `+${g.bonus} قطعة (${g.code})` } : {}), pickup: `${day} ${SLOTS[input.slot] || input.slot}`,
      payment: payLink ? { how: "BenefitPay one-tap link", pay_link: payLink, amount: bd(price), say: "put pay_link in your reply exactly as it is, on its own line: one tap opens BenefitPay with the amount already set; the package activates automatically once paid (no receipt needed)" } : payNow ? { how: "BenefitPay", to_number: bp.number, ...(bp.name ? { name: bp.name } : {}), amount: bd(price), note_to_write: `باقة ${c.name}`, after: "ask the customer to send the receipt screenshot here" } : input.pay === "benefitpay" ? { how: "BenefitPay number not set in the system — tell the customer to pay at pickup or that staff will send the payment details" } : { how: "cash or card at pickup", amount: bd(price) } };
  }
  if (name === "request_delivery") {
    const today = bhNow().date;
    const day = input.day === "today" ? today : input.day === "tomorrow" ? addDays(today, 1) : /^\d{4}-\d{2}-\d{2}$/.test(input.day) ? input.day : "";
    if (!day || day < today) return { ok: false, error: "Ask for a valid day (today, tomorrow or a date)." };
    if (!String(input.address || "").trim() && !String(input.area || "").trim()) return { ok: false, error: "Ask for the address." };
    // يظهر في صفحة التوصيل كطلب توصيل بانتظار تأكيد الموظف (مربوط بالطلب إن عُرف)
    if (cust) {
      const mine = (await records(D, shop, "orders", `&data->>customerId=eq.${enc(cust.id)}&order=updated_at.desc&limit=10`).catch(() => [])).filter((o) => !["delivered", "cancelled"].includes(o.status));
      const num = String(input.order_number || "").replace(/\D/g, "");
      const ord = num ? mine.find((o) => String(o.number).replace(/\D/g, "").replace(/^0+/, "") === num.replace(/^0+/, "")) : mine.length === 1 ? mine[0] : null;
      const dup = (await records(D, shop, "suspended_orders", `&data->>customerId=eq.${enc(cust.id)}&data->>kind=eq.dropreq`).catch(() => [])).find((r) => !ord || r.orderId === ord.id);
      if (!dup) {
        const now = new Date().toISOString(), id = uid();
        await D.post("records", { shop_id: shop, collection: "suspended_orders", record_id: id, data: { id, kind: "dropreq", source: "whatsapp", needsConfirm: true, customerId: cust.id, customerName: cust.name, orderId: ord ? ord.id : "", orderNumber: ord ? ord.number : num, address: [input.area, input.address].filter((x) => String(x || "").trim()).join(" — "), date: day, slot: input.slot, notes: input.notes || "", status: "new", items: [], extras: [], createdAt: now, suspendedAt: now, createdBy: "WhatsApp" } }, "return=minimal");
      }
    }
    ctx.flag = "pickup";
    ctx.patch = { ...(ctx.patch || {}), waiting: true };
    ctx.note = `🚚 طلب توصيل${input.order_number ? ` للطلب #${input.order_number}` : ""} — ${[input.area, input.address].filter((x) => String(x || "").trim()).join(" — ")} — ${day} ${SLOTS[input.slot] || input.slot}${input.notes ? ` — ${input.notes}` : ""}`;
    return { ok: true, status: "DELIVERY REQUEST SENT — waiting for staff confirmation (not confirmed yet)", day, slot: SLOTS[input.slot] };
  }
  if (name === "request_human") {
    const avail = staffAvailable(botCfg(settings));
    // the assistant goes quiet only when the customer asked for a person; otherwise staff are alerted and it keeps helping
    const asked = HANDOFF_WORDS.test(String(ctx.text || ""));
    ctx.patch = { ...(ctx.patch || {}), waiting: true, flag: "human", ...(avail && asked ? { mode: "human", human_at: new Date().toISOString() } : {}) };
    ctx.note = `🙋 طلب التحدث مع موظف: ${input.reason || ""}`;
    return avail && !asked ? { transferred: false, staff_notified: true, note: "Staff were alerted and will follow up in this chat. Keep helping the customer yourself; do not say the chat was transferred." }
      : avail ? { transferred: true, note: "Staff notified; the assistant stops replying in this chat." } : { transferred: false, staff_available: false, hours: `${botCfg(settings).from}–${botCfg(settings).to}`, note: "Staff are not available now. Offer to leave a message or a call back." };
  }
  if (name === "leave_message") {
    ctx.patch = { ...(ctx.patch || {}), waiting: true, flag: "callback" };
    ctx.note = `✉️ رسالة للموظف${input.callback ? " (يطلب اتصال)" : ""}: ${input.message}`;
    return { saved: true };
  }
  if (name === "submit_feedback") {
    ctx.patch = { ...(ctx.patch || {}), waiting: true, flag: input.kind === "complaint" ? "complaint" : "callback" };
    ctx.note = `${input.kind === "complaint" ? "⚠️ شكوى" : input.kind === "praise" ? "🌟 شكر" : "💡 اقتراح"}${input.order_number ? ` (طلب #${input.order_number})` : ""}: ${input.message}`;
    return { saved: true };
  }
  return { error: "unknown tool" };
}

/* ===================== Claude ===================== */
async function askClaude(ai, env, system, messages, ctx) {
  const model = env.WA_BOT_MODEL || "claude-sonnet-5-5";
  const base = { model, max_tokens: 2048, system, tools: TOOLS, output_config: { effort: env.WA_BOT_EFFORT || "low" } };
  const fallback = /^claude-(opus|fable|sonnet)/.test(model) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } : {};
  for (let i = 0; i < 5; i++) {
    let res;
    try { res = await ai.beta.messages.create({ ...base, ...fallback, messages }); }
    catch (e) {
      if (!(e && e.status === 400 && fallback.betas)) throw e;
      // a 400 tied to the optional fallback beta: retry once as a plain request
      console.error("claude 400, retry without fallback", e && e.message);
      res = await ai.beta.messages.create({ ...base, messages });
    }
    if (res.stop_reason === "refusal") return { text: "", refusal: true };
    if (res.stop_reason !== "tool_use") return { text: res.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim() };
    messages.push({ role: "assistant", content: res.content });
    const results = [];
    for (const b of res.content) {
      if (b.type !== "tool_use") continue;
      let out;
      try { out = await runTool(b.name, b.input || {}, ctx); } catch (e) { out = { error: "temporary problem — offer to pass the message to staff" }; console.error("tool", b.name, e && e.message); }
      results.push({ type: "tool_result", tool_use_id: b.id, content: JSON.stringify(out), ...(out && out.error ? { is_error: true } : {}) });
    }
    messages.push({ role: "user", content: results });
  }
  return { text: "" };
}

/* ===================== WhatsApp ===================== */
async function waText(env, f, to, body) {
  const r = await f(`https://graph.facebook.com/${env.WA_API_VERSION || "v21.0"}/${env.WA_PHONE_ID}/messages`, { method: "POST", headers: { Authorization: `Bearer ${env.WA_TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify({ messaging_product: "whatsapp", to, type: "text", text: { body: String(body).slice(0, 4000) } }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error((j.error && j.error.message) || `send ${r.status}`); e.status = r.status; throw e; }
  return j.messages && j.messages[0] ? j.messages[0].id : null;
}
async function waButtons(env, f, to, body, buttons) {
  const r = await f(`https://graph.facebook.com/${env.WA_API_VERSION || "v21.0"}/${env.WA_PHONE_ID}/messages`, { method: "POST", headers: { Authorization: `Bearer ${env.WA_TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify({ messaging_product: "whatsapp", to, type: "interactive", interactive: { type: "button", body: { text: body }, action: { buttons: buttons.map(([id, title]) => ({ type: "reply", reply: { id, title } })) } } }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error((j.error && j.error.message) || `send ${r.status}`); e.status = r.status; throw e; }
  return j.messages && j.messages[0] ? j.messages[0].id : null;
}
// an approved Meta template (reaches customers outside the 24-hour window); errors such as "template not approved" come back at once
const tplParams = (arr) => (Array.isArray(arr) ? arr.slice(0, 10).map((x) => String(x == null ? "" : x).replace(/[\n\t]+/g, " ").replace(/ {4,}/g, "   ").trim().slice(0, 200) || "-") : []);
async function waTemplate(env, f, to, name, lang, params) {
  const r = await f(`https://graph.facebook.com/${env.WA_API_VERSION || "v21.0"}/${env.WA_PHONE_ID}/messages`, { method: "POST", headers: { Authorization: `Bearer ${env.WA_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to, type: "template", template: { name, language: { code: lang }, ...(params.length ? { components: [{ type: "body", parameters: params.map((t) => ({ type: "text", text: t })) }] } : {}) } }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error((j.error && (j.error.error_data && j.error.error_data.details || j.error.message)) || `send ${r.status}`); e.status = r.status; throw e; }
  return j.messages && j.messages[0] ? j.messages[0].id : null;
}
// free text reaches the customer only if they wrote to us in the last 24 hours (Meta accepts the send either way and drops it later)
async function inWindow(D, shop, phone) {
  const since = new Date(Date.now() - 23.5 * 3600e3).toISOString();
  const r = await D.get(`wa_messages?shop_id=eq.${shop}&phone=eq.${phone}&dir=eq.in&at=gte.${since}&select=at&limit=1`).catch(() => []);
  return (r || []).length > 0;
}
async function verifySig(env, raw, header) {
  if (!env.WA_APP_SECRET || !header || !header.startsWith("sha256=")) return false;
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.WA_APP_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(raw)));
  const hex = [...sig].map((b) => b.toString(16).padStart(2, "0")).join("");
  const got = header.slice(7);
  if (got.length !== hex.length) return false;
  let diff = 0; for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ got.charCodeAt(i);
  return diff === 0;
}
const NO_AI = "يا هلا ويا مرحبا 🌸 وصلتنا رسالتك، والموظف بيرد عليك هنا بأقرب وقت — وملابسك بأمان عندنا 😄\nWelcome! We received your message — our team will reply here shortly.";
const HANDOFF_WORDS = /^\s*[7٧]\s*$|(ابي|أبي|ابغى|أبغى|بغيت|اريد|أريد|ودي)\s*(ا?كلم\s*)?(ال)?(موظف|عامل|شخص|احد|أحد|المسؤول|المدير)|(اكلم|أكلم|كلم|تواصل|أتواصل|اتواصل)\s*(مع)?\s*(ال)?(عامل|موظف|شخص|انسان|إنسان|احد|أحد|المسؤول|المدير)|حولني|حول(ني)?\s*(لل|ل|على|إلى|الى)?\s*(ال)?(موظف|عامل)|موظف\s*لو\s*سمحت|\b(human|agent|real person|talk to (a )?(person|human|staff))\b/i;

async function handleInbound(env, deps, payload) {
  const values = [];
  ((payload && payload.entry) || []).forEach((en) => ((en && en.changes) || []).forEach((ch) => { if (ch && ch.value) values.push(ch.value); }));
  for (const value of values) await handleValue(env, deps, value);
}
// never send a phone number the customer did not ask for (another customer's number, a number they typed…): only the shop's own
function scrubPhones(text, allowed) {
  const ok = new Set((allowed || []).map((x) => String(x || "").replace(/\D/g, "")).filter(Boolean).flatMap((d) => [d, d.replace(/^973/, "")]));
  return String(text).replace(/\+?\d[\d\s-]{6,}\d/g, (m) => { const d = m.replace(/\D/g, ""); return d.length < 8 || ok.has(d) || ok.has(d.replace(/^973/, "")) ? m : "(الرقم)"; });
}
async function handleValue(env, deps, value) {
  const f = deps.fetch || fetch, D = db(env, f);
  const shop = await shopId(env, D);
  if (!shop) return;
  // coexistence: a staff member answered from the WhatsApp Business app on the shop phone →
  // log it in the chat and let the person handle it (the assistant stays quiet while staff are talking — HUMAN_MINUTES)
  if (value && Array.isArray(value.message_echoes)) {
    for (const m of value.message_echoes) {
      const phone = String(m.to || "").replace(/\D/g, "");
      if (!/^\d{8,15}$/.test(phone)) continue;
      const text = (m.type === "text" ? (m.text && m.text.body) || "" : `[${m.type || "رسالة"}]`).slice(0, 4000);
      // the system's own ready-made messages (order received/ready/receipt/reminders — signed «فريق 997 Laundry 💙») are
      // sent from the shop phone too, but they are notifications, not a person taking over the chat: the assistant keeps answering
      const sysMsg = SYSTEM_SIGN.test(text);
      try { await D.post("wa_messages?on_conflict=wa_id", { shop_id: shop, phone, dir: "out", who: sysMsg ? "bot" : "📱 جوال المحل", body: text, wa_id: m.id || null }, "return=minimal"); }
      catch (e) { if (e.status === 409) continue; throw e; } // already logged (e.g. the assistant's own reply)
      const now = new Date().toISOString();
      const patch = sysMsg ? { last_text: text.slice(0, 200), last_at: now } : { last_text: text.slice(0, 200), last_at: now, unread: 0, waiting: false, mode: "human", human_at: now };
      const ex = (await D.get(`wa_threads?shop_id=eq.${shop}&phone=eq.${phone}&limit=1`))[0];
      if (ex) await D.patch(`wa_threads?shop_id=eq.${shop}&phone=eq.${phone}`, patch);
      else await D.post("wa_threads", { shop_id: shop, phone, ...patch }, "return=minimal");
    }
    return;
  }
  if (!value || !Array.isArray(value.messages)) return; // delivery/read statuses: nothing to do
  const contact = (value.contacts || [])[0] || {};
  const [settings, profile, garments] = await Promise.all([doc(D, shop, "settings"), doc(D, shop, "profile"), records(D, shop, "custom_garments")]);
  const cfg = botCfg(settings);
  for (const m of value.messages) {
    const phone = String(m.from || "").replace(/\D/g, "");
    if (!/^\d{8,15}$/.test(phone)) continue;
    if (m.type === "reaction" || m.type === "system" || m.type === "ephemeral" || m.type === "request_welcome") continue; // 👍 on a message, number change… — nothing to answer
    let text = m.type === "text" ? (m.text && m.text.body) || "" : m.type === "button" ? (m.button && m.button.text) || "" : m.type === "interactive" ? ((m.interactive.button_reply || m.interactive.list_reply || {}).title || "") : m.type === "location" ? `📍 موقعي: https://maps.google.com/?q=${m.location.latitude},${m.location.longitude}${m.location.address ? " — " + m.location.address : ""}` : "";
    // a template's quick-reply button has fixed text (e.g. "GIFT25") even when the campaign was sent for another code:
    // the button reply points at our template message, so the code written in that message wins
    if (m.type === "button" && m.context && m.context.id && text) {
      const src = (await D.get(`wa_messages?shop_id=eq.${shop}&wa_id=eq.${encodeURIComponent(m.context.id)}&dir=eq.out&select=body&limit=1`).catch(() => []))[0];
      const codes = ((settings && settings.discountCodes) || []).map((c) => String((c && c.code) || "").toUpperCase()).filter((c) => c.length >= 3);
      const inMsg = src ? codes.filter((c) => new RegExp(`(^|[^A-Z0-9])${c}([^A-Z0-9]|$)`).test(String(src.body || "").toUpperCase())) : [];
      if (inMsg.length === 1 && inMsg[0] !== String(text).trim().toUpperCase()) text = inMsg[0];
    }
    const media = !text;
    if (media) text = `[${m.type === "audio" ? "رسالة صوتية" : m.type === "image" ? "صورة" : m.type === "video" ? "فيديو" : m.type === "document" ? "ملف" : "رسالة غير نصية"}]`;
    // dedupe (Meta may deliver the same message twice)
    try { await D.post("wa_messages?on_conflict=wa_id", { shop_id: shop, phone, dir: "in", who: "customer", body: text.slice(0, 4000), wa_id: m.id || null }, "return=minimal"); }
    catch (e) { if (e.status === 409) continue; throw e; }
    // 📣 ad evidence for the Meta ads report: Meta's referral (click-to-WhatsApp ad or post) and/or an ad code typed in
    // the message (#AD-XXXX). Saved even when the assistant is switched off; never blocks the reply if it fails.
    const ref = m.referral && typeof m.referral === "object" ? m.referral : null, adCode = adCodeIn(text);
    if (ref || adCode) {
      const cut = (v, n) => (v === undefined || v === null || v === "" ? null : String(v).slice(0, n));
      await D.post("wa_referrals", { shop_id: shop, phone, wa_id: m.id || null, source_type: ref ? cut(ref.source_type, 20) : null, source_id: ref ? cut(ref.source_id, 64) : null, source_url: ref ? cut(ref.source_url, 500) : null, ctwa_clid: ref ? cut(ref.ctwa_clid, 500) : null, headline: ref ? cut(ref.headline, 300) : null, ad_code: adCode || null }, "return=minimal")
        .catch((e) => console.error("referral", e && e.message));
    }
    const custs = await records(D, shop, "customers", `&data->>phone=eq.${phone}&limit=1`);
    const cust = custs[0] || null;
    const ex = (await D.get(`wa_threads?shop_id=eq.${shop}&phone=eq.${phone}&limit=1`))[0];
    const now = new Date().toISOString();
    let thread = ex;
    if (!ex) thread = (await D.post("wa_threads", { shop_id: shop, phone, name: (contact.profile && contact.profile.name) || (cust && cust.name) || null, customer_id: cust ? cust.id : null, last_text: text.slice(0, 200), last_at: now, unread: 1, ...(media ? { flag: "media", waiting: true } : {}) }))[0];
    else thread = (await D.patch(`wa_threads?shop_id=eq.${shop}&phone=eq.${phone}`, { last_text: text.slice(0, 200), last_at: now, unread: (ex.unread || 0) + 1, ...(ex.mode === "human" ? { waiting: true } : {}), ...(cust && !ex.customer_id ? { customer_id: cust.id } : {}), ...(media && ex.mode !== "human" ? { flag: "media", waiting: true } : {}) }))[0];
    // read receipt (blue ticks) — best effort
    if (m.id && env.WA_TOKEN && env.WA_PHONE_ID) f(`https://graph.facebook.com/${env.WA_API_VERSION || "v21.0"}/${env.WA_PHONE_ID}/messages`, { method: "POST", headers: { Authorization: `Bearer ${env.WA_TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify({ messaging_product: "whatsapp", status: "read", message_id: m.id }) }).catch(() => {});

    // 📱 sign-in to the customer app: the app shows a code (997-123456) and the customer sends it here with one tap.
    // The message itself is the proof that this phone belongs to the customer (customer-api reads it); answered at once, no AI.
    // A word like «دخول» alone gets a personal link that signs them in with one tap (no code to send back).
    const codeLogin = LOGIN_CODE.test(text) && text.length <= 120;
    if (codeLogin || APP_LOGIN_WORD.test(text)) {
      let link = "";
      try { link = await appLoginLink(env, phone); } catch (e) { console.error("login link", e && e.message); }
      const okMsg = codeLogin
        ? `✅ تم تأكيد دخولك لتطبيق مغسلة 997 — ارجع للتطبيق الحين 📱${link ? `\nإذا ما دخلت تلقائياً اضغط هنا:\n${link}` : ""}\n\n✅ You're signed in to the 997 Laundry app — go back to the app.`
        : link ? `📱 رابط دخولك لتطبيق مغسلة 997 — اضغطه وتدخل مباشرة بدون رمز:\n${link}\n\n(الرابط خاص فيك، يشتغل مرة وحدة خلال 30 دقيقة — لا ترسله لأحد)\n📱 Your one-tap sign-in link (private, 30 min).`
        : "📱 تطبيق مغسلة 997: https://997-laundry.github.io/app/";
      if (env.WA_TOKEN && env.WA_PHONE_ID) {
        try { const wid = await waText(env, f, phone, okMsg); await D.post("wa_messages", { shop_id: shop, phone, dir: "out", who: "bot", body: okMsg, wa_id: wid }, "return=minimal"); }
        catch (e) { console.error("login reply", e && e.message); }
      }
      await D.patch(`wa_threads?shop_id=eq.${shop}&phone=eq.${phone}`, { unread: Math.max(0, (thread && thread.unread ? thread.unread : 1) - 1) }).catch(() => {});
      continue;
    }
    // 🎁 a gift code the owner allowed to activate on WhatsApp: answered at once (also when the assistant is off)
    if (!media && (settings.discountCodes || []).some((c) => c && c.type === "pkgbonus" && c.autoWa !== false)) {
      const g0 = await giftCodeIn(D, shop, settings, text, cust).catch((e) => { console.error("gift code", e && e.message); return null; });
      if (g0 && g0.autoWa) {
        try { await claimGift(env, f, D, shop, settings, phone, cust, thread, contact, g0); } catch (e) { console.error("gift claim", e && e.message); }
        continue;
      }
    }
    // 🎁 the customer points at our Instagram gift offer without the code (post link, «25 قطعة», «الإضافة»…): activate it at once
    if (!media && !giftCodeInText(settings, text)) {
      const pg = publicGifts(settings)[0];
      if (pg && offerMention(text, pg.bonus)) {
        const g1 = await giftCodeIn(D, shop, settings, pg.code, cust).catch(() => null);
        if (g1 && (!g1.problem || g1.problem === "claimed")) {
          try { await claimGift(env, f, D, shop, settings, phone, cust, thread, contact, g1); } catch (e) { console.error("offer claim", e && e.message); }
          continue;
        }
      }
    }
    if (!cfg.enabled) continue; // assistant switched off in the system: staff answer from the WhatsApp page
    let resumedAfterHandoff = false;
    if (thread.mode === "human") {
      // quiet while a person is really handling the chat: 12 h after the last staff reply (system or shop phone);
      // handed over but no staff reply yet: quiet for 2 h only — the customer is never left without an answer
      const handAt = thread.human_at ? new Date(thread.human_at).getTime() : 0;
      const lastStaff = (await D.get(`wa_messages?shop_id=eq.${shop}&phone=eq.${phone}&dir=eq.out&who=neq.bot&order=at.desc&limit=1`).catch(() => []))[0];
      const staffAt = lastStaff && lastStaff.at ? new Date(lastStaff.at).getTime() : 0;
      const staffActive = staffAt && staffAt >= handAt - 60e3;
      const quiet = staffActive ? Date.now() - staffAt < (Number(cfg.humanMinutes) > 0 ? Number(cfg.humanMinutes) : HUMAN_MINUTES) * 60e3 : handAt && Date.now() - handAt < HANDOFF_WAIT_HOURS * 3600e3;
      const backToBot = /^(بوت|المساعد|الرد الآلي|bot)$/i.test(text.trim());
      if (quiet && !backToBot) continue; // a person is handling this chat — the assistant stays quiet
      resumedAfterHandoff = !staffActive && !backToBot;
      await D.patch(`wa_threads?shop_id=eq.${shop}&phone=eq.${phone}`, { mode: "bot" }); // the chat stays flagged for staff (waiting)
    }
    const fromAd = !ex && !!(ref || adCode); // first message of a new chat that came from an ad / a post code
    const ctx = { D, shop, phone, cust, thread, settings, text, env, patch: null, note: null, flag: null, gift: null };
    // 🎁 a gift code in this message — or sent earlier in the chat (so a later pickup request still carries it)
    ctx.gift = media ? null : await giftCodeIn(D, shop, settings, text, cust).catch((e) => { console.error("gift code", e && e.message); return null; });
    const giftNow = !!ctx.gift;
    if (giftNow) await D.post("wa_messages", { shop_id: shop, phone, dir: "note", who: "system", body: `🎁 العميل أرسل كود الهدية ${ctx.gift.code} — ${ctx.gift.problem ? `غير صالح (${ctx.gift.problem === "expired" ? "منتهي" : ctx.gift.problem === "used_up" ? "مستنفد" : ctx.gift.problem === "used_by_you" ? "استخدمه من قبل" : ctx.gift.problem === "not_for_you" ? "خاص بعملاء آخرين" : "موقوف"})` : `صالح: +${ctx.gift.bonus} قطعة — طبّقه عند «بيع باقة» في ملف العميل`}` }, "return=minimal").catch(() => {});
    else if (!media && (settings.discountCodes || []).some((c) => c && c.type === "pkgbonus")) {
      const earlier = await D.get(`wa_messages?shop_id=eq.${shop}&phone=eq.${phone}&dir=eq.in&order=at.desc&limit=${HISTORY}`).catch(() => []);
      for (const h of earlier || []) { const g = await giftCodeIn(D, shop, settings, h.body, cust).catch(() => null); if (g) { if (!g.problem) ctx.gift = g; else if (g.problem === "claimed") ctx.gift = { ...g, problem: "", claimed: true }; break; } }
    }
    if (!ctx.gift && !media && publicGifts(settings).length) {
      const g = await giftCodeIn(D, shop, settings, publicGifts(settings)[0].code, cust).catch(() => null);
      if (g && !g.problem) ctx.gift = { ...g, implicit: true };
      else if (g && g.problem === "claimed") ctx.gift = { ...g, problem: "", claimed: true };
    }
    let reply = "";
    // 🧾 a photo right after a BenefitPay package booking is most likely the transfer receipt
    const payPending = media && cust && m.type === "image" ? (await records(D, shop, "suspended_orders", `&data->>customerId=eq.${enc(cust.id)}&data->>kind=eq.pickup`).catch(() => [])).find((r) => r.pkgBuy && r.pkgBuy.pay === "benefitpay" && !r.pkgBuy.soldPkgId && Date.now() - new Date(r.createdAt || 0).getTime() < 3 * 86400e3) : null;
    if (payPending) {
      ctx.patch = { waiting: true, flag: "pickup" };
      ctx.note = `🧾 العميل أرسل صورة — غالباً إيصال BenefitPay لباقة «${payPending.pkgBuy.name}» (${bd(payPending.pkgBuy.price)}). تأكد من وصول المبلغ ثم «بيع الباقة الآن» من صفحة التوصيل.`;
      reply = "وصلنا الإيصال، مشكور 🙏 الموظف بيتأكد من وصول المبلغ ويفعّل باقتك، ونرتّب الاستلام في موعدك 🚚\nGot your receipt, thank you 🙏 we'll confirm the payment and activate your package.";
    } else if (media) {
      ctx.patch = { waiting: true, flag: "media" };
      // one acknowledgement per burst of photos/voice notes (marked with a zero-width space), not one per file
      const outs = await D.get(`wa_messages?shop_id=eq.${shop}&phone=eq.${phone}&dir=eq.out&order=at.desc&limit=4`).catch(() => []);
      const recent = (outs || []).some((o) => o.who === "bot" && String(o.body || "").endsWith("\u200b") && Date.now() - new Date(o.at).getTime() < 15 * 60e3);
      if (!recent) reply = (staffAvailable(cfg)
        ? "وصلتنا رسالتك 👍 الموظف بيشوفها ويرد عليك هنا قريباً.\nGot it 👍 our team will check it and reply here shortly."
        : `وصلتنا رسالتك 👍 الموظف بيشوفها ويرد عليك أول ما يتوفر (الدوام ${cfg.from}–${cfg.to}).\nGot it 👍 our team will reply as soon as they're available.`) + "\u200b";
    } else if (!deps.ai) {
      // no Claude key: never pretend — route to staff
      ctx.patch = { waiting: true, flag: "human" };
      reply = ex ? "" : NO_AI;
      if (HANDOFF_WORDS.test(text)) reply = staffAvailable(cfg) ? "تم 👍 حولتك للموظف، بيرد عليك هنا بأقرب وقت." : `الموظف مو متوفر الحين (الدوام ${cfg.from}–${cfg.to}). خل رسالتك هنا وبنرد عليك أول ما يتوفر 🙏`;
    } else {
      const hist = (await D.get(`wa_messages?shop_id=eq.${shop}&phone=eq.${phone}&dir=neq.note&order=at.desc&limit=${HISTORY}`)).reverse();
      const msgs = [];
      hist.forEach((h) => {
        const role = h.dir === "in" ? "user" : "assistant";
        const content = h.dir === "out" && h.who && h.who !== "bot" ? `(رد الموظف ${h.who}): ${h.body}` : h.body;
        if (msgs.length && msgs[msgs.length - 1].role === role) msgs[msgs.length - 1].content += "\n" + content;
        else msgs.push({ role, content });
      });
      while (msgs.length && msgs[0].role !== "user") msgs.shift();
      const n0 = bhNow();
      const who = cust ? `العميل مسجّل: ${cust.name}${cust.area ? " — " + cust.area : ""}${cust.address ? " — " + cust.address : ""}.` : `عميل جديد غير مسجّل${thread && thread.name ? ` (اسمه في واتساب: ${thread.name})` : ""}.`;
      // context for this turn rides inside the customer's last message (works on every model; no system-role message)
      // language of THIS message decides the reply (the history is mostly Arabic campaign messages, which pulled English customers into Arabic)
      const enMsg = !media && !/[\u0600-\u06FF]/.test(text) && (String(text).match(/[A-Za-z]{2,}/g) || []).length >= 2;
      const ctxText = `[سياق من النظام — ليس من العميل]${enMsg ? " ⚠️ رسالة العميل الأخيرة مكتوبة بالإنجليزية بالكامل: ردك عليها لازم يكون بالإنجليزية فقط (English only)، حتى لو رسائلنا السابقة في المحادثة كانت بالعربي." : ""} الآن: ${n0.weekday} ${n0.date} الساعة ${n0.time} (البحرين). ${who} الموظفون ${staffAvailable(cfg) ? "متاحون الآن" : `غير متاحين الآن (الدوام ${cfg.from}–${cfg.to})`}.${media ? " آخر رسالة من العميل ليست نصاً." : ""}${fromAd ? " هذه أول رسالة من العميل وجاء من إعلاننا، وواتساب أرسل له رسالة ترحيب تلقائية قبل قليل: لا ترحّب ولا تعرض القائمة — ادخل في جواب طلبه مباشرة (مثلاً تفاصيل الباقة التي سأل عنها وسعرها) ثم سؤال واحد يقرّبه من الطلب." : ""}${giftNow ? giftCtx(ctx.gift) : ctx.gift && ctx.gift.implicit ? ` 🎁 عرض «هدية ${ctx.gift.bonus} قطعة» الساري يشمل هذا العميل (بدون كود): book_package يضيف الـ ${ctx.gift.bonus} قطعة تلقائياً. إذا سأل عن العرض أو الإعلان أكّده فوراً واحسب القطع بعد الهدية واطلب الدفع ثم العنوان (القاعدة 20).` : ctx.gift ? ` 🎁 العميل ${ctx.gift.claimed ? "فعّل" : "أرسل"} سابقاً كود الهدية ${ctx.gift.code} وهو صالح ومحفوظ باسمه: +${ctx.gift.bonus} قطعة مجاناً تنضاف تلقائياً لما يشترك (book_package يحسبها). لا تقل «الموظف يأكد الهدية» — أكّدها أنت (احسب القطع بعد الهدية) واطلب الدفع ثم العنوان (القاعدة 20).` : ""}${resumedAfterHandoff ? " حُوّلت هذه المحادثة للموظف سابقاً ولم يرد بعد: اعتذر باختصار عن التأخير وساعد العميل بنفسك، وأخبره أن طلبه ما زال عند الموظف للمتابعة — لا تحوّله مرة ثانية إلا إذا طلب." : ""}`;
      const last = msgs[msgs.length - 1];
      if (last && last.role === "user") last.content = [{ type: "text", text: ctxText }, ...(typeof last.content === "string" ? [{ type: "text", text: last.content }] : last.content)];
      else msgs.push({ role: "user", content: ctxText });
      const system = [{ type: "text", text: RULES }, { type: "text", text: `بيانات المحل (المصدر الوحيد للأسعار والخدمات):\n${knowledge(settings, profile, garments, env)}`, cache_control: { type: "ephemeral" } }];
      try {
        const out = await askClaude(deps.ai, env, system, msgs, ctx);
        reply = out.text || (out.refusal ? "عذراً، ما أقدر أساعد في هذا الطلب. تبي أحولك للموظف؟" : "");
        // the reply says the chat was handed to staff but the hand-off tool was not used: make it true (never a false promise)
        if (reply && !(ctx.patch && ctx.patch.flag) && /حوّلت|حولت|حولتك|حوّلتك|بلغت الموظف|بلّغت الموظف|transferred|handed (your|the) (chat|conversation)|passed (it|your (details|message|request)) (on )?to (our |a )?(staff|team)/i.test(reply)) {
          await runTool("request_human", { reason: `تحويل تلقائي — رد المساعد ذكر التحويل: ${text.slice(0, 160)}` }, ctx);
        }
      } catch (e) {
        const why = `${(e && e.status) || ""} ${(e && e.message) || e}`.trim().slice(0, 400);
        console.error("claude", why);
        ctx.note = `${ctx.note ? ctx.note + "\n" : ""}⚠️ تعذّر رد المساعد الذكي (Claude): ${why}`;
        ctx.patch = { ...(ctx.patch || {}), waiting: true, flag: "human" };
        reply = "عذراً، صار عندي خلل بسيط 🙏 بلغت الموظف وبيرد عليك هنا.";
      }
    }
    if (ctx.note) await D.post("wa_messages", { shop_id: shop, phone, dir: "note", who: "system", body: ctx.note.slice(0, 4000) }, "return=minimal");
    if (ctx.patch || ctx.flag) await D.patch(`wa_threads?shop_id=eq.${shop}&phone=eq.${phone}`, { ...(ctx.flag ? { flag: ctx.flag, waiting: true } : {}), ...(ctx.patch || {}), ...(ctx.cust && !thread.customer_id ? { customer_id: ctx.cust.id } : {}) });
    // the customer sent another message while this answer was being written: let that newer turn answer everything at once
    if (reply) reply = scrubPhones(reply, [profile && profile.phone, profile && profile.whatsapp]);
    if (reply && m.id && deps.ai) {
      const latest = (await D.get(`wa_messages?shop_id=eq.${shop}&phone=eq.${phone}&dir=eq.in&order=at.desc&limit=1`).catch(() => []))[0];
      if (latest && latest.wa_id && latest.wa_id !== m.id) reply = "";
    }
    if (reply && env.WA_TOKEN && env.WA_PHONE_ID) {
      if (!(ctx.patch && ctx.patch.flag)) reply += await appFooterFor(env, D, shop, phone, ctx.cust || cust, reply).catch((e) => { console.error("app footer", e && e.message); return ""; });
      try {
        const wid = await waText(env, f, phone, reply);
        await D.post("wa_messages", { shop_id: shop, phone, dir: "out", who: "bot", body: reply.slice(0, 4000), wa_id: wid }, "return=minimal");
        // first contact: no language buttons (they made the chat feel automated) — the reply follows the customer's own language
        if (false && !ex && deps.ai && !fromAd) {
          try {
            const bid = await waButtons(env, f, phone, "🌐 تبي نكمل بأي لغة؟\nWhich language would you like?", [["lang_ar", "العربية"], ["lang_en", "English"]]);
            await D.post("wa_messages", { shop_id: shop, phone, dir: "out", who: "bot", body: "🌐 العربية / English", wa_id: bid }, "return=minimal");
          } catch (e) { console.error("buttons", e && e.message); }
        }
      } catch (e) { console.error("send", e && e.message); await D.post("wa_messages", { shop_id: shop, phone, dir: "note", who: "system", body: `⚠️ تعذّر إرسال رد المساعد: ${(e && e.message) || ""}`.slice(0, 500) }, "return=minimal"); }
    }
  }
}

/* ===================== staff actions from the system (signed-in shop members) ===================== */
async function member(env, f, req) {
  const auth = req.headers.get("authorization") || "";
  if (!/^Bearer\s+\S+/.test(auth)) return null;
  const u = await f(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: auth } });
  if (!u.ok) return null;
  const user = await u.json().catch(() => null);
  if (!user || !user.id) return null;
  const rows = await db(env, f).get(`shop_members?user_id=eq.${enc(user.id)}&active=eq.true&select=shop_id,role,display_name&limit=1`);
  return rows && rows[0] ? { id: user.id, shop: rows[0].shop_id, role: rows[0].role, name: rows[0].display_name || "الموظف" } : null;
}

export async function handle(req, env, deps) {
  deps = deps || {};
  const f = deps.fetch || fetch;
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return json(500, { error: "server not configured" });
  const url = new URL(req.url);
  // Meta webhook verification (once, when you save the webhook in Meta)
  if (req.method === "GET") {
    const ok = url.searchParams.get("hub.mode") === "subscribe" && env.WA_VERIFY_TOKEN && url.searchParams.get("hub.verify_token") === env.WA_VERIFY_TOKEN;
    return ok ? new Response(url.searchParams.get("hub.challenge") || "", { status: 200 }) : new Response("forbidden", { status: 403 });
  }
  if (req.method !== "POST") return json(405, { error: "method not allowed" });
  const raw = await req.text();
  const sig = req.headers.get("x-hub-signature-256");
  if (sig !== null) {
    // from Meta: answer at once; the work continues in the background (Meta resends if it waits too long)
    if (!(await verifySig(env, raw, sig))) return json(401, { error: "bad signature" });
    let payload = null; try { payload = JSON.parse(raw); } catch (e) { return json(400, { error: "bad json" }); }
    const job = handleInbound(env, deps, payload).catch((e) => console.error("inbound", e && e.message));
    if (deps.waitUntil) { deps.waitUntil(job); return json(200, { ok: true }); }
    await job; return json(200, { ok: true });
  }
  // from the system (staff)
  const me = await member(env, f, req);
  if (!me) return json(401, { error: "sign in first" });
  let body = {}; try { body = JSON.parse(raw || "{}"); } catch (e) { return json(400, { error: "bad request" }); }
  const D = db(env, f);
  if (body.action === "ping") {
    const model = env.WA_BOT_MODEL || "claude-sonnet-5-5";
    // a real (free) call: proves the Claude key works and can use the model, not just that it is set
    let ai = !!deps.ai, aiError = null;
    if (deps.ai && deps.ai.models && typeof deps.ai.models.retrieve === "function") {
      try { await deps.ai.models.retrieve(model); } catch (e) { ai = false; aiError = `${(e && e.status) || ""} ${(e && e.message) || e}`.trim().slice(0, 300); }
    }
    return json(200, { ok: true, whatsapp: !!(env.WA_TOKEN && env.WA_PHONE_ID), signature: !!env.WA_APP_SECRET, verify: !!env.WA_VERIFY_TOKEN, ai, aiError, model });
  }
  if (body.action === "reply") {
    const to = String(body.to || "").replace(/\D/g, ""), text = String(body.text || "").trim();
    if (!/^\d{8,15}$/.test(to) || !text) return json(400, { error: "bad request" });
    if (!(env.WA_TOKEN && env.WA_PHONE_ID)) return json(503, { error: "whatsapp not configured" });
    let wid;
    try { wid = await waText(env, f, to, text); } catch (e) { return json(502, { error: "send failed", detail: e.message }); }
    const now = new Date().toISOString();
    await D.post("wa_messages", { shop_id: me.shop, phone: to, dir: "out", who: me.name, body: text.slice(0, 4000), wa_id: wid }, "return=minimal");
    const keepBot = body.keepBot === true;
    const ex = (await D.get(`wa_threads?shop_id=eq.${me.shop}&phone=eq.${to}&limit=1`))[0];
    const patch = { last_text: text.slice(0, 200), last_at: now, unread: 0, waiting: false, ...(keepBot ? {} : { mode: "human", human_at: now }) };
    if (ex) await D.patch(`wa_threads?shop_id=eq.${me.shop}&phone=eq.${to}`, patch);
    else await D.post("wa_threads", { shop_id: me.shop, phone: to, ...patch }, "return=minimal");
    return json(200, { ok: true, id: wid });
  }
  // 📨 an approved Meta template (marketing campaigns): reaches customers outside the 24-hour window. The chat keeps the assistant.
  if (body.action === "template") {
    const to = String(body.to || "").replace(/\D/g, ""), name = String(body.name || "").trim(), lang = String(body.lang || "ar").trim();
    const params = tplParams(body.params);
    if (!/^\d{8,15}$/.test(to) || !/^[a-z0-9_]{1,512}$/.test(name) || !/^[a-z]{2,3}(_[A-Z]{2})?$/.test(lang)) return json(400, { error: "bad request" });
    if (!["owner", "manager"].includes(me.role)) return json(403, { error: "owner or manager only" });
    if (!(env.WA_TOKEN && env.WA_PHONE_ID)) return json(503, { error: "whatsapp not configured" });
    let wid;
    try { wid = await waTemplate(env, f, to, name, lang, params); } catch (e) { return json(502, { error: "send failed", detail: e.message }); }
    const now = new Date().toISOString();
    const shown = String(body.text || `[${name}] ${params.join(" · ")}`).slice(0, 4000);
    await D.post("wa_messages", { shop_id: me.shop, phone: to, dir: "out", who: "bot", body: shown, wa_id: wid }, "return=minimal").catch(() => {});
    const ex = (await D.get(`wa_threads?shop_id=eq.${me.shop}&phone=eq.${to}&limit=1`))[0];
    if (ex) await D.patch(`wa_threads?shop_id=eq.${me.shop}&phone=eq.${to}`, { last_text: shown.slice(0, 200), last_at: now });
    else await D.post("wa_threads", { shop_id: me.shop, phone: to, last_text: shown.slice(0, 200), last_at: now }, "return=minimal");
    return json(200, { ok: true, id: wid });
  }
  // 👋 welcome message for a new customer (sent once per phone, whichever device asks first): free text when the customer
  // wrote to us in the last 24 hours, otherwise the approved template. The chat keeps the assistant.
  if (body.action === "welcome") {
    const to = String(body.to || "").replace(/\D/g, ""), text = String(body.text || "").trim().slice(0, 4000);
    const tpl = String(body.template || "").trim(), lang = String(body.lang || "ar").trim(), params = tplParams(body.params);
    if (!/^\d{8,15}$/.test(to) || !text || (tpl && !/^[a-z0-9_]{1,512}$/.test(tpl)) || !/^[a-z]{2,3}(_[A-Z]{2})?$/.test(lang)) return json(400, { error: "bad request" });
    if (!(env.WA_TOKEN && env.WA_PHONE_ID)) return json(503, { error: "whatsapp not configured" });
    const lock = `welcome:${me.shop}:${to}`;
    try { await D.post("wa_messages", { shop_id: me.shop, phone: to, dir: "note", who: "system", body: "👋 رسالة ترحيب تلقائية للعميل الجديد", wa_id: lock }, "return=minimal"); }
    catch (e) { if (e.status === 409) return json(200, { ok: true, already: true }); throw e; }
    let wid = null, via = "", why = "";
    try {
      if (await inWindow(D, me.shop, to)) { wid = await waText(env, f, to, text); via = "text"; }
      else if (tpl) { wid = await waTemplate(env, f, to, tpl, lang, params); via = "template"; }
      else why = "outside the 24-hour window and no template";
    } catch (e) { why = (e && e.message) || "send failed"; }
    if (!via) {
      // free the lock so a later try (e.g. once the template is approved) can send it
      await D.patch(`wa_messages?wa_id=eq.${enc(lock)}`, { wa_id: null, body: `⚠️ تعذّر إرسال رسالة الترحيب: ${why}`.slice(0, 500) }).catch(() => {});
      return json(502, { error: "send failed", detail: why });
    }
    const now = new Date().toISOString(), shown = String(via === "template" && body.templateText ? body.templateText : text).slice(0, 4000);
    await D.post("wa_messages", { shop_id: me.shop, phone: to, dir: "out", who: "bot", body: shown, wa_id: wid }, "return=minimal").catch(() => {});
    const ex = (await D.get(`wa_threads?shop_id=eq.${me.shop}&phone=eq.${to}&limit=1`))[0];
    if (ex) await D.patch(`wa_threads?shop_id=eq.${me.shop}&phone=eq.${to}`, { last_text: shown.slice(0, 200), last_at: now });
    else await D.post("wa_threads", { shop_id: me.shop, phone: to, name: String(body.name || "").slice(0, 60) || null, last_text: shown.slice(0, 200), last_at: now }, "return=minimal");
    return json(200, { ok: true, via, id: wid });
  }
  return json(400, { error: "unknown action" });
}

// keys pasted with an Arabic keyboard can carry invisible marks (RLM, NBSP, zero-width…) that break HTTP headers
const cleanKey = (v) => (v == null ? v : String(v).replace(/[^\x21-\x7E]/g, ""));
const cleanEnv = (e) => ({ ...e, ANTHROPIC_API_KEY: cleanKey(e.ANTHROPIC_API_KEY), WA_TOKEN: cleanKey(e.WA_TOKEN), WA_PHONE_ID: cleanKey(e.WA_PHONE_ID), WA_APP_SECRET: cleanKey(e.WA_APP_SECRET), WA_VERIFY_TOKEN: cleanKey(e.WA_VERIFY_TOKEN) });
export { cleanKey };

if (typeof Deno !== "undefined") {
  const env = cleanEnv(Deno.env.toObject());
  let ai = null;
  if (env.ANTHROPIC_API_KEY) {
    const { default: Anthropic } = await import("npm:@anthropic-ai/sdk");
    ai = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
  }
  const waitUntil = globalThis.EdgeRuntime && typeof globalThis.EdgeRuntime.waitUntil === "function" ? (p) => globalThis.EdgeRuntime.waitUntil(p) : null;
  // any unexpected error still answers with CORS headers, so the system shows the real reason instead of "no internet"
  Deno.serve(async (req) => {
    try { return await handle(req, cleanEnv(Deno.env.toObject()), { ai, waitUntil }); }
    catch (e) { console.error("handler", e && e.message); return json(500, { error: "server error", detail: String((e && e.message) || e).slice(0, 300) }); }
  });
}
