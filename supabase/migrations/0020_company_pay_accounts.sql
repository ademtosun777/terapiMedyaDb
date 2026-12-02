-- The accounts a customer pays into, with the bank details shown on the borç kartı.
-- currency null = the default account (for any currency without its own row).
create or replace function company_pay_accounts(p_company int)
returns table (
  account_id int, name text, kind account_kind, currency char(3), main_currency char(3),
  holder text, bank_name text, iban text, swift text, entity text
)
language sql stable security invoker as $$
  select a.id, a.name, a.kind, ca.currency, a.currency, a.holder, a.bank_name, a.iban, a.swift, e.name
  from company_accounts ca
  join accounts a on a.id = ca.account_id
  join entities e on e.id = a.entity_id
  where ca.company_id = p_company
  order by ca.currency is null, ca.currency, a.sort_order
$$;
