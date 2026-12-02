-- Missing November 2026 Google Ads fee for Prof.Dr. Cenk Eray Yıldız Clinic, confirmed by the user on 2026-12-02.
-- 39.393 spend × 10% = 3.939,30, faturalı like the subscription and the customer's November SEO order.
-- Apply with: node scripts/db/migrate.mjs scripts/db/fixes/2026-12-02_kasim_cenk_eray.sql
insert into orders (entity_id, company_id, service_id, subscription_id, ad_spend_id, period,
                    order_date, due_date, completed_date, currency, fx_rate, cost, quantity,
                    unit_price, invoice_type, responsible_id, done, notes)
select s.entity_id, s.company_id, s.service_id, s.id, a.id, '2026-11-01',
       '2026-11-01', '2026-11-30', '2026-11-30', s.currency, 1, s.cost, 1,
       coalesce(a.override_fee, a.calculated_fee), s.invoice_type, s.responsible_id, true,
       'Kasım 2026 eksik borçlandırma, sonradan eklendi'
from subscriptions s
join ad_spends a on a.subscription_id = s.id and a.period = '2026-11-01'
where s.id = 229
  and not exists (select 1 from orders o where o.subscription_id = s.id and o.period = '2026-11-01');
