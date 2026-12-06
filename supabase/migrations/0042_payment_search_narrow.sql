-- Tahsilatlar search: only customer, ID and note (the wider search was slow and noisy).
create or replace function search_text(p payments) returns text
language sql stable security invoker set search_path = public, pg_temp as $$
  select concat_ws(' ', '#' || p.legacy_id, c.name, c.legal_name, p.notes)
  from companies c where c.id = p.company_id
$$;
