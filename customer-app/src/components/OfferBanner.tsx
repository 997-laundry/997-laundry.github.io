// 🎉 The shop's current offers (set by the owner in the system: Settings → Packages → Offers), same source as the WhatsApp assistant.
import React from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { Card, Row, T } from "./ui";
import { C } from "../lib/theme";
import { useSession } from "../lib/session";
import type { Offer } from "../lib/types";

export const offerDate = (ymd: string, lang: "ar" | "en") => {
  if (!ymd) return "";
  try { return new Date(ymd + "T12:00:00Z").toLocaleDateString(lang === "ar" ? "ar-BH" : "en-GB", { day: "numeric", month: "long", timeZone: "UTC" }); } catch { return ymd; }
};

export function OfferBanner({ offers, link = true }: { offers: Offer[]; link?: boolean }) {
  const { t, lang } = useSession();
  if (!offers.length) return null;
  return (
    <View style={{ marginTop: 12, gap: 10 }}>
      {offers.map((o) => {
        const title = lang === "en" && o.titleEn ? o.titleEn : o.title;
        const scope = o.scope === "iron" ? t("offerIron") : o.scope === "washiron" ? t("offerWashiron") : t("offerAll");
        const what = o.kind === "bonus" ? `+${o.value} ${t("offerFree")} ${scope}` : o.kind === "discount" ? `${o.value}% ${t("offerOff")} ${scope}` : "";
        const when = o.live ? (o.to ? `${t("offerUntil")} ${offerDate(o.to, lang)}` : "") : `${t("offerStarts")} ${offerDate(o.from, lang)}`;
        return (
          <Card key={o.id || title} tone="gold" onPress={link ? () => router.push("/prices") : undefined} style={{ borderColor: C.gold }}>
            <Row style={{ justifyContent: "space-between" }} gap={8}>
              <T w="x" size={16} color={C.navy} style={{ flex: 1 }}>🎉 {title}</T>
              {when ? <T size={12} w="b" color={C.gold}>{when}</T> : null}
            </Row>
            {what ? <T w="b" size={15} style={{ marginTop: 6 }}>{what}</T> : null}
            {o.details ? <T size={13} color={C.muted} style={{ marginTop: 4 }}>{o.details}</T> : null}
            {link ? <T size={13} w="b" color={C.blue} style={{ marginTop: 6 }}>{t("offerSeePkgs")} {lang === "ar" ? "←" : "→"}</T> : null}
          </Card>
        );
      })}
    </View>
  );
}
