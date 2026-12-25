// Arabic first (Bahraini tone), English second. One dictionary — screens call t("key").
import type { Lang, Slot } from "./types";

const ar = {
  payBenefit: "ادفع ببنفت باي", paySecure: "دفع آمن عبر بوابة دفع مرخّصة من مصرف البحرين المركزي — ما نشوف ولا نحفظ بيانات حسابك", payOff: "الدفع من التطبيق متوقف مؤقتاً — ادفع عند الاستلام", payNothing: "ما عليك مبلغ مستحق الحين 👍", payError: "تعذّر فتح صفحة الدفع — حاول مرة ثانية",
  payDone: "تم الدفع، شكراً لك", payWait: "ننتظر تأكيد بنفت باي…", payFailed: "ما تم الدفع", payRecorded: "انسجلت الدفعة في حسابك تلقائياً", payPkgOn: "تفعّلت باقتك:", payWaitSub: "إذا دفعت، يتأكد خلال دقايق ويظهر في حسابك", payFailedSub: "ما انخصم منك شي. تقدر تحاول مرة ثانية", tapClose: "اضغط للإغلاق", buyPkg: "اشترك وادفع ببنفت باي", payOrder: "ادفع الطلب ببنفت باي", payOrderDone: "انسجل الدفع لطلبك",
  terms: "الشروط والأحكام", refunds: "سياسة الاسترجاع",
  appName: "مغسلة 997", tagline: "نظافة ترتاح لها 💙",
  loginTitle: "حياك الله في مغسلة 997", loginSub: "طلباتك، باقتك، وحجز الاستلام من البيت — كلها في مكان واحد.",
  loginHow1: "اضغط الزر — يفتح لك واتساب برسالة جاهزة", loginHow2: "أرسل الرسالة كما هي (فيها رمز دخولك)", loginHow3: "ارجع هنا — تدخل تلقائياً ✅",
  loginBtn: "الدخول عبر واتساب", loginWaiting: "ننتظر رسالتك على واتساب…", loginResend: "ما فتح واتساب؟ اضغط هنا", loginCode: "رمز الدخول",
  loginOneTap: "ضغطة وحدة — ترسل الرسالة الجاهزة وترجع، وتدخل تلقائياً ✅", loginAltTitle: "أو أسهل: رابط دخول مباشر", loginAltBody: "أرسل كلمة «دخول» لواتساب المغسلة ويوصلك رابط خاص — تضغطه وتدخل فوراً بدون أي رمز.", loginAltBtn: "أرسل «دخول» على واتساب ←",
  loginLinkUsed: "هذا الرابط مستخدم من قبل — أرسل «دخول» مرة ثانية ويوصلك رابط جديد", loginLinkExpired: "انتهت صلاحية الرابط — أرسل «دخول» مرة ثانية ويوصلك رابط جديد", loginStay: "تبقى داخل على هذا الجهاز ولا تحتاج تسجيل دخول مرة ثانية.",
  loginExpired: "انتهت صلاحية الرمز — اضغط الزر مرة ثانية", loginErr: "تعذّر الاتصال — تأكد من الإنترنت وحاول مرة ثانية", loginPrivacy: "رقمك يُستخدم فقط لعرض طلباتك. لا نشاركه مع أحد.",
  tabHome: "الرئيسية", tabOrders: "طلباتي", tabBook: "احجز", tabPrices: "الأسعار", tabAccount: "حسابي",
  hello: "هلا والله", morning: "صباح الخير", evening: "مساء الخير",
  debtBanner: "عليك مبلغ متبقي", creditBanner: "لك رصيد عندنا", activeOrders: "طلباتك الحالية", noActive: "ما عندك طلبات حالياً",
  bookPickup: "احجز استلام من البيت", bookSub: "نجي ناخذ ملابسك ونرجعها نظيفة لين بابك", prices: "الأسعار والباقات", chatUs: "كلمنا على واتساب",
  myPackage: "باقتي", piecesLeft: "قطعة متبقية", of: "من", expires: "تنتهي", noExpiry: "بدون تاريخ انتهاء", freeTrips: "توصيلات مجانية", forPackage: "للباقة", perMonth: "شهرياً",
  pending: "طلبات بانتظار التأكيد", pickupReq: "استلام من البيت", dropReq: "توصيل الطلب", awaiting: "بانتظار تأكيد المحل", confirmedReq: "تم التأكيد ✓",
  st_received: "قيد التنظيف", st_ready: "جاهز للاستلام", st_delivered: "تم التسليم", st_cancelled: "ملغي",
  step1: "استلمنا", step2: "نغسل ونكوي", step3: "جاهز", step4: "تم التسليم",
  order: "طلب", pcs: "قطعة", owed: "المتبقي", paid: "مدفوع ✓", payLater: "على الحساب", total: "الإجمالي", fromPackage: "من الباقة 🎟",
  urgent: "مستعجل ⚡", items: "القطع", payment: "الدفع", timeline: "مراحل الطلب", receipt: "الإيصال", openReceipt: "فتح الإيصال",
  deliverHome: "وصّلوه لي البيت", deliveryOnWay: "خرج للتوصيل 🛵", deliveryPending: "بيوصلك للبيت", deliveryDone: "وُصّل ✓",
  rate: "قيّم الطلب", rateThanks: "مشكور على تقييمك 🌷", rateNote: "ملاحظة (اختياري)", send: "إرسال",
  allOrders: "كل الطلبات", noOrders: "ما عندك طلبات للحين — احجز أول استلام من البيت 👇",
  area: "المنطقة", areaPh: "مثال: الرفاع", address: "العنوان", addressPh: "مجمع، طريق، منزل / شقة", useLocation: "📍 استخدم موقعي الحالي", locationSet: "✓ تم تحديد موقعك",
  locationDenied: "ما قدرنا نحدد موقعك — اكتب العنوان", day: "اليوم", time: "الوقت", deliverBack: "نرجّعها لك البيت بعد التنظيف", notes: "ملاحظة للمندوب (اختياري)", notesPh: "مثال: اتصل قبل الوصول",
  confirmBooking: "تأكيد الحجز", booked: "أبشر! وصل طلبك ✅", bookedSub: "بيأكد لك المحل الموعد على واتساب قريباً.", already: "عندك موعد استلام مسجّل من قبل — ما يحتاج تحجز مرة ثانية 👍",
  today: "اليوم", tomorrow: "بكرة",
  slot_morning: "صباحاً 8–12", slot_noon: "ظهراً 12–4", slot_evening: "مساءً 4–8", slot_night: "ليلاً 8–12",
  feeNote: "رسوم المشوار", freeWithPkg: "مجاني لعملاء الباقات", search: "ابحث عن قطعة…", packages: "الباقات", subscribe: "اشترك عبر واتساب", perPiece: "للقطعة",
  days: "يوم", trips: "توصيلات", bonus: "هدية", servicesAll: "الكل",
  offerFree: "قطعة مجاناً", offerOff: "خصم", offerUntil: "لين", offerStarts: "يبدأ", offerLast: "آخر يوم", offerAll: "مع أي باقة", offerIron: "مع باقات الكوي", offerWashiron: "مع باقات الغسيل والكوي", offerSeePkgs: "شوف الباقات", insteadOf: "بدل",
  account: "حسابي", phone: "الجوال", balance: "الرصيد", language: "اللغة", logout: "تسجيل الخروج", logoutQ: "متأكد تبي تطلع من حسابك؟", yes: "نعم", no: "لا",
  shopInfo: "عن المحل", hours: "ساعات العمل", callShop: "اتصل بالمحل", privacy: "الخصوصية", version: "الإصدار",
  retry: "إعادة المحاولة", offline: "ما في اتصال بالإنترنت", loading: "لحظة…", error: "صار خطأ — حاول مرة ثانية", signInAgain: "سجّل دخولك مرة ثانية",
  bd: "د.ب", close: "إغلاق", back: "رجوع", requestSent: "أبشر! وصل طلب التوصيل ✅",
  beforeDiscount: "قبل الخصم", discountVal: "الخصم", finalTotal: "الإجمالي النهائي", paidSoFar: "المدفوع", dueNow: "المطلوب دفعه",
  loyaltyCard: "بطاقة الولاء", points: "نقطة", worth: "تساوي", toNext: "باقي", forTier: "للفئة", commitment: "التزامك بالدفع",
  loyaltyHow: "كل 1 د.ب تدفعها = {perBD} نقطة · كل {rp} نقطة = {rv} د.ب رصيد. اطلب الاستبدال من المحل أو على واتساب.", redeem: "استبدال النقاط على واتساب",
  moneyTitle: "حسابك معنا", onAccount: "على الحساب", readyToPay: "طلبات جاهزة للدفع", onPickup: "يُدفع عند الاستلام (قيد التنظيف)", allClear: "حسابك صافي — ما عليك شي ✅", payOnPickup: "يُدفع عند الاستلام", seeOrders: "شوف التفاصيل ←",
  rewardIn: "باقي {n} نقطة على مكافأة {v}", rewardReady: "🎁 عندك مكافأة جاهزة — تقدر تستبدلها الحين", tiersTitle: "مستويات البطاقة", tierFrom: "من {min} صرف خلال 90 يوم", tierPerk: "خصم {d}% في عروضنا", youAreHere: "مستواك الحالي",
  howEarn: "كيف أجمع النقاط وأستفيد منها؟", earn1: "💵 كل 1 د.ب تدفعها = {perBD} نقطة", earn2: "🎁 كل {rp} نقطة = {rv} د.ب تنضاف لرصيدك", earn3: "🧾 الرصيد ينخصم من طلباتك الجاية تلقائياً", earn4: "📈 كل ما زاد صرفك خلال 90 يوم ترتفع فئتك وتكبر خصوماتك", earn5: "💙 الدفع في وقته يرفع نسبة التزامك",
  earnedTotal: "جمعت", redeemedTotal: "استبدلت", tapMore: "اضغط للتفاصيل", hideMore: "إخفاء", used: "مستخدم", usageHistory: "سجل الاستهلاك",
  statsTitle: "إحصائياتك معنا", statOrders: "طلب", statPieces: "قطعة", statSpent: "إجمالي الصرف", statSince: "عميل من",
  welcomeTitle: "أهلاً فيك في تطبيق مغسلة 997 🎉", welcome1: "🧺 تابع كل طلب لحظة بلحظة لين يجهز", welcome2: "🎟 باقتك ونقاطك وحسابك — كلها هنا وبنفس أرقام المحل", welcome3: "🚚 احجز استلام أو توصيل من البيت بضغطة", gotIt: "تمام 👍",
  installTitle: "📲 خلّ التطبيق على شاشتك الرئيسية", installIos: "في سفاري: اضغط زر المشاركة ⬆️ ثم «إضافة إلى الشاشة الرئيسية»", installAndroid: "اضغط «تثبيت» ويصير التطبيق على جوالك مثل أي تطبيق", installBtn: "تثبيت", later: "لاحقاً",
  loginKeyBad: "رابطك الشخصي تغيّر أو انتهى — أرسل «دخول» على واتساب ويوصلك رابط جديد",
  urgentTitle: "⚡ توصيل مستعجل", urgentSub: "نستلم بأقرب وقت اليوم وترجع لك خلال {h} ساعات", urgentPrice: "السعر: {p}", urgentDouble: "ضعف السعر العادي", urgentPct: "+{n}% على السعر", urgentBadge: "⚡ مستعجل",
  ptsMine: "نقاطك", ptsTitle: "كيف تجمع النقاط؟", ptsStep1: "كل 1 د.ب تدفعه = {per} نقاط", ptsStep2: "كل {rp} نقطة = {rv} رصيد ينخصم من طلبك", ptsStep3: "كل ما ترتفع فئتك تاخذ خصم لين {d}% في عروضنا", ptsStep3b: "كل ما ترتفع فئتك تكبر خصوماتك",
  ptsLeft: "باقي {n} نقطة وتاخذ {rv} رصيد 🎁", ptsCta: "اطلب الحين واجمع نقاط",
  heroCta: "اطلب استلام من البيت", heroSub: "نستلم ونرجّعها لك نظيفة ومكوية", qPrices: "الأسعار", qUrgent: "مستعجل", qOrders: "طلباتي", qChat: "واتساب", noActiveCta: "اطلب أول طلب الحين",
  urgentPromo: "⚡ تحتاجها مستعجل؟", urgentPromoSub: "استلام وتوصيل مستعجل — جاهزة خلال {h} ساعات", urgentDeliver: "⚡ وصّلوه لي بأقرب وقت اليوم",
};
type Dict = typeof ar;
const en: Dict = {
  payBenefit: "Pay with BenefitPay", paySecure: "Secure payment through a CBB-licensed payment gateway — we never see or store your account details", payOff: "In-app payment is paused — pay on collection", payNothing: "Nothing to pay right now 👍", payError: "Couldn't open the payment page — please try again",
  payDone: "Paid — thank you", payWait: "Waiting for BenefitPay to confirm…", payFailed: "Payment not completed", payRecorded: "The payment is recorded in your account", payPkgOn: "Your package is active:", payWaitSub: "If you paid, it confirms within minutes and shows in your account", payFailedSub: "Nothing was charged. You can try again", tapClose: "Tap to close", buyPkg: "Subscribe & pay with BenefitPay", payOrder: "Pay this order with BenefitPay", payOrderDone: "Payment recorded for your order",
  terms: "Terms & conditions", refunds: "Refund policy",
  appName: "997 Laundry", tagline: "Clean you can trust 💙",
  loginTitle: "Welcome to 997 Laundry", loginSub: "Your orders, your package and home pickup — all in one place.",
  loginHow1: "Tap the button — WhatsApp opens with a ready message", loginHow2: "Send it as is (it carries your sign-in code)", loginHow3: "Come back here — you're signed in ✅",
  loginBtn: "Sign in with WhatsApp", loginWaiting: "Waiting for your WhatsApp message…", loginResend: "WhatsApp didn't open? Tap here", loginCode: "Sign-in code",
  loginOneTap: "One tap — send the ready message, come back, and you're in ✅", loginAltTitle: "Even easier: a direct sign-in link", loginAltBody: "Send the word «دخول» (or \"login\") to the shop's WhatsApp and you'll get a private link — tap it and you're in, no code.", loginAltBtn: "Send «دخول» on WhatsApp →",
  loginLinkUsed: "This link was already used — send «دخول» again for a new one", loginLinkExpired: "This link expired — send «دخول» again for a new one", loginStay: "You stay signed in on this device.",
  loginExpired: "The code expired — tap the button again", loginErr: "Couldn't connect — check the internet and try again", loginPrivacy: "Your number is used only to show your orders. We never share it.",
  tabHome: "Home", tabOrders: "Orders", tabBook: "Book", tabPrices: "Prices", tabAccount: "Account",
  hello: "Hi", morning: "Good morning", evening: "Good evening",
  debtBanner: "Amount remaining", creditBanner: "Your credit with us", activeOrders: "Your current orders", noActive: "No orders in progress",
  bookPickup: "Book a home pickup", bookSub: "We collect your clothes and bring them back clean", prices: "Prices & packages", chatUs: "Chat with us on WhatsApp",
  myPackage: "My package", piecesLeft: "pieces left", of: "of", expires: "Expires", noExpiry: "No expiry", freeTrips: "free deliveries", forPackage: "for the package", perMonth: "a month",
  pending: "Waiting for confirmation", pickupReq: "Home pickup", dropReq: "Order delivery", awaiting: "Waiting for the shop to confirm", confirmedReq: "Confirmed ✓",
  st_received: "Being cleaned", st_ready: "Ready for pickup", st_delivered: "Delivered", st_cancelled: "Cancelled",
  step1: "Received", step2: "Washing & ironing", step3: "Ready", step4: "Delivered",
  order: "Order", pcs: "pcs", owed: "Remaining", paid: "Paid ✓", payLater: "On account", total: "Total", fromPackage: "From package 🎟",
  urgent: "Urgent ⚡", items: "Items", payment: "Payment", timeline: "Order progress", receipt: "Receipt", openReceipt: "Open receipt",
  deliverHome: "Deliver it to my home", deliveryOnWay: "Out for delivery 🛵", deliveryPending: "Will be delivered home", deliveryDone: "Delivered ✓",
  rate: "Rate this order", rateThanks: "Thanks for your rating 🌷", rateNote: "Note (optional)", send: "Send",
  allOrders: "All orders", noOrders: "No orders yet — book your first home pickup 👇",
  area: "Area", areaPh: "e.g. Riffa", address: "Address", addressPh: "Block, road, house / flat", useLocation: "📍 Use my current location", locationSet: "✓ Location set",
  locationDenied: "Couldn't get your location — type the address", day: "Day", time: "Time", deliverBack: "Deliver back home after cleaning", notes: "Note for the driver (optional)", notesPh: "e.g. call before arriving",
  confirmBooking: "Confirm booking", booked: "Done! Your request is in ✅", bookedSub: "The shop will confirm the time on WhatsApp shortly.", already: "You already have a pickup booked — no need to book again 👍",
  today: "Today", tomorrow: "Tomorrow",
  slot_morning: "Morning 8–12", slot_noon: "Afternoon 12–4", slot_evening: "Evening 4–8", slot_night: "Night 8–12",
  feeNote: "Trip fee", freeWithPkg: "free for package customers", search: "Search for an item…", packages: "Packages", subscribe: "Subscribe on WhatsApp", perPiece: "per piece",
  days: "days", trips: "deliveries", bonus: "Gift", servicesAll: "All",
  offerFree: "free pieces", offerOff: "off", offerUntil: "until", offerStarts: "starts", offerLast: "last day", offerAll: "with any package", offerIron: "with iron-only packages", offerWashiron: "with wash & iron packages", offerSeePkgs: "See packages", insteadOf: "instead of",
  account: "Account", phone: "Phone", balance: "Balance", language: "Language", logout: "Sign out", logoutQ: "Sign out of your account?", yes: "Yes", no: "No",
  shopInfo: "About the shop", hours: "Opening hours", callShop: "Call the shop", privacy: "Privacy", version: "Version",
  retry: "Try again", offline: "No internet connection", loading: "One moment…", error: "Something went wrong — try again", signInAgain: "Please sign in again",
  bd: "BD", close: "Close", back: "Back", requestSent: "Done! Delivery request sent ✅",
  beforeDiscount: "Before discount", discountVal: "Discount", finalTotal: "Final total", paidSoFar: "Paid", dueNow: "Amount to pay",
  loyaltyCard: "Loyalty card", points: "points", worth: "worth", toNext: "", forTier: "more to reach", commitment: "Payment commitment",
  loyaltyHow: "Every 1 BD you pay = {perBD} points · every {rp} points = {rv} BD credit. Ask the shop or on WhatsApp to redeem.", redeem: "Redeem on WhatsApp",
  moneyTitle: "Your account", onAccount: "On account", readyToPay: "Ready orders to pay", onPickup: "To pay on pickup (being cleaned)", allClear: "All clear — nothing to pay ✅", payOnPickup: "Pay on pickup", seeOrders: "See details →",
  rewardIn: "{n} more points to a {v} reward", rewardReady: "🎁 You have a reward ready — redeem it now", tiersTitle: "Card tiers", tierFrom: "from {min} spent in 90 days", tierPerk: "{d}% off in our offers", youAreHere: "Your tier",
  howEarn: "How do I earn & use points?", earn1: "💵 Every 1 BD you pay = {perBD} points", earn2: "🎁 Every {rp} points = {rv} BD added to your credit", earn3: "🧾 Your credit comes off your next orders automatically", earn4: "📈 The more you spend in 90 days, the higher your tier and your discounts", earn5: "💙 Paying on time raises your commitment score",
  earnedTotal: "Earned", redeemedTotal: "Redeemed", tapMore: "Tap for details", hideMore: "Hide", used: "used", usageHistory: "Usage history",
  statsTitle: "Your stats", statOrders: "orders", statPieces: "pieces", statSpent: "Total spent", statSince: "Customer since",
  welcomeTitle: "Welcome to the 997 Laundry app 🎉", welcome1: "🧺 Follow every order live until it's ready", welcome2: "🎟 Your package, points and account — all here, same figures as the shop", welcome3: "🚚 Book a home pickup or delivery in one tap", gotIt: "Got it 👍",
  installTitle: "📲 Add the app to your home screen", installIos: "In Safari: tap Share ⬆️ then “Add to Home Screen”", installAndroid: "Tap “Install” and it sits on your phone like any app", installBtn: "Install", later: "Later",
  loginKeyBad: "Your personal link has changed or expired — send “login” on WhatsApp for a new one",
  urgentTitle: "⚡ Urgent delivery", urgentSub: "We collect at the earliest time today and it's back within {h} hours", urgentPrice: "Price: {p}", urgentDouble: "double the normal price", urgentPct: "+{n}% on the price", urgentBadge: "⚡ Urgent",
  ptsMine: "Your points", ptsTitle: "How to collect points", ptsStep1: "Every 1 BD you pay = {per} points", ptsStep2: "Every {rp} points = {rv} credit off your order", ptsStep3: "Higher tier = up to {d}% off in our offers", ptsStep3b: "Higher tier = bigger discounts",
  ptsLeft: "{n} more points for a {rv} reward 🎁", ptsCta: "Order now & collect points",
  heroCta: "Book a home pickup", heroSub: "We collect and bring it back clean & ironed", qPrices: "Prices", qUrgent: "Urgent", qOrders: "My orders", qChat: "WhatsApp", noActiveCta: "Place your first order",
  urgentPromo: "⚡ Need it urgently?", urgentPromoSub: "Urgent pickup & delivery — ready within {h} hours", urgentDeliver: "⚡ Deliver it at the earliest time today",
};
export type TKey = keyof Dict;
export const DICT: Record<Lang, Dict> = { ar, en };
export const slotKey = (s: Slot | string) => (`slot_${s}` as TKey);
export const money = (n: number, lang: Lang) => `${(Math.round((Number(n) || 0) * 1000) / 1000).toFixed(3)} ${DICT[lang].bd}`;
export function dayLabel(ymd: string, lang: Lang, today: string) {
  if (!ymd) return "";
  if (ymd === today) return DICT[lang].today;
  const t = new Date(today + "T12:00:00Z"); t.setUTCDate(t.getUTCDate() + 1);
  if (ymd === t.toISOString().slice(0, 10)) return DICT[lang].tomorrow;
  try { return new Date(ymd + "T12:00:00Z").toLocaleDateString(lang === "ar" ? "ar-BH" : "en-GB", { weekday: "long", day: "numeric", month: "numeric", timeZone: "UTC" }); } catch { return ymd; }
}
export function bhToday() {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Bahrain", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
export function fmtDate(iso: string, lang: Lang) {
  if (!iso) return "";
  try { return new Date(iso).toLocaleString(lang === "ar" ? "ar-BH" : "en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Bahrain" }); } catch { return iso.slice(0, 16); }
}
