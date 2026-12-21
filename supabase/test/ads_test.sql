-- Local test for supabase/ads_attribution.sql (run after auth_stub.sql + setup.sql + ads_attribution.sql on an empty database).
-- Prints PASS/FAIL lines. Fixture: one shop, Bahrain time zone, period 2026-11-21 … 2026-12-20.
\set QUIET on
\set VERBOSITY terse
set client_min_messages = notice;
create schema if not exists t;
create or replace function t.ok(p_name text, p_cond boolean) returns void language plpgsql as $$
begin raise notice '% %', case when coalesce(p_cond, false) then 'PASS' else 'FAIL' end, p_name; end $$;

alter table public.records disable trigger user; -- fixtures only (the guard needs a signed-in member)
insert into public.shops (id, name) values ('00000000-0000-0000-0000-0000000000a1', 'test') on conflict do nothing;
insert into public.records (shop_id, collection, record_id, data) select '00000000-0000-0000-0000-0000000000a1', c, id, d::jsonb from (values
  ('customers', 'cA', '{"id":"cA","phone":"+973 3300 0001","balance":0}'),
  ('customers', 'cB', '{"id":"cB","phone":"97333000002","balance":-3}'),
  ('customers', 'cC', '{"id":"cC","phone":"97333000003","balance":0}'),
  ('customers', 'cD', '{"id":"cD","phone":"97333000004","balance":0}'),
  ('customers', 'cE', '{"id":"cE","phone":"","balance":0}'),
  -- A: came from Ad 111 on Dec 1, order paid at the counter, 10.000
  ('orders', 'o1', '{"id":"o1","customerId":"cA","status":"delivered","createdAt":"2026-12-01T09:00:00Z","paymentConfirmed":true,"payment":{"total":10,"method":"cash"},"paidAt":"2026-12-01T09:00:00Z"}'),
  -- A: second order 20 days later: outside the 7-day window → unknown
  ('orders', 'o2', '{"id":"o2","customerId":"cA","status":"delivered","createdAt":"2026-12-19T09:00:00Z","paymentConfirmed":true,"payment":{"total":4,"method":"benefitpay"}}'),
  -- B: Ad 111, pay-later, still owes → pending
  ('orders', 'o3', '{"id":"o3","customerId":"cB","status":"ready","createdAt":"2026-12-05T20:30:00Z","paymentConfirmed":true,"payLater":true,"payment":{"total":3,"method":"unpaid"}}'),
  -- C: code NAT16 then order; cancelled after paying 5 with refund → not paid, refund shown
  ('orders', 'o4', '{"id":"o4","customerId":"cC","status":"cancelled","createdAt":"2026-12-15T10:00:00Z","paymentConfirmed":true,"payment":{"total":5,"method":"cash"},"refund":{"amount":5}}'),
  ('orders', 'o5', '{"id":"o5","customerId":"cC","status":"delivered","createdAt":"2026-12-16T10:00:00Z","paymentConfirmed":true,"payment":{"total":7.5,"method":"cash"},"paidAt":"2026-12-21T10:00:00Z"}'),
  -- D: default click-to-WhatsApp greeting, no referral stored → channel known, ad unknown
  ('orders', 'o6', '{"id":"o6","customerId":"cD","status":"delivered","createdAt":"2026-11-25T10:00:00Z","paymentConfirmed":true,"payment":{"total":6,"method":"cash"}}'),
  -- E: walk-in, no chat → unknown; and an order outside the period
  ('orders', 'o7', '{"id":"o7","customerId":"cE","status":"delivered","createdAt":"2026-12-10T10:00:00Z","paymentConfirmed":true,"payment":{"total":2,"method":"cash"}}'),
  ('orders', 'o8', '{"id":"o8","customerId":"cA","status":"delivered","createdAt":"2026-11-20T20:59:00Z","paymentConfirmed":true,"payment":{"total":99,"method":"cash"}}'),
  -- Bahrain midnight edge: 2026-12-20T21:30Z is Dec 21 in Bahrain → outside the period
  ('orders', 'o9', '{"id":"o9","customerId":"cD","status":"delivered","createdAt":"2026-12-20T21:30:00Z","paymentConfirmed":true,"payment":{"total":50,"method":"cash"}}')
) v(c, id, d);
alter table public.records enable trigger user;

