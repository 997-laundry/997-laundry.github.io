export type Lang = "ar" | "en";
export type Slot = "morning" | "noon" | "evening" | "night";
export interface Customer { id: string; name: string; phone: string; area?: string; address?: string; since?: string }
export interface OrderItem { ar: string; en: string; serviceAr: string; serviceEn: string; qty: number; total: number; fromPackage: boolean; value: number; urgent: boolean }
export interface Order {
  id: string; number: string; status: "received" | "ready" | "delivered" | "cancelled"; createdAt: string; readyAt: string; deliveredAt: string;
  urgent: boolean; pieces: number; total: number; discount?: number; owed: number; paid: boolean; payLater: boolean; fromPackage: boolean;
  before?: number; paidSoFar?: number;
  // the system's own state for this order (customer file): paid · due_now (ready, to pay) · in_progress (pay on pickup) · debt / partial (on account)
  payState?: "paid" | "due_now" | "in_progress" | "debt" | "partial" | "cancelled";
  delivery: { pickup: boolean; drop: boolean; address: string; date: string; slot: string; status: string } | null; receipt: string;
  items?: OrderItem[]; extras?: { label: string; total: number; free: boolean }[]; subtotal?: number; urgentFee?: number;
  history?: { status: string; at: string }[]; packageValue?: number;
}
export interface Pkg { id: string; name: string; service: string; total: number; left: number; expiresAt: string; expired: boolean; trips: number; tripsPeriod: "total" | "month"; purchasedAt: string; used?: number; uses?: { number: string; at: string; qty: number }[] }
export interface Req { id: string; kind: "pickup" | "dropreq"; date: string; slot: string; address: string; status: string; confirmed: boolean; orderNumber: string; urgent?: boolean }
export interface Loyalty { cardNo: string; points: number; value: number; tier: "bronze" | "silver" | "gold" | "platinum" | string; tierAr: string; tierEn: string; commitment: number; spent90: number; next: { ar: string; en: string; need: number } | null; redeemPoints: number; redeemValue: number; perBD: number;
  earned?: number; redeemed?: number; toNextReward?: number; tierDiscount?: number; tierMin?: number; tiers?: { id: string; ar: string; en: string; min: number; discount: number }[] }
export interface Home { customer: Customer; balance: number; debt: number; credit: number; active: Order[]; recent: Order[]; packages: Pkg[]; requests: Req[]; owedTotal: number; loyalty?: Loyalty | null; renew?: string;
  dueNow?: number; inProgress?: number; stats?: { orders: number; spent: number; paid: number; open: number; ready: number; delivered: number; pieces: number } }
export interface CatalogItem { id: string; ar: string; en: string; cat: string; prices: Record<string, number> }
export interface CatalogPkg { id: string; name: string; service: string; pieces: number; price: number; perPiece: number; validDays: number; trips: number; tripsPeriod: string; bonus: string; itemsLimited: boolean; offer?: { title: string; titleEn: string; to: string; bonusPieces: number; price: number } | null }
export interface Offer { id: string; title: string; titleEn: string; kind: "bonus" | "discount" | "info"; value: number; scope: "all" | "washiron" | "iron"; from: string; to: string; details: string; live: boolean }
export interface Catalog {
  shop: { nameAr: string; nameEn: string; area: string; address: string; phone: string; hours: string };
  services: { id: string; ar: string; en: string }[]; items: CatalogItem[]; packages: CatalogPkg[]; offers?: Offer[];
  delivery: { on: boolean; fee: number; pkgFree: number; pkgFee: number; freeOver: number; slots: Slot[] };
  urgent: { hours: number; normalHours: number; percent?: number; on?: boolean };
}
