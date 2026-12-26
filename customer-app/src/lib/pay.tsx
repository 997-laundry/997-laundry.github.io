// 💳 Paying in the app with BenefitPay (through the shop's licensed payment gateway, Tap Payments).
// The app never decides the amount: the server works it out from the customer's own file (what they owe now) or the
// published package price, creates the charge and returns the gateway's page. Nothing about cards or bank details
// ever passes through the app. After paying, the server reads the charge back from the gateway before recording it.
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { AppState, Linking, Platform } from "react-native";
import * as WebBrowser from "expo-web-browser";
import { router } from "expo-router";
import { api, ApiError } from "./api";
import { getItem, removeItem, setItem } from "./storage";
import { useSession } from "./session";

export type PayKind = "owed" | "package" | "order";
export type PayResult = { status: "paid" | "pending" | "failed"; amount?: number; target?: string; packageName?: string; orderNumber?: string } | null;
interface P { on: boolean; busy: boolean; result: PayResult; error: string; start: (kind: PayKind, id?: string) => Promise<void>; dismiss: () => void }
const Ctx = createContext<P | null>(null);
const PENDING = "l997_pay_pending";
const GATEWAY = /^https:\/\/[a-z0-9.-]*tap\.company\//i;

function payIdFromUrl(): string {
  if (Platform.OS !== "web") return "";
  try { const v = new URL(window.location.href).searchParams.get("pay") || ""; return /^pay_[A-Za-z0-9]{16,40}$/.test(v) ? v : ""; } catch { return ""; }
}
function orderFromUrl(): string {
  if (Platform.OS !== "web") return "";
  try { const v = new URL(window.location.href).searchParams.get("order") || ""; return /^[A-Za-z0-9_-]{4,64}$/.test(v) ? v : ""; } catch { return ""; }
}
// a package booked on WhatsApp: the assistant's link (…/app/?k=…&buy=<package>) opens BenefitPay for it with one tap
function buyFromUrl(): string {
  if (Platform.OS !== "web") return "";
  try { const v = new URL(window.location.href).searchParams.get("buy") || ""; return /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : ""; } catch { return ""; }
}
function dropBuyFromUrl() {
  try { const u = new URL(window.location.href); if (!u.searchParams.has("buy")) return; u.searchParams.delete("buy"); window.history.replaceState(null, "", u.pathname + u.search + u.hash); } catch { /* ignore */ }
}
function dropOrderFromUrl() {
  try { const u = new URL(window.location.href); if (!u.searchParams.has("order")) return; u.searchParams.delete("order"); window.history.replaceState(null, "", u.pathname + u.search + u.hash); } catch { /* ignore */ }
}
function dropPayFromUrl() {
  if (Platform.OS !== "web") return;
  try { const u = new URL(window.location.href); u.searchParams.delete("pay"); u.searchParams.delete("tap_id"); window.history.replaceState(null, "", u.pathname + u.search + u.hash); } catch { /* ignore */ }
}

export function PayProvider({ children }: { children: React.ReactNode }) {
  const { token, refreshHome } = useSession();
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<PayResult>(null);
  const [error, setError] = useState("");
  const checking = useRef(false);

  useEffect(() => {
    (async () => {
      // the owner's trial link (…/app/?paytest=1) turns on test payments on this device only
      let test = (await getItem("l997c_paytest")) === "1";
      if (Platform.OS === "web") { try { const u = new URL(window.location.href); if (u.searchParams.get("paytest") === "1") { test = true; await setItem("l997c_paytest", "1"); } if (u.searchParams.get("paytest") === "0") { test = false; await removeItem("l997c_paytest"); } } catch { /* ignore */ } }
      const r = await api<{ on: boolean }>("pay_info", test ? { test: true } : {}).catch(() => ({ on: false }));
      setOn(!!r.on);
    })();
  }, []);

  // asks the server (which asks the gateway) a few times: BenefitPay confirms within seconds
  const check = useCallback(async (id: string) => {
    if (!token || checking.current) return;
    checking.current = true;
    try {
      let r: PayResult = null;
      for (let i = 0; i < 6; i++) {
        r = await api<NonNullable<PayResult>>("pay_check", { id }, token).catch((e) => (e instanceof ApiError && e.status === 404 ? { status: "failed" as const } : null));
        if (r && r.status !== "pending") break;
        await new Promise((res) => setTimeout(res, 2500));
      }
      setResult(r || { status: "pending" });
      if (Platform.OS === "web") [0, 400, 1500].forEach((ms) => setTimeout(dropPayFromUrl, ms)); // after the router has re-rendered with the old address
      if (r && r.status !== "pending") await removeItem(PENDING);
      if (r && r.status === "paid") refreshHome();
    } finally { checking.current = false; }
  }, [token, refreshHome]);

  // back from the gateway: the web return link carries ?pay=…; on a phone the pending id is kept on the device
  useEffect(() => {
    if (!token) return;
    const id = payIdFromUrl();
    if (id) { dropPayFromUrl(); check(id); return; }
    // a payment link from WhatsApp (…/app/?k=…&order=…): open that order, where the pay button is
    const ord = orderFromUrl();
    if (ord) setTimeout(() => { try { router.push(`/order/${ord}`); } catch { /* ignore */ } [0, 600].forEach((ms) => setTimeout(dropOrderFromUrl, ms)); }, 300);
    getItem(PENDING).then((v) => { if (v) check(v); });
    const sub = AppState.addEventListener("change", (s) => { if (s === "active") getItem(PENDING).then((v) => { if (v) check(v); }); });
    return () => sub.remove();
  }, [token, check]);

  const start = useCallback(async (kind: PayKind, id?: string) => {
    if (!token || busy) return;
    setBusy(true); setError("");
    try {
      const r = await api<{ id: string; url: string }>("pay_start", kind === "order" ? { kind, orderId: id } : kind === "package" ? { kind, packageId: id } : { kind }, token);
      if (!r.url || !GATEWAY.test(r.url)) throw new ApiError(502, "gateway");
      await setItem(PENDING, r.id);
      if (Platform.OS === "web") { window.location.href = r.url; return; }
      await WebBrowser.openBrowserAsync(r.url).catch(() => Linking.openURL(r.url));
      await check(r.id);
    } catch (e: any) {
      setError(e?.message === "nothing to pay" ? "nothing" : e?.status === 503 ? "off" : e?.message === "offline" ? "offline" : "error");
    } finally { setBusy(false); }
  }, [token, busy, check]);

  // the WhatsApp booking link: once signed in and payments are on, go straight to the BenefitPay page (amount set by the server)
  const bought = useRef(false);
  useEffect(() => {
    if (!token || !on || bought.current) return;
    const id = buyFromUrl();
    if (!id) return;
    bought.current = true;
    dropBuyFromUrl();
    start("package", id);
  }, [token, on, start]);

  return <Ctx.Provider value={{ on, busy, result, error, start, dismiss: () => { setResult(null); setError(""); } }}>{children}</Ctx.Provider>;
}
export function usePay() { const c = useContext(Ctx); if (!c) throw new Error("PayProvider missing"); return c; }
