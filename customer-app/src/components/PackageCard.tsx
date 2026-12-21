// 🎟 A package: pieces left (counted from the orders, like the shop's customer file), used, expiry, deliveries,
// and — on tap — the last orders that used it.
import React, { useState } from "react";
import { View } from "react-native";
import { Card, Row, T, useDir } from "./ui";
import { C } from "../lib/theme";
import { useSession } from "../lib/session";
import { fmtDate } from "../lib/i18n";
import type { Pkg } from "../lib/types";

export function PackageCard({ p }: { p: Pkg }) {
  const { t, lang } = useSession(); const { start } = useDir();
  const [open, setOpen] = useState(false);
  const pct = p.total ? Math.max(0, Math.min(1, p.left / p.total)) : 0;
  const used = p.used !== undefined ? p.used : Math.max(0, p.total - p.left);
  const uses = p.uses || [];
  const low = pct <= 0.2;
  return (
    <Card tone="gold" style={{ marginBottom: 12 }} onPress={uses.length ? () => setOpen(!open) : undefined}>
      <Row style={{ justifyContent: "space-between" }}>
        <T w="x" size={16} style={{ flex: 1 }}>🎟 {p.name}</T>
        {p.expired ? <T w="b" color={C.red} size={13}>⛔</T> : null}
      </Row>
      <Row style={{ marginTop: 8, alignItems: "flex-end" }} gap={6}>
        <T w="x" size={34} color={low ? C.orange : C.navy}>{p.left}</T>
        <T color={C.muted} style={{ marginBottom: 6 }}>{t("piecesLeft")} {t("of")} {p.total}</T>
      </Row>
      <View style={{ height: 10, borderRadius: 5, backgroundColor: "#efe3c4", marginTop: 6, overflow: "hidden", alignItems: start }}>
        <View style={{ width: `${pct * 100}%`, height: 10, backgroundColor: low ? C.orange : C.gold, borderRadius: 5 }} />
      </View>
      <Row style={{ justifyContent: "space-between", marginTop: 10, flexWrap: "wrap" }}>
        <T size={13} color={C.muted}>✂️ {used} {t("used")}</T>
        <T size={13} color={C.muted}>⏳ {p.expiresAt ? `${t("expires")} ${p.expiresAt}` : t("noExpiry")}</T>
      </Row>
      {p.trips > 0 ? <T size={13} color={C.muted} style={{ marginTop: 2 }}>🚚 {p.trips} {t("freeTrips")} {p.tripsPeriod === "total" ? t("forPackage") : t("perMonth")}</T> : null}
      {uses.length ? (
        open ? (
          <View style={{ marginTop: 10, borderTopWidth: 1, borderTopColor: "#efe3c4", paddingTop: 8 }}>
            <T w="b" size={13}>{t("usageHistory")}</T>
            {uses.map((u, i) => (
              <Row key={i} style={{ justifyContent: "space-between", marginTop: 4 }}>
                <T size={13} color={C.muted}>{t("order")} #{u.number} · {fmtDate(u.at, lang)}</T><T size={13} w="b" color={C.navy}>−{u.qty}</T>
              </Row>
            ))}
            <T size={12} color={C.blue} w="b" style={{ marginTop: 6 }}>{t("hideMore")}</T>
          </View>
        ) : <T size={12} color={C.blue} w="b" style={{ marginTop: 8 }}>📜 {t("usageHistory")} — {t("tapMore")}</T>
      ) : null}
    </Card>
  );
}
