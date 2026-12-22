// ⭐ Home points card: the customer's points + tier + progress to the next reward, and — always visible, no tap —
// how points are earned (the shop's real rules: points per BD, points per reward, best tier discount), with an order button.
import React from "react";
import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { Row, T, useDir } from "./ui";
import { C } from "../lib/theme";
import { useSession } from "../lib/session";
import { money } from "../lib/i18n";
import type { Loyalty } from "../lib/types";

const fill = (s: string, v: Record<string, string | number>) => Object.entries(v).reduce((a, [k, x]) => a.split(`{${k}}`).join(String(x)), s);
const ICON: Record<string, string> = { bronze: "🥉", silver: "🥈", gold: "🥇", platinum: "💎" };

function Rule({ icon, text, bg }: { icon: string; text: string; bg: string }) {
  return (
    <Row gap={10} style={{ marginTop: 8 }}>
      <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: bg, alignItems: "center", justifyContent: "center" }}><T size={15} center>{icon}</T></View>
      <T size={14} w="m" style={{ flex: 1 }}>{text}</T>
    </Row>
  );
}

export function PointsHow({ l }: { l: Loyalty }) {
  const { t, lang } = useSession(); const { start } = useDir();
  const rp = l.redeemPoints || 500, per = l.perBD || 10;
  const toReward = l.toNextReward !== undefined ? l.toNextReward : Math.max(0, rp - l.points);
  const ready = l.points >= rp;
  const pct = ready ? 1 : Math.max(0.03, Math.min(1, (rp - toReward) / rp));
  const best = Math.max(0, ...(l.tiers || []).map((x) => Number(x.discount) || 0));
  return (
    <View style={{ marginTop: 12, borderRadius: 20, backgroundColor: "#fff", borderWidth: 1, borderColor: C.line, overflow: "hidden" }}>
      {/* points + tier + progress */}
      <Pressable onPress={() => router.push("/account")} style={{ backgroundColor: C.navy, padding: 16, overflow: "hidden" }}>
        <View pointerEvents="none" style={{ position: "absolute", width: 160, height: 160, borderRadius: 80, backgroundColor: C.blue, opacity: 0.35, top: -80, [start === "flex-end" ? "left" : "right"]: -40 } as any} />
        <Row style={{ justifyContent: "space-between" }}>
          <T color="#bcd7e8" w="b" size={13}>⭐ {t("ptsMine")}</T>
          <View style={{ backgroundColor: "#ffffff22", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 2 }}><T color="#fff" w="b" size={12}>{ICON[l.tier] || "⭐"} {lang === "ar" ? l.tierAr : l.tierEn}</T></View>
        </Row>
        <Row gap={6} style={{ alignItems: "flex-end", marginTop: 2 }}>
          <T color="#fff" w="x" size={32}>{l.points.toLocaleString("en-US")}</T>
          <T color="#ffffffcc" size={13} style={{ marginBottom: 6 }}>{t("points")}{l.value > 0 ? ` = ${money(l.value, lang)}` : ""}</T>
        </Row>
        <View style={{ height: 8, borderRadius: 4, backgroundColor: "#ffffff30", overflow: "hidden", alignItems: start, marginTop: 4 }}>
          <View style={{ width: `${pct * 100}%`, height: 8, borderRadius: 4, backgroundColor: "#f5c451" }} />
        </View>
        <Row style={{ justifyContent: "space-between", marginTop: 6 }}>
          <T color="#fff" w="b" size={12} style={{ flex: 1 }}>{ready ? t("rewardReady") : fill(t("ptsLeft"), { n: toReward.toLocaleString("en-US"), rv: money(l.redeemValue, lang) })}</T>
          <T color="#ffffff99" size={11} style={{ letterSpacing: 1 }}>{l.cardNo}</T>
        </Row>
      </Pressable>
      {/* how to collect — always open */}
      <View style={{ padding: 14, paddingTop: 10 }}>
        <T w="x" size={15}>💡 {t("ptsTitle")}</T>
        <Rule icon="💵" bg={C.soft} text={fill(t("ptsStep1"), { per })} />
        <Rule icon="🎁" bg={C.goldSoft} text={fill(t("ptsStep2"), { rp: rp.toLocaleString("en-US"), rv: money(l.redeemValue, lang) })} />
        <Rule icon="🏅" bg={C.greenSoft} text={best > 0 ? fill(t("ptsStep3"), { d: best }) : t("ptsStep3b")} />
        <Pressable onPress={() => router.push("/book")} style={({ pressed }) => ({ marginTop: 12, backgroundColor: C.blue, borderRadius: 12, paddingVertical: 11, alignItems: "center", opacity: pressed ? 0.85 : 1 })}>
          <T w="b" color="#fff" center size={15}>🚚 {t("ptsCta")}</T>
        </Pressable>
      </View>
    </View>
  );
}
