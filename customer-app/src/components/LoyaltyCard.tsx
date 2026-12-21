// 💳 The electronic loyalty card — the same numbers as the shop's loyalty page (customer-api → FIN.customerStats):
// tier, card number, points & their value, progress to the next reward and the next tier; tap for the tier ladder and
// how points are earned and used; redeem on WhatsApp when a reward is ready.
import React, { useState } from "react";
import { Linking, Pressable, View } from "react-native";
import { Card, Row, T, useDir } from "./ui";
import { C, F } from "../lib/theme";
import { useSession } from "../lib/session";
import { money } from "../lib/i18n";
import { SHOP_WHATSAPP } from "../lib/config";
import type { Loyalty } from "../lib/types";

const BG: Record<string, [string, string]> = { bronze: ["#8a5a2b", "#c08a4e"], silver: ["#5b6b7a", "#9fb0bf"], gold: ["#9a7413", "#d8b44a"], platinum: ["#0f2a44", "#2f8eb8"] };
const ICON: Record<string, string> = { bronze: "🥉", silver: "🥈", gold: "🥇", platinum: "💎" };
const fill = (s: string, v: Record<string, string | number>) => Object.entries(v).reduce((a, [k, x]) => a.split(`{${k}}`).join(String(x)), s);

function Bar({ pct, color, track }: { pct: number; color: string; track: string }) {
  const { start } = useDir();
  return <View style={{ height: 7, borderRadius: 4, backgroundColor: track, overflow: "hidden", alignItems: start }}><View style={{ width: `${Math.max(4, Math.min(100, pct * 100))}%`, height: 7, backgroundColor: color, borderRadius: 4 }} /></View>;
}

export function LoyaltyCard({ l, compact }: { l: Loyalty; compact?: boolean }) {
  const { t, lang, catalog } = useSession(); const { start } = useDir();
  const [open, setOpen] = useState(false);
  const [a, b] = BG[l.tier] || BG.bronze;
  const tierName = lang === "ar" ? l.tierAr : l.tierEn;
  const tierPct = l.next ? Math.max(0.04, Math.min(1, l.spent90 / (l.spent90 + l.next.need || 1))) : 1;
  const rp = l.redeemPoints || 1, toReward = l.toNextReward !== undefined ? l.toNextReward : Math.max(0, rp - l.points);
  const ready = l.points >= rp;
  const wa = (catalog && catalog.shop.phone) || SHOP_WHATSAPP;
  const redeem = () => Linking.openURL(`https://wa.me/${wa}?text=${encodeURIComponent(lang === "ar" ? `هلا، أبي أستبدل نقاط بطاقة الولاء (${l.cardNo}) — رصيدي ${l.points} نقطة` : `Hi, I'd like to redeem my loyalty points (${l.cardNo}) — ${l.points} points`)}`);
  const vars = { perBD: l.perBD, rp, rv: l.redeemValue.toFixed(3) };
  return (
    <View>
      <View style={{ borderRadius: 22, padding: 18, marginTop: 12, backgroundColor: a, overflow: "hidden" }}>
        <View style={{ position: "absolute", width: 220, height: 220, borderRadius: 110, backgroundColor: b, opacity: 0.55, top: -90, [start === "flex-end" ? "left" : "right"]: -70 } as any} />
        <Row style={{ justifyContent: "space-between" }}>
          <T color="#fff" w="b" size={14}>💳 {t("loyaltyCard")}</T>
          <T color="#fff" w="x" size={15}>{ICON[l.tier] || "⭐"} {tierName}</T>
        </Row>
        <Row style={{ marginTop: 10, alignItems: "flex-end" }} gap={6}>
          <T color="#fff" w="x" size={38} style={{ fontFamily: F.x }}>{l.points.toLocaleString("en-US")}</T>
          <T color="#ffffffdd" style={{ marginBottom: 8 }}>{t("points")}{l.value > 0 ? ` · ${t("worth")} ${money(l.value, lang)}` : ""}</T>
        </Row>
        <T color="#ffffffcc" size={13} style={{ letterSpacing: 2 }}>{l.cardNo}</T>
        {/* progress to the next reward (points) */}
        <View style={{ marginTop: 10 }}>
          <Bar pct={ready ? 1 : l.points / rp} color="#fff" track="#ffffff40" />
          <T color="#ffffffee" size={12} w="b" style={{ marginTop: 4 }}>{ready ? t("rewardReady") : fill(t("rewardIn"), { n: toReward.toLocaleString("en-US"), v: money(l.redeemValue, lang) })}</T>
        </View>
        {l.next ? (
          <View style={{ marginTop: 8 }}>
            <Bar pct={tierPct} color="#ffffffaa" track="#ffffff30" />
            <T color="#ffffffdd" size={12} style={{ marginTop: 4 }}>{lang === "ar" ? `${t("toNext")} ${money(l.next.need, lang)} ${t("forTier")} ${l.next.ar}` : `${money(l.next.need, lang)} ${t("forTier")} ${l.next.en}`}</T>
          </View>
        ) : null}
        {!compact ? <>
          <T color="#ffffffdd" size={12} style={{ marginTop: 10 }}>💙 {t("commitment")}: {l.commitment}%{l.earned !== undefined ? `  ·  ⭐ ${t("earnedTotal")} ${l.earned.toLocaleString("en-US")}  ·  🎁 ${t("redeemedTotal")} ${(l.redeemed || 0).toLocaleString("en-US")}` : ""}</T>
          {ready ? (
            <Pressable onPress={redeem} style={{ marginTop: 12, backgroundColor: "#fff", borderRadius: 12, paddingVertical: 11, alignItems: "center" }}>
              <T w="b" color={a} center>🎁 {t("redeem")}</T>
            </Pressable>
          ) : null}
        </> : null}
      </View>
      {!compact ? (
        <Card style={{ marginTop: 10 }} onPress={() => setOpen(!open)}>
          <Row style={{ justifyContent: "space-between" }}><T w="b">💡 {t("howEarn")}</T><T w="b" color={C.blue}>{open ? "▲" : "▼"}</T></Row>
          {open ? <>
            {[t("earn1"), t("earn2"), t("earn3"), t("earn4"), t("earn5")].map((s, i) => <T key={i} size={14} color={C.text} style={{ marginTop: 6 }}>{fill(s, vars)}</T>)}
            {l.tiers && l.tiers.length ? <>
              <T w="b" style={{ marginTop: 12 }}>🏅 {t("tiersTitle")}</T>
              {l.tiers.map((x) => {
                const me = x.id === l.tier, [c1] = BG[x.id] || BG.bronze;
                return (
                  <Row key={x.id} style={{ marginTop: 8, padding: 10, borderRadius: 12, backgroundColor: me ? C.soft : "#f7f9fb", borderWidth: me ? 2 : 0, borderColor: c1, justifyContent: "space-between" }}>
                    <View style={{ flex: 1 }}>
                      <T w="b" color={c1}>{ICON[x.id] || "⭐"} {lang === "ar" ? x.ar : x.en}{me ? `  · ${t("youAreHere")}` : ""}</T>
                      <T size={12} color={C.muted}>{x.min > 0 ? fill(t("tierFrom"), { min: money(x.min, lang) }) : "—"}</T>
                    </View>
                    {x.discount > 0 ? <T size={13} w="b" color={C.green}>{fill(t("tierPerk"), { d: x.discount })}</T> : null}
                  </Row>
                );
              })}
            </> : null}
          </> : <T size={12} color={C.muted} style={{ marginTop: 4 }}>{t("tapMore")}</T>}
        </Card>
      ) : null}
    </View>
  );
}
