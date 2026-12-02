-- The banknote counts of Office Ankara from the Cash Budget DashBoard (2026-12-03), as the first counts.
do $$
declare acc int := (select id from accounts where name = 'Terapi-Ankara');
        r record; v_id int;
begin
  if exists (select 1 from cash_counts where account_id = acc and counted_on = '2026-12-03') then return; end if;
  for r in select * from (values
      ('EUR', '[{"denomination":500,"pieces":2},{"denomination":200,"pieces":100},{"denomination":100,"pieces":326},{"denomination":50,"pieces":900},{"denomination":20,"pieces":1}]'),
      ('GBP', '[{"denomination":50,"pieces":1},{"denomination":20,"pieces":3317}]'),
      ('TRY', '[{"denomination":200,"pieces":231},{"denomination":100,"pieces":5}]'),
      ('USD', '[{"denomination":100,"pieces":14}]')
    ) as v(cur, lines)
  loop
    insert into cash_counts (account_id, currency, counted_on, total, system_balance, notes)
    select acc, r.cur, '2026-12-03', sum((l->>'denomination')::numeric * (l->>'pieces')::int),
           (select amount from account_openings where account_id = acc and currency = r.cur),
           'Cash Budget sayımı (aktarım)'
    from jsonb_array_elements(r.lines::jsonb) l
    returning id into v_id;
    insert into cash_count_lines (count_id, denomination, pieces)
    select v_id, (l->>'denomination')::numeric, (l->>'pieces')::int from jsonb_array_elements(r.lines::jsonb) l;
  end loop;
end $$;
