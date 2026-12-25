// 💳 BenefitPay button + the result card shown when the customer comes back from the payment page.
import React from "react";
import { View } from "react-native";
import { Btn, Card, Row, T } from "./ui";
import { C } from "../lib/theme";
import { useSession } from "../lib/session";
import { money } from "../lib/i18n";
import { PayKind, usePay } from "../lib/pay";

export function PayButton({ kind, id, amount, title }: { kind: PayKind; id?: string; amount: number; title?: string }) {
  const { t, lang } = useSession();
  const { on, busy, start, error } = usePay();
  if (!on || !(amount > 0)) return null;
  return (
    <View style={{ marginTop: 12 }}>
      <Btn kind="gold" icon="💳" loading={busy} title={`${title || t("payBenefit")} · ${money(amount, lang)}`} onPress={() => start(kind, id)} style={{ minHeight: 48 }} />
      <T size={11} color={C.faint} center style={{ marginTop: 6 }}>🔒 {t("paySecure")}</T>
      {error ? <T size={13} color={C.red} center style={{ marginTop: 4 }}>{t(error === "off" ? "payOff" : error === "nothing" ? "payNothing" : error === "offline" ? "offline" : "payError")}</T> : null}
    </View>
  );
}

export function PayResultCard() {
  const { t, lang } = useSession();
  const { result, dismiss } = usePay();
  if (!result) return null;
  const ok = result.status === "paid", wait = result.status === "pending";
  return (
    <Card tone={ok ? "green" : wait ? "soft" : "red"} style={{ marginTop: 12 }} onPress={dismiss}>
      <Row style={{ justifyContent: "space-between" }}>
        <T w="x" size={16} color={ok ? C.green : wait ? C.navy : C.red}>{ok ? `✅ ${t("payDone")}` : wait ? `⏳ ${t("payWait")}` : `✖ ${t("payFailed")}`}</T>
        {result.amount ? <T w="x" size={18} color={ok ? C.green : C.navy}>{money(result.amount, lang)}</T> : null}
      </Row>
      <T size={13} color={C.muted} style={{ marginTop: 4 }}>{ok ? (result.target === "package" ? `${t("payPkgOn")} ${result.packageName || ""}` : result.target === "order" && result.orderNumber ? `${t("payOrderDone")} #${result.orderNumber}` : t("payRecorded")) : wait ? t("payWaitSub") : t("payFailedSub")}</T>
      <T size={12} color={C.blue} w="b" style={{ marginTop: 6 }}>{t("tapClose")}</T>
    </Card>
  );
}
