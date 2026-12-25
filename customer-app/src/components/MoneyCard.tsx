// 💳 The customer's money, exactly as the shop's customer file shows it (customer-api → the system's finance engine):
// owed now = debt (on account) + ready orders not paid yet · in progress = to pay on pickup · credit = prepaid balance.
import React from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { Card, Row, T } from "./ui";
import { C } from "../lib/theme";
import { useSession } from "../lib/session";
import { money } from "../lib/i18n";
import type { Home } from "../lib/types";
import { PayButton } from "./Pay";

export function moneyOf(h: Home) {
  const owed = Number(h.owedTotal) || 0, debt = Number(h.debt) || 0;
  const dueNow = h.dueNow !== undefined ? Number(h.dueNow) || 0 : Math.max(0, owed - debt);
  return { owed, debt, dueNow, inProgress: Number(h.inProgress) || 0, credit: Number(h.credit) || 0 };
}

export function MoneyCard({ h, full }: { h: Home; full?: boolean }) {
  const { t, lang } = useSession();
  const m = moneyOf(h);
  const line = (label: string, v: number, color: string) => (
    <Row style={{ justifyContent: "space-between", marginTop: 6 }}><T size={13} color={C.muted}>{label}</T><T size={14} w="b" color={color}>{money(v, lang)}</T></Row>
  );
  const pickup = m.inProgress > 0 ? line(`⏳ ${t("onPickup")}`, m.inProgress, C.orange) : null;
  if (m.owed > 0) return (
    <Card tone="red" style={{ marginTop: 12 }} onPress={full ? undefined : () => router.push("/orders")}>
      <Row style={{ justifyContent: "space-between" }}><T w="b" color={C.red}>💳 {t("debtBanner")}</T><T w="x" size={20} color={C.red}>{money(m.owed, lang)}</T></Row>
      {m.debt > 0 && m.dueNow > 0 ? <>{line(`📒 ${t("onAccount")}`, m.debt, C.red)}{line(`✅ ${t("readyToPay")}`, m.dueNow, C.red)}</>
        : <T size={13} color={C.muted} style={{ marginTop: 4 }}>{m.debt > 0 ? `📒 ${t("onAccount")}` : `✅ ${t("readyToPay")}`}</T>}
      {pickup}
      {m.credit > 0 ? line(`💙 ${t("creditBanner")}`, m.credit, C.green) : null}
      {!full ? <T size={12} w="b" color={C.blue} style={{ marginTop: 8 }}>{t("seeOrders")}</T> : null}
      <PayButton kind="owed" amount={m.owed} />
    </Card>
  );
  if (m.credit > 0) return (
    <Card tone="green" style={{ marginTop: 12 }}>
      <Row style={{ justifyContent: "space-between" }}><T w="b" color={C.green}>💙 {t("creditBanner")}</T><T w="x" size={20} color={C.green}>{money(m.credit, lang)}</T></Row>
      {pickup}
    </Card>
  );
  if (m.inProgress > 0) return (
    <Card tone="soft" style={{ marginTop: 12 }}>
      <Row style={{ justifyContent: "space-between" }}><T w="b" color={C.navy}>⏳ {t("payOnPickup")}</T><T w="x" size={18} color={C.navy}>{money(m.inProgress, lang)}</T></Row>
    </Card>
  );
  return full ? <Card tone="green" style={{ marginTop: 12 }}><T w="b" color={C.green}>{t("allClear")}</T></Card> : <View />;
}
