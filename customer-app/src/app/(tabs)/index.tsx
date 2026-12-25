// Home: greeting, money banner, live orders with progress, package, pending requests, quick actions.
import React from "react";
import { Linking, Pressable, View } from "react-native";
import { router } from "expo-router";
import { useSession } from "../../lib/session";
import { Badge, Btn, Card, Empty, Loading, Logo, Row, Screen, Section, T } from "../../components/ui";
import { OrderCard } from "../../components/OrderCard";
import { PackageCard } from "../../components/PackageCard";
import { OfferBanner } from "../../components/OfferBanner";
import { MoneyCard } from "../../components/MoneyCard";
import { PayResultCard } from "../../components/Pay";
import { Welcome } from "../../components/Welcome";
import { UrgentPromo } from "../../components/Urgent";
import { PointsHow } from "../../components/PointsHow";
import { C } from "../../lib/theme";
import { bhToday, dayLabel, slotKey } from "../../lib/i18n";
import { SHOP_WHATSAPP } from "../../lib/config";

export default function HomeScreen() {
  const { t, lang, home, homeError, loadingHome, refreshHome, catalog } = useSession();
  const h = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: "Asia/Bahrain" }).format(new Date()));
  const wa = (catalog && catalog.shop.phone) || SHOP_WHATSAPP;
  if (!home) return <Screen>{homeError ? <><Empty icon="📡" text={t(homeError === "offline" ? "offline" : "error")} /><Btn title={t("retry")} onPress={refreshHome} /></> : <Loading label={t("loading")} />}</Screen>;
  // «أم أحمد» / «بو علي» stay whole; otherwise the first name only
  const parts = (home.customer.name || "").trim().split(/\s+/);
  const first = /^(أم|ام|أبو|ابو|بو|بن|عبد|Um|Umm|Abu|Bu)$/i.test(parts[0] || "") || parts.length <= 2 && parts.join(" ").length <= 12 ? parts.slice(0, 2).join(" ") : parts[0];
  const quick: [string, string, string, string, () => void][] = [
    ["🏷️", t("qPrices"), "#9a7413", C.goldSoft, () => router.push("/prices")],
    ["⚡", t("qUrgent"), C.orange, C.orangeSoft, () => router.push("/book?urgent=1")],
    ["🧺", t("qOrders"), C.blue, C.soft, () => router.push("/orders")],
    ["💬", t("qChat"), C.wa, C.greenSoft, () => Linking.openURL(`https://wa.me/${wa}`)],
  ];
  return (
    <Screen onRefresh={refreshHome} refreshing={loadingHome}>
      {/* hero: greeting + the main action (order) */}
      <View style={{ backgroundColor: C.navy, borderRadius: 22, padding: 18, overflow: "hidden" }}>
        <View pointerEvents="none" style={{ position: "absolute", width: 220, height: 220, borderRadius: 110, backgroundColor: C.blue, opacity: 0.3, top: -120, left: -70 }} />
        <View pointerEvents="none" style={{ position: "absolute", width: 130, height: 130, borderRadius: 65, backgroundColor: C.sky, opacity: 0.22, bottom: -70, right: 30 }} />
        <Row style={{ justifyContent: "space-between" }}>
          <View style={{ flex: 1 }}>
            <T color="#bcd7e8" size={13}>{h < 12 ? t("morning") : t("evening")} 👋</T>
            <T color="#fff" w="x" size={22}>{t("hello")} {first}</T>
          </View>
          <Logo size={48} white />
        </Row>
        <Pressable onPress={() => router.push("/book")} style={({ pressed }) => ({ marginTop: 14, backgroundColor: "#fff", borderRadius: 14, paddingVertical: 12, paddingHorizontal: 14, opacity: pressed ? 0.9 : 1 })}>
          <Row gap={10}>
            <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: C.soft, alignItems: "center", justifyContent: "center" }}><T size={20} center>🚚</T></View>
            <View style={{ flex: 1 }}>
              <T w="x" size={16} color={C.navy}>{t("heroCta")}</T>
              <T size={12} color={C.muted}>{t("heroSub")}</T>
            </View>
            <T w="x" size={18} color={C.blue}>{lang === "ar" ? "‹" : "›"}</T>
          </Row>
        </Pressable>
      </View>

      {/* small, tidy shortcuts */}
      <Row gap={8} style={{ marginTop: 12, alignItems: "stretch" }}>
        {quick.map(([icon, label, color, bg, go]) => (
          <Pressable key={label} onPress={go} style={({ pressed }) => ({ flex: 1, flexBasis: 0, backgroundColor: "#fff", borderRadius: 16, borderWidth: 1, borderColor: C.line, paddingVertical: 10, alignItems: "center", opacity: pressed ? 0.85 : 1 })}>
            <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: bg, alignItems: "center", justifyContent: "center" }}><T size={18} center>{icon}</T></View>
            <T w="b" size={12} center color={color} numberOfLines={1} style={{ marginTop: 4 }}>{label}</T>
          </Pressable>
        ))}
      </Row>

      <Welcome />

      <PayResultCard />

      <MoneyCard h={home} />

      <OfferBanner offers={(catalog && catalog.offers) || []} />

      {home.loyalty ? <PointsHow l={home.loyalty} /> : null}

      <UrgentPromo />

      {home.requests.length ? <>
        <Section title={`⏳ ${t("pending")}`} />
        {home.requests.map((r) => (
          <Card key={r.id} tone="soft" style={{ marginBottom: 10 }}>
            <Row style={{ justifyContent: "space-between" }}>
              <T w="b">{r.kind === "pickup" ? `🚚 ${t("pickupReq")}` : `📦 ${t("dropReq")} #${r.orderNumber}`}{r.urgent ? `  ${t("urgentBadge")}` : ""}</T>
              <Badge label={r.confirmed ? t("confirmedReq") : t("awaiting")} color={r.confirmed ? C.green : C.orange} bg={r.confirmed ? C.greenSoft : C.orangeSoft} />
            </Row>
            <T color={C.muted} size={14} style={{ marginTop: 4 }}>⏰ {dayLabel(r.date, lang, bhToday())} · {t(slotKey(r.slot))}</T>
            {r.address ? <T color={C.muted} size={13} numberOfLines={1}>📍 {r.address}</T> : null}
          </Card>
        ))}
      </> : null}

      <Section title={t("activeOrders")} action={home.recent.length ? t("allOrders") : undefined} onAction={() => router.push("/orders")} />
      {home.active.length ? home.active.map((o) => <OrderCard key={o.id} o={o} />) : <Card><Empty icon="🧺" text={t("noActive")} /><Btn title={t("noActiveCta")} icon="🚚" onPress={() => router.push("/book")} /></Card>}

      {home.packages.length ? <>
        <Section title={`🎟 ${t("myPackage")}`} />
        {home.packages.map((p) => <PackageCard key={p.id} p={p} />)}
      </> : null}
    </Screen>
  );
}
