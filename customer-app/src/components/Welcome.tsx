// First-run welcome (once per device) and, on the web, a hint to put the app on the home screen.
import React, { useEffect, useState } from "react";
import { Platform, Pressable, View } from "react-native";
import { Btn, Card, Row, T } from "./ui";
import { C } from "../lib/theme";
import { useSession } from "../lib/session";
import { getItem, setItem } from "../lib/storage";

let deferred: any = null; // Chrome / Android: the browser's own "install app" prompt, kept for the button
if (Platform.OS === "web" && typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e: any) => { e.preventDefault(); deferred = e; });
}
const standalone = () => Platform.OS === "web" && typeof window !== "undefined" && (window.matchMedia?.("(display-mode: standalone)").matches || (navigator as any).standalone === true);
const ios = () => Platform.OS === "web" && typeof navigator !== "undefined" && /iPhone|iPad|iPod/.test(navigator.userAgent);

export function Welcome() {
  const { t } = useSession();
  const [state, setState] = useState<"" | "welcome" | "install" | "none">("");
  useEffect(() => {
    (async () => {
      const [w, i] = await Promise.all([getItem("l997c_welcomed"), getItem("l997c_install_hint")]);
      if (!w) setState("welcome");
      else if (Platform.OS === "web" && !standalone() && !i) setState("install");
      else setState("none");
    })();
  }, []);
  if (state === "welcome") return (
    <Card tone="soft" style={{ marginTop: 12 }}>
      <T w="x" size={17} color={C.navy}>{t("welcomeTitle")}</T>
      {[t("welcome1"), t("welcome2"), t("welcome3")].map((s, i) => <T key={i} size={14} style={{ marginTop: 6 }}>{s}</T>)}
      <Btn title={t("gotIt")} onPress={() => { setItem("l997c_welcomed", "1"); setState(Platform.OS === "web" && !standalone() ? "install" : "none"); }} style={{ marginTop: 12, minHeight: 44 }} />
    </Card>
  );
  if (state === "install") {
    const done = () => { setItem("l997c_install_hint", "1"); setState("none"); };
    return (
      <Card style={{ marginTop: 12, borderColor: C.blue }}>
        <T w="b" color={C.navy}>{t("installTitle")}</T>
        <T size={13} color={C.muted} style={{ marginTop: 4 }}>{ios() || !deferred ? t("installIos") : t("installAndroid")}</T>
        <Row style={{ marginTop: 10 }} gap={10}>
          {deferred && !ios() ? <Btn title={t("installBtn")} onPress={async () => { try { deferred.prompt(); await deferred.userChoice; } catch { /* ignore */ } deferred = null; done(); }} style={{ flex: 1, minHeight: 42 }} /> : null}
          <Pressable onPress={done} style={{ paddingVertical: 10, paddingHorizontal: 14 }}><T w="b" color={C.blue}>{t("later")}</T></Pressable>
        </Row>
      </Card>
    );
  }
  return <View />;
}
