-- Apply sorting to the entire filtered result before pagination.
create or replace function orders_list_page_by_currency(
  p_from date default null, p_to date default null, p_entity int default null, p_service int default null,
  p_status text default null, p_q text default null, p_limit int default 50, p_offset int default 0,
  p_sort text default 'date', p_direction text default 'desc', p_currency char(3) default null)
returns table (
  id int, legacy_id int, order_date date, due_date date, period date,
  company_id int, company text, service_id int, service text, project text, notes text,
  entity_id int, currency char(3), quantity numeric, unit_price numeric, subtotal numeric,
  invoice_type invoice_type, tax numeric, total numeric, cost numeric,
  responsible_id int, responsible text, paid numeric, remaining numeric,
  subscription_id int, from_billing boolean, total_count bigint, primary_contact text, tax_rate numeric, completed_date date, done boolean
)
language sql stable security invoker as $$
  select o.id, o.legacy_id, o.order_date, o.due_date_effective, o.period,
         o.company_id, c.name, o.service_id, v.name, o.project, o.notes,
         o.entity_id, o.currency, o.quantity, o.unit_price, o.subtotal,
         o.invoice_type, o.tax, o.total, o.cost,
         o.responsible_id, t.full_name, b.paid, b.remaining,
         o.subscription_id, o.billing_run_id is not null,
         count(*) over (), contact.full_name, o.tax_rate, o.completed_date, o.done
  from orders o
  join companies c on c.id = o.company_id
  join services v on v.id = o.service_id
  join order_balances b on b.order_id = o.id
  left join company_contacts cc on cc.company_id = o.company_id and cc.is_primary
  left join contacts contact on contact.id = cc.contact_id
  left join team_members t on t.id = o.responsible_id
  where (p_from is null or o.order_date >= p_from)
    and (p_to is null or o.order_date <= p_to)
    and (p_entity is null or o.entity_id = p_entity)
    and (p_currency is null or o.currency = p_currency)
    and (p_service is null or o.service_id = p_service)
    and (p_status is null
         or (p_status = 'open' and b.remaining > 0.05)
         or (p_status = 'paid' and b.remaining <= 0.05)
         or (p_status = 'overdue' and b.remaining > 0.05 and o.due_date_effective < current_date))
    and (p_q is null or c.name ilike '%' || p_q || '%' or o.project ilike '%' || p_q || '%'
         or o.notes ilike '%' || p_q || '%')
  order by
    case when p_sort = 'id' and p_direction = 'asc' then o.legacy_id end asc,
    case when p_sort = 'id' and p_direction = 'desc' then o.legacy_id end desc,
    case when p_sort = 'date' and p_direction = 'asc' then o.order_date end asc nulls last,
    case when p_sort = 'date' and p_direction = 'desc' then o.order_date end desc nulls last,
    case when p_sort = 'customer' and p_direction = 'asc' then c.name collate "tr-x-icu" end asc nulls last,
    case when p_sort = 'customer' and p_direction = 'desc' then c.name collate "tr-x-icu" end desc nulls last,
    case when p_sort = 'customer' and p_direction = 'asc' then v.name collate "tr-x-icu" end asc nulls last,
    case when p_sort = 'customer' and p_direction = 'desc' then v.name collate "tr-x-icu" end desc nulls last,
    case when p_sort = 'service' and p_direction = 'asc' then v.name collate "tr-x-icu" end asc nulls last,
    case when p_sort = 'service' and p_direction = 'desc' then v.name collate "tr-x-icu" end desc nulls last,
    case when p_sort = 'person' and p_direction = 'asc' then t.full_name collate "tr-x-icu" end asc nulls last,
    case when p_sort = 'person' and p_direction = 'desc' then t.full_name collate "tr-x-icu" end desc nulls last,
    case when p_sort = 'invoice' and p_direction = 'asc' then case o.invoice_type when 'faturali' then 0 when 'faturasiz' then 1 when 'tevkifatli' then 2 end end asc nulls last,
    case when p_sort = 'invoice' and p_direction = 'desc' then case o.invoice_type when 'faturali' then 0 when 'faturasiz' then 1 when 'tevkifatli' then 2 end end desc nulls last,
    case when p_sort = 'paid' and p_direction = 'asc' then b.paid end asc nulls last,
    case when p_sort = 'paid' and p_direction = 'desc' then b.paid end desc nulls last,
    case when p_sort = 'total' and p_direction = 'asc' then o.total end asc nulls last,
    case when p_sort = 'total' and p_direction = 'desc' then o.total end desc nulls last,
    case when p_sort = 'remaining' and p_direction = 'asc' then b.remaining end asc nulls last,
    case when p_sort = 'remaining' and p_direction = 'desc' then b.remaining end desc nulls last,
    case when p_sort = 'status' and p_direction = 'asc' then case when b.remaining <= 0.05 then 0 when b.paid > 0.05 then 1 when o.due_date_effective < current_date then 3 else 2 end end asc nulls last,
    case when p_sort = 'status' and p_direction = 'desc' then case when b.remaining <= 0.05 then 0 when b.paid > 0.05 then 1 when o.due_date_effective < current_date then 3 else 2 end end desc nulls last,
    o.order_date desc, o.id desc
  limit p_limit offset p_offset
$$;

create or replace function orders_totals_by_currency(
  p_from date default null, p_to date default null, p_entity int default null, p_service int default null,
  p_status text default null, p_q text default null, p_currency char(3) default null)
returns table (currency char(3), subtotal numeric, total numeric, remaining numeric, n bigint)
language sql stable security invoker as $$
  select o.currency, sum(o.subtotal), sum(o.total), sum(greatest(b.remaining, 0)) filter (where b.remaining > 0.05), count(*)
  from orders o
  join companies c on c.id = o.company_id
  join order_balances b on b.order_id = o.id
  where (p_from is null or o.order_date >= p_from)
    and (p_to is null or o.order_date <= p_to)
    and (p_entity is null or o.entity_id = p_entity)
    and (p_currency is null or o.currency = p_currency)
    and (p_service is null or o.service_id = p_service)
    and (p_status is null
         or (p_status = 'open' and b.remaining > 0.05)
         or (p_status = 'paid' and b.remaining <= 0.05)
         or (p_status = 'overdue' and b.remaining > 0.05 and o.due_date_effective < current_date))
    and (p_q is null or c.name ilike '%' || p_q || '%' or o.project ilike '%' || p_q || '%'
         or o.notes ilike '%' || p_q || '%')
  group by o.currency order by o.currency
$$;
