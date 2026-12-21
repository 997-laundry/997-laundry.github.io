// Sign in with WhatsApp — two easy ways, no password, no SMS:
//  1) tap the button: WhatsApp opens with a ready message (a one-time code) → send → back here, signed in at once;
//  2) or send the word «دخول» to the shop's WhatsApp: the assistant answers with a personal link that signs in with one tap.
// The pending code is kept on the device, so coming back from WhatsApp (even if the browser reloaded the page) signs in.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Linking, Platform, Pressable, View } from "react-native";
import { api, ApiError } from "../lib/api";
import { useSession } from "../lib/session";
import { getItem, removeItem, setItem } from "../lib/storage";
import { Btn, Card, Logo, Row, Screen, T } from "../components/ui";
import { C } from "../lib/theme";

interface Start { code: string; nonce: string; expiresAt: number; link: string; shopNumber?: string }
const PENDING = "l997c_pending";

export default function Login() {
  const { t, lang, setLang, signIn, linkErr } = useSession();
  const [start, setStart] = useState<Start | null>(null);
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const startRef = useRef<Start | null>(null);
  const checking = useRef(false);

  const stop = useCallback(async (msg = "") => { startRef.current = null; setStart(null); await removeItem(PENDING); if (msg) setErr(msg); }, []);

  // asks the server once whether the code has reached the shop's WhatsApp
  const check = useCallback(async () => {
    const s = startRef.current;
    if (!s || checking.current) return;
    if (Date.now() > s.expiresAt) { await stop(t("loginExpired")); return; }
    checking.current = true;
    try {
      const r = await api<{ ok: boolean; token?: string }>("login_check", { code: s.code, nonce: s.nonce });
      if (r.ok && r.token) { startRef.current = null; await signIn(r.token); }
    } catch (e) { if (e instanceof ApiError && (e.status === 410 || e.status === 400)) await stop(t("loginExpired")); }
    finally { checking.current = false; }
  }, [signIn, stop, t]);

  const follow = useCallback((s: Start) => { startRef.current = s; setStart(s); }, []);

  // a code started before WhatsApp opened (the page may have reloaded meanwhile): pick it up and check right away
  useEffect(() => {
    (async () => {
      const raw = await getItem(PENDING);
      if (!raw) return;
      try { const s = JSON.parse(raw) as Start; if (s && s.code && Date.now() < s.expiresAt) { follow(s); check(); } else await removeItem(PENDING); } catch { await removeItem(PENDING); }
    })();
  }, [follow, check]);

  // check every 2 s while waiting, and instantly when the customer comes back from WhatsApp
  useEffect(() => {
    if (!start) return;
    const timer = setInterval(check, 2000);
    const sub = AppState.addEventListener("change", (st) => { if (st === "active") check(); });
    const onVis = () => { if (typeof document !== "undefined" && document.visibilityState === "visible") check(); };
    if (Platform.OS === "web" && typeof document !== "undefined") { document.addEventListener("visibilitychange", onVis); window.addEventListener("focus", onVis); }
    return () => {
      clearInterval(timer); sub.remove();
      if (Platform.OS === "web" && typeof document !== "undefined") { document.removeEventListener("visibilitychange", onVis); window.removeEventListener("focus", onVis); }
    };
  }, [start, check]);

  const go = async () => {
    setErr(""); setBusy(true);
    try {
      const s = await api<Start>("login_start", { lang });
      await setItem(PENDING, JSON.stringify(s));
      follow(s);
      Linking.openURL(s.link).catch(() => {});
    } catch { setErr(t("loginErr")); }
    finally { setBusy(false); }
  };
  const askLink = () => { const num = (start && start.shopNumber) || "97339599902"; Linking.openURL(`https://wa.me/${num}?text=${encodeURIComponent("دخول")}`).catch(() => {}); };

  const linkMsg = linkErr === "used" ? t("loginLinkUsed") : linkErr === "expired" ? t("loginLinkExpired") : linkErr === "key" ? t("loginKeyBad") : linkErr ? t("loginErr") : "";
  return (
    <Screen>
      <Row style={{ justifyContent: "flex-end" }}>
        <Pressable onPress={() => setLang(lang === "ar" ? "en" : "ar")} accessibilityRole="button"><T w="b" color={C.blue}>{lang === "ar" ? "English" : "العربية"}</T></Pressable>
      </Row>
      <View style={{ alignItems: "center", marginTop: 18 }}>
        <Logo size={124} />
        <T w="x" size={26} center style={{ marginTop: 14 }}>{t("loginTitle")}</T>
        <T color={C.muted} center style={{ marginTop: 6, maxWidth: 360 }}>{t("loginSub")}</T>
      </View>
      {linkMsg ? <Card tone="soft" style={{ marginTop: 18 }}><T w="b" center color={C.red}>{linkMsg}</T></Card> : null}
      <Btn kind="wa" icon="💬" title={t("loginBtn")} onPress={go} loading={busy} style={{ marginTop: 24 }} />
      {start ? (
        <Card tone="soft" style={{ marginTop: 16, alignItems: "center" }}>
          <T w="b" center color={C.navy}>⏳ {t("loginWaiting")}</T>
          <T size={13} color={C.muted} center style={{ marginTop: 6 }}>{t("loginCode")}: <T w="x" size={15} color={C.navy}>{start.code}</T></T>
          <Pressable onPress={() => Linking.openURL(start.link)} style={{ marginTop: 10 }}><T w="b" color={C.blue} center>{t("loginResend")}</T></Pressable>
        </Card>
      ) : (
        <T size={13} color={C.muted} center style={{ marginTop: 10 }}>{t("loginOneTap")}</T>
      )}
      {err ? <T color={C.red} center style={{ marginTop: 14 }}>{err}</T> : null}
      <Card style={{ marginTop: 22 }}>
        <T w="b" style={{ marginBottom: 6 }}>✨ {t("loginAltTitle")}</T>
        <T size={14} color={C.muted}>{t("loginAltBody")}</T>
        <Pressable onPress={askLink} style={{ marginTop: 10 }} accessibilityRole="button"><T w="b" color={C.blue}>{t("loginAltBtn")}</T></Pressable>
      </Card>
      <T size={12} color={C.faint} center style={{ marginTop: 22 }}>🔒 {t("loginPrivacy")} {t("loginStay")}</T>
    </Screen>
  );
}
