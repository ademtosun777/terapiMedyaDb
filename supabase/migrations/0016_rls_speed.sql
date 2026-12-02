-- Speed: row level security policies called current_app_role() (and auth.uid()) for every row.
-- Wrapped in a sub-select, Postgres evaluates it once per query instead (Supabase's own advice).
-- Lists over all 9,000+ orders went from ~8 s to well under a second.

do $$
declare
  p record;
  q text;
  c text;
begin
  for p in
    select schemaname, tablename, policyname, qual, with_check
    from pg_policies
    where schemaname = 'public'
      and (qual ~ 'current_app_role\(\)|current_team_member\(\)|auth\.uid\(\)'
           or with_check ~ 'current_app_role\(\)|current_team_member\(\)|auth\.uid\(\)')
  loop
    q := p.qual;
    c := p.with_check;
    -- Leave already-wrapped calls alone, wrap the rest.
    q := regexp_replace(q, '(?<!SELECT )current_app_role\(\)', '(SELECT current_app_role())', 'g');
    q := regexp_replace(q, '(?<!SELECT )current_team_member\(\)', '(SELECT current_team_member())', 'g');
    q := regexp_replace(q, '(?<!SELECT )auth\.uid\(\)', '(SELECT auth.uid())', 'g');
    c := regexp_replace(c, '(?<!SELECT )current_app_role\(\)', '(SELECT current_app_role())', 'g');
    c := regexp_replace(c, '(?<!SELECT )current_team_member\(\)', '(SELECT current_team_member())', 'g');
    c := regexp_replace(c, '(?<!SELECT )auth\.uid\(\)', '(SELECT auth.uid())', 'g');
    if q is not null and c is not null then
      execute format('alter policy %I on %I.%I using (%s) with check (%s)', p.policyname, p.schemaname, p.tablename, q, c);
    elsif q is not null then
      execute format('alter policy %I on %I.%I using (%s)', p.policyname, p.schemaname, p.tablename, q);
    else
      execute format('alter policy %I on %I.%I with check (%s)', p.policyname, p.schemaname, p.tablename, c);
    end if;
  end loop;
end $$;
