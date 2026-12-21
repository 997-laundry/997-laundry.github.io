// App-wide state: the customer's session token, language, the public price list and the home data.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { I18nManager, Linking, Platform } from "react-native";
import { api, ApiError } from "./api";
import { getItem, removeItem, setItem } from "./storage";
import { DICT, TKey } from "./i18n";
import type { Catalog, Home, Lang } from "./types";

// Layout direction is handled by the app itself (Arabic ⇄ English without restarting), so the OS must not flip it.
try { I18nManager.allowRTL(false); I18nManager.forceRTL(false); } catch { /* web */ }

interface S {
  ready: boolean; token: string | null; lang: Lang; rtl: boolean; t: (k: TKey) => string;
  catalog: Catalog | null; home: Home | null; homeError: string; loadingHome: boolean;
  linkErr: string; // a one-tap link that could not sign in: "used" | "expired" | "key" | "error" | ""
  setLang: (l: Lang) => void; signIn: (token: string) => Promise<void>; signOut: () => Promise<void>;
  refreshHome: () => Promise<void>; refreshCatalog: () => Promise<void>;
}
const Ctx = createContext<S | null>(null);

// one-tap links: ?t=… (signed, sent by the WhatsApp assistant) and ?k=… (the customer's own link, at the bottom of the
// shop's WhatsApp messages and in the shop's QR code) — https://997-laundry.github.io/app/?k=… or laundry997://?k=…
type Link = { kind: "t" | "k"; v: string } | null;
const linkOf = (url: string | null): Link => {
  const s = String(url || ""), t = /[?&]t=([\w-]+\.[\w-]+)/.exec(s), k = /[?&]k=([A-Za-z0-9_-]{16,64})(?:[&#]|$)/.exec(s);
  return t ? { kind: "t", v: t[1] } : k ? { kind: "k", v: k[1] } : null;
};
function dropLinkFromAddressBar() {
  if (Platform.OS !== "web") return;
  try { const u = new URL(window.location.href); u.searchParams.delete("t"); u.searchParams.delete("k"); window.history.replaceState(null, "", u.pathname + u.search + u.hash); } catch { /* ignore */ }
}

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [lang, setLangState] = useState<Lang>("ar");
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [home, setHome] = useState<Home | null>(null);
  const [homeError, setHomeError] = useState("");
  const [loadingHome, setLoadingHome] = useState(false);
  const [linkErr, setLinkErr] = useState("");

  // opens a one-tap link: signs in with it (replacing any older session on this device)
  const openLink = useCallback(async (l: NonNullable<Link>) => {
    dropLinkFromAddressBar();
    try {
      const r = await api<{ ok: boolean; token?: string }>(l.kind === "k" ? "key_login" : "link_login", l.kind === "k" ? { k: l.v } : { t: l.v });
      if (r.ok && r.token) { await setItem("l997c_token", r.token); await removeItem("l997c_pending"); setLinkErr(""); setToken(r.token); return true; }
    } catch (e) {
      const gone = e instanceof ApiError && (e.status === 410 || e.status === 400);
      setLinkErr(!gone ? "error" : l.kind === "k" ? "key" : (e as ApiError).message === "used" ? "used" : "expired");
    }
    return false;
  }, []);

  useEffect(() => {
    (async () => {
      const [t, l, cached, url] = await Promise.all([getItem("l997c_token"), getItem("l997c_lang"), getItem("l997c_catalog"), Linking.getInitialURL().catch(() => null)]);
      if (l === "en" || l === "ar") setLangState(l);
      if (cached) { try { setCatalog(JSON.parse(cached)); } catch { /* ignore */ } }
      const lt = linkOf(url ?? null);
      if (!(lt && (await openLink(lt)))) setToken(t ?? null); // a stale link never signs out a working session
      setReady(true);
    })();
    const sub = Linking.addEventListener("url", ({ url }) => { const lt = linkOf(url); if (lt) openLink(lt); });
    return () => sub.remove();
  }, [openLink]);

  const refreshCatalog = useCallback(async () => {
    try { const c = await api<Catalog>("catalog", { lang }); setCatalog(c); setItem("l997c_catalog", JSON.stringify(c)); } catch { /* keep the cached copy */ }
  }, [lang]);
  useEffect(() => { refreshCatalog(); }, [refreshCatalog]);

  const signOut = useCallback(async () => { await removeItem("l997c_token"); setToken(null); setHome(null); }, []);
  const refreshHome = useCallback(async () => {
    if (!token) return;
    setLoadingHome(true);
    try {
      const h = await api<Home>("home", {}, token); setHome(h); setHomeError("");
      if (h.renew) { await setItem("l997c_token", h.renew); setToken(h.renew); } // the session keeps renewing while the app is used
    }
    catch (e) { if (e instanceof ApiError && e.status === 401) await signOut(); else setHomeError(e instanceof ApiError && e.message === "offline" ? "offline" : "error"); }
    finally { setLoadingHome(false); }
  }, [token, signOut]);
  useEffect(() => { if (token) refreshHome(); }, [token, refreshHome]);

  const value = useMemo<S>(() => ({
    ready, token, lang, rtl: lang === "ar", t: (k: TKey) => DICT[lang][k] ?? String(k),
    catalog, home, homeError, loadingHome, linkErr,
    setLang: (l: Lang) => { setLangState(l); setItem("l997c_lang", l); },
    signIn: async (tk: string) => { await setItem("l997c_token", tk); await removeItem("l997c_pending"); setToken(tk); },
    signOut, refreshHome, refreshCatalog,
  }), [ready, token, lang, catalog, home, homeError, loadingHome, linkErr, signOut, refreshHome, refreshCatalog]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export function useSession() { const c = useContext(Ctx); if (!c) throw new Error("SessionProvider missing"); return c; }
