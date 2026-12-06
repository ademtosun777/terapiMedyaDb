-- Turkey Smile Club was kept under Acar Dental Clinic (project "Turkey Smile Club").
-- It is a separate company of Mehmet Can Acar (health-tourism agency), so it becomes its own
-- customer with its orders, its SEO EN subscription (15.000 + KDV) and its payments.
--  * orders: project = 'Turkey Smile Club', plus the untagged SEO EN 15.000 order of
--    01.12.2025 (the only month without a Smile order; paid by an 18.000 "Elden alındı");
--  * payments: notes mention Turkey Smile Clup, plus the two 18.000 "Elden alındı" ones;
--  * subscription 263 (SEO EN 15.000; Acar's own SEO EN is 262 at 12.500).
-- Debt moves with the orders (legacy_paid is per order), so totals stay the same.
do $$
declare v_acar int := 177; v_new int;
begin
  if exists (select 1 from companies where name = 'Turkey Smile Club') then
    raise notice 'already split'; return;
  end if;

  insert into companies (name, sector_id, country_id, city_id, source_id, active, notes)
  select 'Turkey Smile Club', (select id from lookups where type = 'sector' and name = 'Sağlık Turizmi Acentası'),
         country_id, city_id, source_id, true, 'Mehmet Can Acar firması; 06.12.2026 Acar Dental Clinic kayıtlarından ayrıldı.'
  from companies where id = v_acar
  returning id into v_new;

  insert into company_contacts (company_id, contact_id, is_primary)
  select v_new, contact_id, true from company_contacts where company_id = v_acar
    and contact_id = (select id from contacts where full_name = 'Mehmet Can Acar');

  update orders set company_id = v_new, project = null
  where company_id = v_acar
    and (project = 'Turkey Smile Club'
         or (project is null and order_date = '2025-12-01' and unit_price = 15000
             and service_id = (select id from services where name = 'SEO Çalışması EN')));

  update payments set company_id = v_new
  where company_id = v_acar
    and (notes ilike '%sm_le clu%' or (notes = 'Elden alındı' and amount = 18000));

  update subscriptions set company_id = v_new where id = 263 and company_id = v_acar;
end $$;

-- Follow-up: two more orders noted "turkeysmileclub com" (hosting + SSL, 15.04.2026, paid).
update orders set company_id = (select id from companies where name = 'Turkey Smile Club')
where company_id = 177 and notes ilike '%turkeysmileclub%';
