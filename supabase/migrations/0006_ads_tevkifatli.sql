-- Ad management is always invoiced with withholding (tevkifatlı, 14%) when it is invoiced.
-- Cash (faturasız) stays as it is. A "faturalı" ad subscription or order becomes tevkifatlı.
-- Applies to new and edited records; untouched history keeps what it had.

create or replace function ads_invoice_tevkifatli() returns trigger
language plpgsql as $$
begin
  if new.invoice_type = 'faturali'
     and exists (select 1 from services where id = new.service_id and kind = 'ads') then
    new.invoice_type := 'tevkifatli';
  end if;
  return new;
end $$;

-- Named so it fires before orders_tax_rate, which then sets the 14% rate.
create trigger orders_ads_invoice before insert or update of invoice_type, service_id on orders
  for each row execute function ads_invoice_tevkifatli();

create trigger subscriptions_ads_invoice before insert or update of invoice_type, service_id on subscriptions
  for each row execute function ads_invoice_tevkifatli();

-- Current ad subscriptions that were still "faturalı".
update subscriptions s set invoice_type = 'tevkifatli'
from services v
where v.id = s.service_id and v.kind = 'ads' and s.invoice_type = 'faturali';

-- Cenk Eray's November 2026 ad fee was added on 2026-12-02 as faturalı.
update orders set invoice_type = 'tevkifatli', tax_rate = 14
where subscription_id = 229 and period = '2026-11-01';
