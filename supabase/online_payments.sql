-- 💳 in-app BenefitPay payments (customer-api → Tap Payments). The function ADDS a row when a charge is created
-- (kind "intent") and one more, once, when the gateway confirms it was paid (kind "paid"); the system records the
-- paid ones in the customer's account automatically. Staff devices read them (they apply them), like the ledger.
-- Safe to run more than once.
insert into public.collection_rules (collection, read_roles, write_roles) values
  ('online_payments', '{owner,manager,accountant,worker}', '{owner,manager,accountant,worker}')
on conflict (collection) do nothing;
