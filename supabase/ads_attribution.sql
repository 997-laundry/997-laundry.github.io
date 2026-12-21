-- 997 Laundry — Meta ads → WhatsApp → paid orders (attribution). Safe to run again.
-- 1) public.wa_referrals: one row per inbound WhatsApp message that carried ad evidence:
--    Meta's "referral" object (click-to-WhatsApp ad or post) and/or an ad code typed in the first message (#AD-XXXX).
--    Written only by the whatsapp-bot Edge Function (service role). Owner/manager can read it in the system.
-- 2) reporting.ads_sales(since, until): AGGREGATES ONLY (no phone numbers, names or message text) for the
--    Meta Ads project: paid orders and net collected per Ad ID / ad code, plus channel-only and unknown sources.

create table if not exists public.wa_referrals (
  id bigint generated always as identity primary key,
  shop_id uuid not null references public.shops(id) on delete cascade,
  phone text not null check (phone ~ '^[0-9]{8,15}$'),
  wa_id text unique,                 -- the WhatsApp message that carried it (Meta may resend: stored once)
  source_type text,                  -- Meta referral.source_type: 'ad' | 'post' (null when only a code was found)
  source_id text,                    -- Meta referral.source_id: the Ad ID when source_type = 'ad', a post ID when 'post'
  source_url text,
  ctwa_clid text,                    -- click id from a click-to-WhatsApp ad
  headline text,
  ad_code text,                      -- fallback code from the prefilled first message, e.g. NAT16 from "#AD-NAT16"
  at timestamptz not null default now()
);
create index if not exists wa_referrals_phone on public.wa_referrals (shop_id, phone, at desc);

alter table public.wa_referrals enable row level security;
drop policy if exists wa_referrals_read on public.wa_referrals;
create policy wa_referrals_read on public.wa_referrals for select to authenticated
  using (public.member_role(shop_id) in ('owner', 'manager'));
revoke all on public.wa_referrals from anon, authenticated;
grant select on public.wa_referrals to authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert on public.wa_referrals to service_role;
    grant usage, select on all sequences in schema public to service_role;
  end if;
end $$;

-- ---------- the report ----------
-- Rules (documented in docs/ads-attribution.md):
--  • period = order creation date in the shop's time zone (Asia/Bahrain, same as the Meta ad account), both days included;
--  • an order is credited to the LATEST ad evidence of the same customer (customer file ↔ WhatsApp number / chat)
--    received up to 7 days BEFORE the order was created — each order is counted once;
--  • evidence order: Meta referral with source_type 'ad' (Ad ID) › ad code › referral from a post › the default
--    click-to-WhatsApp greeting with no referral stored (channel known, ad unknown) › unknown;
--  • "paid" = payment confirmed at the counter, or a pay-later order of a customer who has no debt left now;
--    net collected = order total − amount refunded on cancellation; cancelled orders are not paid.
create schema if not exists reporting;
revoke all on schema reporting from public, anon, authenticated;

