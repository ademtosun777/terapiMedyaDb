-- Bekir Samat had three records (#35 Anolit + Sidal, #38 Farmed, #238 Medcare Turkey).
-- One person: #35 keeps all four companies as primary contact and all phone numbers.
do $$
begin
  if not exists (select 1 from contacts where id in (38, 238)) then raise notice 'already merged'; return; end if;
  -- move the links (copying would clash with the one-primary-per-company rule)
  update company_contacts set contact_id = 35 where contact_id in (38, 238);
  update contacts set full_name = 'Bekir Samat', phone = '0532 594 3113 - 0533 468 7163 - 0533 602 42 75' where id = 35;
  delete from contacts where id in (38, 238);
end $$;
