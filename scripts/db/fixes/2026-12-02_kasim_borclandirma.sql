-- November 2026 billing corrections confirmed by the user on 2026-12-02.
-- Apply with: node scripts/db/migrate.mjs scripts/db/fixes/2026-12-02_kasim_borclandirma.sql

-- 1. Bora Yücel: the 7.500 order (sheet ID 10911) was entered as SEO but is the Google Ads fee.
update orders o
set service_id      = s.service_id,
    subscription_id = s.id,
    ad_spend_id     = a.id,
    period          = '2026-11-01',
    notes           = concat_ws(' · ', o.notes, 'Hizmet SEO TR yerine Reklam Ynt - Google olarak düzeltildi')
from subscriptions s
join ad_spends a on a.subscription_id = s.id and a.period = '2026-11-01'
where o.legacy_id = 10911 and s.id = 11;

-- 2. Missing ad fees for November, both tevkifatlı (14%).
--    Magic Wall Panel, Reklam Ynt - SM, 12.500, Batuhan Tosun (subscription 226)
--    İsa Dağlı KBB Klinik, Reklam Ynt - Google, 5.000, İsmail Joyful (subscription 230)
insert into orders (entity_id, company_id, service_id, subscription_id, ad_spend_id, period,
                    order_date, due_date, completed_date, currency, fx_rate, cost, quantity,
                    unit_price, invoice_type, responsible_id, done, notes)
select s.entity_id, s.company_id, s.service_id, s.id, a.id, '2026-11-01',
       '2026-11-01', '2026-11-30', '2026-11-30', s.currency, 1, s.cost, 1,
       v.amount, 'tevkifatli', s.responsible_id, true, 'Kasım 2026 eksik borçlandırma, sonradan eklendi'
from (values (226, 12500.00), (230, 5000.00)) as v(sub_id, amount)
join subscriptions s on s.id = v.sub_id
left join ad_spends a on a.subscription_id = s.id and a.period = '2026-11-01'
where not exists (select 1 from orders o where o.subscription_id = s.id and o.period = '2026-11-01');

-- Both customers are billed tevkifatlı, so their ad subscriptions are too from now on.
update subscriptions set invoice_type = 'tevkifatli' where id in (226, 230);

-- 3. Op.Dr. Zuhal Gül Özpınar: SEO EN and TR start in December, not November.
update subscriptions set start_date = '2026-12-01' where id in (232, 233);
