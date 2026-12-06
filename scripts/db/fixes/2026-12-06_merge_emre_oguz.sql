-- Same person, two companies each (confirmed by the user):
--  Emre Demir: #107 (medcare - İzmir) + #141 (Solvente Medikal) -> #107
--  Oğuz Yılmaz: #367 (Bondlio International, has email) + #311 (Kişisel Hesap) -> #367
-- Links are moved (not copied) so the one-primary-per-company rule cannot drop any.
do $$
begin
  if exists (select 1 from contacts where id = 141) then
    update company_contacts set contact_id = 107 where contact_id = 141;
    update contacts set full_name = 'Emre Demir', phone = '0533 662 62 28 - 0530 918 72 08' where id = 107;
    delete from contacts where id = 141;
  end if;
  if exists (select 1 from contacts where id = 311) then
    update company_contacts set contact_id = 367 where contact_id = 311;
    update contacts set full_name = 'Oğuz Yılmaz', phone = '90 532 649 99 40 - 0532 799 40 90' where id = 367;
    delete from contacts where id = 311;
  end if;
end $$;
