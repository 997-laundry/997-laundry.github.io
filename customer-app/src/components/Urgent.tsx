// ⚡ Urgent service: a switch for pickup / delivery requests and a promo card — hours & price from the shop's settings.
import React from "react";
import { Switch, View } from "react-native";
import { router } from "expo-router";
import { Card, Row, T } from "./ui";
import { C } from "../lib/theme";
import { useSession } from "../lib/session";

export function useUrgent() {
  const { t, catalog } = useSession();
  const u = catalog?.urgent;
  const on = !!u && u.on !== false && u.hours > 0;
  const pct = u?.percent ?? 100;
  const price = pct === 100 ? t("urgentDouble") : pct > 0 ? t("urgentPct").replace("{n}", String(pct)) : "";
  return { on, hours: u?.hours || 6, price };
}

export function UrgentSwitch({ value, onChange, deliver }: { value: boolean; onChange: (v: boolean) => void; deliver?: boolean }) {
  const { t } = useSession(); const u = useUrgent();
  if (!u.on) return null;
  return (
    <Card tone={value ? "gold" : undefined} style={{ marginTop: 12, borderColor: value ? C.orange : C.line }}>
      <Row style={{ justifyContent: "space-between" }}>
        <View style={{ flex: 1 }}>
          <T w="x" color={value ? C.orange : C.navy}>{deliver ? t("urgentDeliver") : t("urgentTitle")}</T>
          {!deliver ? <T size={13} color={C.muted}>{t("urgentSub").replace("{h}", String(u.hours))}</T> : null}
          {!deliver && u.price ? <T size={13} color={C.muted}>{t("urgentPrice").replace("{p}", u.price)}</T> : null}
        </View>
        <Switch testID="urgent" value={value} onValueChange={onChange} trackColor={{ true: C.orange, false: C.line }} />
      </Row>
    </Card>
  );
}

export function UrgentPromo() {
  const { t } = useSession(); const u = useUrgent();
  if (!u.on) return null;
  return (
    <Card onPress={() => router.push("/book?urgent=1")} style={{ marginTop: 12, borderColor: "#f3c27a", backgroundColor: "#fff8ec" }}>
      <Row style={{ justifyContent: "space-between" }}>
        <View style={{ flex: 1 }}>
          <T w="x" color={C.orange}>{t("urgentPromo")}</T>
          <T size={13} color={C.muted}>{t("urgentPromoSub").replace("{h}", String(u.hours))}{u.price ? ` · ${u.price}` : ""}</T>
        </View>
        <T size={26}>🛵</T>
      </Row>
    </Card>
  );
}