drop function if exists reporting.ads_sales(date, date, text, int);
create or replace function reporting.ads_sales(p_since date, p_until date, p_tz text default 'Asia/Bahrain', p_window_days int default 7, p_shop uuid default null)
returns table (
  attribution text,           -- 'ad' | 'code' | 'post' | 'ctwa_channel' | 'unknown'
  ad_id text,                 -- Meta Ad ID (attribution = 'ad'), post ID ('post'), code ('code'), else null
  orders_started bigint,      -- orders created in the period (not cancelled)
  orders_paid bigint,         -- of those, paid (now)
  orders_paid_after_period bigint,
  orders_pending bigint,      -- still unpaid
  orders_cancelled bigint,
  customers bigint,
  gross_bhd numeric,          -- total of paid orders
  refunds_bhd numeric,
  net_collected_bhd numeric,
  pending_bhd numeric,
  home_delivery_orders bigint -- delivery cost per order is not recorded in the system yet
)
language sql stable security definer set search_path = public as $$
  with shop as (select id from public.shops where id = coalesce(p_shop, (select s.id from public.shops s order by s.created_at limit 1))),
  cust as (
    select r.data->>'id' id, regexp_replace(coalesce(r.data->>'phone', ''), '\D', '', 'g') ph,
           coalesce((r.data->>'balance')::numeric, 0) bal
    from public.records r join shop on r.shop_id = shop.id
    where r.collection = 'customers' and not r.deleted
  ),
  -- a chat linked to a customer file in the system counts as that customer's number too
  phones as (
    select id cid, ph from cust where ph <> ''
    union
    select t.customer_id, t.phone from public.wa_threads t join shop on t.shop_id = shop.id where t.customer_id is not null
  ),
  ord as (
    select r.data->>'id' id, r.data->>'customerId' cid, r.data->>'status' st,
           (r.data->>'createdAt')::timestamptz created,
           ((nullif(r.data->>'paidAt', '')::timestamptz) at time zone p_tz)::date paid_day,
           coalesce((r.data->'payment'->>'total')::numeric, 0) total,
           coalesce((r.data->'refund'->>'amount')::numeric, 0) refund,
           coalesce((r.data->>'paymentConfirmed')::boolean, false) conf,
           coalesce(r.data->'payment'->>'method', '') method,
           coalesce((r.data->>'payLater')::boolean, false) pay_later,
           coalesce((r.data->'delivery'->>'drop')::boolean, false) drop_home
    from public.records r join shop on r.shop_id = shop.id
    where r.collection = 'orders' and not r.deleted
      and ((r.data->>'createdAt')::timestamptz at time zone p_tz)::date between p_since and p_until
  ),
  -- the default greeting Meta pre-fills for click-to-WhatsApp ads (used before referrals were stored)
  greet as (
    select distinct on (m.phone) m.phone, m.at, m.body
    from public.wa_messages m join shop on m.shop_id = shop.id
    where m.dir = 'in' order by m.phone, m.at
  ),
  greet_ad as (
    select phone, at from greet
    where body ~* '^\s*(hello! can i get more info on this\?|مرحب[اًً]*! هل يمكنني الحصول على مزيد من المعلومات حول هذا؟)'
  ),
  credited as (
    select o.*, c.bal,
      ev.kind, ev.key
    from ord o
    left join cust c on c.id = o.cid
    left join lateral (
      select * from (
        select case when w.source_type = 'ad' and w.source_id is not null then 1 when w.ad_code is not null then 2 else 3 end prio,
               case when w.source_type = 'ad' and w.source_id is not null then 'ad' when w.ad_code is not null then 'code' else 'post' end kind,
               case when w.source_type = 'ad' and w.source_id is not null then w.source_id when w.ad_code is not null then w.ad_code else w.source_id end key,
               w.at
        from public.wa_referrals w join shop on w.shop_id = shop.id
        join phones p on p.ph = w.phone and p.cid = o.cid
        where w.at <= o.created and w.at > o.created - make_interval(days => p_window_days)
        union all
        select 4, 'ctwa_channel', null, g.at
        from greet_ad g join phones p on p.ph = g.phone and p.cid = o.cid
        where g.at <= o.created and g.at > o.created - make_interval(days => p_window_days)
      ) e order by e.at desc, e.prio limit 1
    ) ev on true
  ),
  st as (
    select coalesce(kind, 'unknown') kind, key, cid, total, refund, paid_day, drop_home,
      case when st = 'cancelled' then 'cancelled'
           when conf and method <> 'unpaid' and not pay_later then 'paid'
           when conf and coalesce(bal, 0) >= 0 then 'paid'
           else 'pending' end pay
    from credited
  )
  select kind, key,
    count(*) filter (where pay <> 'cancelled'),
    count(*) filter (where pay = 'paid'),
    count(*) filter (where pay = 'paid' and paid_day > p_until),
    count(*) filter (where pay = 'pending'),
    count(*) filter (where pay = 'cancelled'),
    count(distinct cid),
    round(coalesce(sum(total) filter (where pay = 'paid'), 0), 3),
    round(coalesce(sum(refund), 0), 3),
    round(coalesce(sum(total) filter (where pay = 'paid'), 0) - coalesce(sum(refund) filter (where pay = 'paid'), 0), 3),
    round(coalesce(sum(total) filter (where pay = 'pending'), 0), 3),
    count(*) filter (where drop_home and pay <> 'cancelled')
  from st group by kind, key
  order by case kind when 'ad' then 1 when 'code' then 2 when 'post' then 3 when 'ctwa_channel' then 4 else 5 end, key
$$;

-- who may run it: not the app's users or the public. A separate read-only role for a reporting connector
-- (create its login/password in Supabase only if you connect one; it can run this report and nothing else).
revoke all on function reporting.ads_sales(date, date, text, int, uuid) from public, anon, authenticated;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'ads_reader') then create role ads_reader nologin; end if;
end $$;
grant usage on schema reporting to ads_reader;
grant execute on function reporting.ads_sales(date, date, text, int, uuid) to ads_reader;

-- ready-made view for connectors that read a table, not a function (e.g. Windsor.ai PostgreSQL):
-- the last 30 full days in Bahrain time, ending yesterday — the same window as Meta's "last 30 days".
create or replace view reporting.ads_sales_last_30d as
  select ((now() at time zone 'Asia/Bahrain')::date - 30) as period_from,
         ((now() at time zone 'Asia/Bahrain')::date - 1) as period_to, s.*
  from reporting.ads_sales(((now() at time zone 'Asia/Bahrain')::date - 30), ((now() at time zone 'Asia/Bahrain')::date - 1)) s;
revoke all on reporting.ads_sales_last_30d from public, anon, authenticated;
grant select on reporting.ads_sales_last_30d to ads_reader;
-- if a login is ever given to ads_reader: few connections, short queries, read-only
alter role ads_reader connection limit 3;
alter role ads_reader set statement_timeout = '30s';
alter role ads_reader set default_transaction_read_only = on;
