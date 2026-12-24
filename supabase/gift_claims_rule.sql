-- 🎁 gift codes activated on WhatsApp (whatsapp-bot writes them into records/gift_claims): the collection must be registered,
-- otherwise every claim is refused by the records → collection_rules foreign key. Safe to run more than once.
insert into public.collection_rules (collection, read_roles, write_roles) values
  ('gift_claims', '{owner,manager,accountant,worker}', '{owner,manager,accountant,worker}')
on conflict (collection) do nothing;