insert into public.wa_referrals (shop_id, phone, wa_id, source_type, source_id, ctwa_clid, ad_code, at) values
  ('00000000-0000-0000-0000-0000000000a1', '97333000001', 'w1', 'ad', '111', 'clid1', null, '2026-11-30T10:00:00Z'),
  ('00000000-0000-0000-0000-0000000000a1', '97333000002', 'w2', 'ad', '111', 'clid2', null, '2026-12-05T20:00:00Z'),
  ('00000000-0000-0000-0000-0000000000a1', '97333000003', 'w3', null, null, null, 'NAT16', '2026-12-14T10:00:00Z');
insert into public.wa_messages (shop_id, phone, dir, who, body, at) values
  ('00000000-0000-0000-0000-0000000000a1', '97333000004', 'in', 'customer', 'Hello! Can I get more info on this?', '2026-11-24T10:00:00Z'),
  ('00000000-0000-0000-0000-0000000000a1', '97333000003', 'in', 'customer', 'مرحبا #AD-NAT16', '2026-12-14T10:00:00Z');

create temp table r as select * from reporting.ads_sales('2026-11-21', '2026-12-20', p_shop => '00000000-0000-0000-0000-0000000000a1');
select t.ok('Ad 111: 2 orders, 1 paid 10.000, 1 pending 3.000',
  (select orders_started = 2 and orders_paid = 1 and net_collected_bhd = 10 and orders_pending = 1 and pending_bhd = 3 and customers = 2 from r where attribution = 'ad' and ad_id = '111'));
select t.ok('code NAT16: cancelled+refunded not paid; 7.500 paid after the period',
  (select orders_started = 1 and orders_cancelled = 1 and orders_paid = 1 and orders_paid_after_period = 1 and net_collected_bhd = 7.5 and refunds_bhd = 5 from r where attribution = 'code' and ad_id = 'NAT16'));
select t.ok('default ad greeting without referral → channel known, ad unknown',
  (select orders_paid = 1 and net_collected_bhd = 6 and ad_id is null from r where attribution = 'ctwa_channel'));
select t.ok('outside the 7-day window and walk-ins → unknown',
  (select orders_paid = 2 and net_collected_bhd = 6 from r where attribution = 'unknown'));
select t.ok('each order counted once; out-of-period orders excluded (Bahrain time)',
  (select sum(orders_started + orders_cancelled) = 7 from r));
select t.ok('report has no personal data columns',
  not exists (select 1 from information_schema.routines r2 join information_schema.parameters p on p.specific_name = r2.specific_name
              where r2.routine_schema = 'reporting' and p.parameter_mode = 'OUT' and p.parameter_name ~ '(phone|name|body|customer_id)'));
do $$ begin
  set local role authenticated;
  perform * from reporting.ads_sales('2026-11-21', '2026-12-20');
  raise notice 'FAIL signed-in app users cannot call the report';
exception when others then raise notice 'PASS signed-in app users cannot call the report (refused: %)', sqlerrm;
end $$;
do $$ begin
  set local role anon;
  perform * from public.wa_referrals;
  raise notice 'FAIL the public cannot read ad referrals';
exception when others then raise notice 'PASS the public cannot read ad referrals (refused: %)', sqlerrm;
end $$;
do $$ begin
  set local role ads_reader;
  perform * from reporting.ads_sales_last_30d;
  raise notice 'PASS report reader can read the last-30-days view';
exception when others then raise notice 'FAIL report reader can read the last-30-days view (%)', sqlerrm;
end $$;
do $$ begin
  set local role ads_reader;
  perform * from public.records limit 1;
  raise notice 'FAIL report reader cannot read business records';
exception when others then raise notice 'PASS report reader cannot read business records (refused: %)', sqlerrm;
end $$;
do $$ begin
  set local role authenticated;
  perform * from reporting.ads_sales_last_30d;
  raise notice 'FAIL signed-in app users cannot read the 30-day view';
exception when others then raise notice 'PASS signed-in app users cannot read the 30-day view (refused: %)', sqlerrm;
end $$;
