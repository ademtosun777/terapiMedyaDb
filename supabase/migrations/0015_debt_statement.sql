-- Borç kartı (statement of account) for one customer: everything the printable page shows.
-- p_all = false: only orders with something still to pay (the usual statement).
-- p_all = true: every order between p_from and p_to, paid or not.

create or replace function debt_statement(p_company int, p_all boolean default false,
                                          p_from date default null, p_to date default null)
returns jsonb
language sql stable security invoker as $$
  with o as (
    select o.*, b.paid, b.remaining
    from orders o join order_balances b on b.order_id = o.id
    where o.company_id = p_company
      and (p_all or b.remaining > 0.05)
      and (p_from is null or o.order_date >= p_from)
      and (p_to is null or o.order_date <= p_to)
  )
  select jsonb_build_object(
    'company', (select to_jsonb(x) from (
        select c.id, c.name, c.legal_name, c.tax_number, c.tax_office, c.address, c.legacy_cid,
               ci.name as city, co.name as country,
               (select k.full_name from company_contacts cc join contacts k on k.id = cc.contact_id
                 where cc.company_id = c.id order by cc.is_primary desc, k.id limit 1) as contact
        from companies c
        left join lookups ci on ci.id = c.city_id
        left join lookups co on co.id = c.country_id
        where c.id = p_company) x),
    'orders', (select coalesce(jsonb_agg(x order by x.order_date, x.id), '[]') from (
        select o.id, coalesce(o.legacy_id, o.id) as number, o.order_date, o.due_date_effective as due_date,
               v.name as service, o.project, o.notes, t.full_name as responsible, o.currency,
               o.quantity, o.unit_price, o.subtotal, o.tax_rate, o.tax, o.total, o.paid, o.remaining,
               o.entity_id, o.invoice_type
        from o join services v on v.id = o.service_id
        left join team_members t on t.id = o.responsible_id) x),
    'totals', (select coalesce(jsonb_agg(x order by x.currency), '[]') from (
        select currency, count(*) as n, sum(subtotal) subtotal, sum(tax) tax, sum(total) total,
               sum(paid) paid, sum(remaining) filter (where remaining > 0.05) as remaining,
               sum(remaining) filter (where remaining > 0.05 and due_date_effective < current_date) as overdue
        from o group by currency) x),
    'advance', (select coalesce(jsonb_agg(x order by x.currency), '[]') from (
        select currency, sum(unallocated) amount from payment_unallocated
        where company_id = p_company and unallocated > 0.05 group by currency) x),
    'entities', (select coalesce(jsonb_agg(x order by x.id), '[]') from (
        select e.id, e.name, e.legal_name, e.bank_name, e.iban, e.account_no
        from entities e where e.id in (select entity_id from o) or e.name = 'Terapi Medya') x)
  )
$$;
