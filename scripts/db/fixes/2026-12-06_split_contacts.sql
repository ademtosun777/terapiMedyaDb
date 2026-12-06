-- Kişi temizliği: one contact record held several people ("Zehra Kale - Ahmet Erdoğan").
-- Each listed record is split: the first person keeps the record (and primary flag), each
-- other person becomes their own contact linked to the same companies. Phones written as
-- "a - b" go to the people in order; a single phone stays with the first person.
-- A person whose exact name already exists (e.g. Serhan Okutan) is linked, not duplicated.
-- Same-name records that may be one person (Bekir Samat, Emre Demir, Oğuz Yılmaz) are left
-- for the user to decide.
create temp table split_map (id int, names text[], notes text) on commit drop;
insert into split_map values
 (10,  '{Yiğit İskender,Betül Balcıoğlu}', null),
 (36,  '{İlhan Cihaner,Mustafa Ateş}', null),
 (59,  '{Seda Hanım,Kaan Hepbecerir}', null),
 (67,  '{Aydın Bey,Ayten Hanım}', 'Kayıtta: Ayten Hanım yetkili'),
 (70,  '{Doruk Bey,Cihan Bey}', null),
 (71,  '{Prof. Dr. Sinan Tozoğlu}', null),
 (73,  '{Yusuf,İbrahim Polat}', null),
 (82,  '{Yalın Yazgan,Muharrem Kanpolat}', null),
 (86,  '{Özlem Hanım,Nilüfer Hanım}', null),
 (97,  '{Gül Hanım,Sinem Hanım,Feyza Hanım}', null),
 (111, '{Haydar Bilgiç,Ayşe Bilgiç}', null),
 (122, '{Metin Bey,Menderes Bey}', null),
 (146, '{Yakup Demir,Yener Bey}', null),
 (149, '{Mushfig Hüseynov}', 'Müşfik'),
 (154, '{Zehra Kale,Ahmet Erdoğan}', null),
 (167, '{Ergin İzci,Ümmügülsüm İzci}', null),
 (169, '{Hüseyin Bey,Hilal Akın}', null),
 (175, '{Selhan Kaya,Serhan Okutan}', null),
 (180, '{Kaan Bey,Taner Bey}', 'Kayıtta: Taner Ref'),
 (190, '{Nehir Yarar,Dervişhan Küçük}', null),
 (196, '{Ziyabekir,Seyf Abi}', null),
 (214, '{Merve Çelik,Emre Göktuğ}', null),
 (218, '{Yaşat Bey,Murat Deniz}', null),
 (235, '{Ali Erdemir,Mert Akbal}', null),
 (238, '{Bekir Samat,Mete Hoca}', null),
 (240, '{Onur Oğan,Orhan Bey,Selim Hoca}', null),
 (241, '{Ali Yiğit,Rıdvan Çil}', null),
 (246, '{Ümit G.,Serkan Tören}', null),
 (252, '{Arman Ünlü}', 'Gülten Kavak''ın oğlu'),
 (256, '{Hande Alpay Yavuz,Ümit Yavuz}', null),
 (274, '{Nalan Okutan,Serhan Okutan}', null),
 (292, '{Sevgi Ozan,Hatice Öztürk}', null),
 (295, '{Hüseyin,Gözdem Aslantürk}', null),
 (302, '{Semra Özen,Müşerref Sert}', null),
 (305, '{Pelin Özülken,Can Yılmaz}', null),
 (325, '{Şafak,Fatih Erkün}', null),
 (327, '{Abdülkadir Şengün,Hilal Hanım}', null),
 (328, '{Bahar Tipioğlu,Serpil Atmaca}', null),
 (333, '{Abdullah Abay,Ömer Abay}', null),
 (334, '{Serhat Bey,Seçil Hanım}', null),
 (338, '{Umut Bengi,Erhan Dursun}', null),
 (340, '{Emine,Ali Çeltik}', null),
 (350, '{Işın,Tolgahan Çayır}', null),
 (351, '{Neşe,Burak Bali}', null),
 (355, '{Burak Derya,Mertkan Acar}', null);

do $$
declare r record; phones text[]; i int; v_id int; old_name text;
begin
  for r in select * from split_map order by id loop
    select full_name, regexp_split_to_array(trim(coalesce(phone, '')), '\s+(-|\|)\s+|\s{2,}')
      into old_name, phones from contacts where id = r.id;
    if old_name is null or old_name = r.names[1] then continue; end if; -- missing or already done
    if phones = '{""}' then phones := '{}'; end if;
    if array_length(phones, 1) is distinct from array_length(r.names, 1) then
      phones := array[array_to_string(phones, ' - ')]; -- cannot pair: all stay with the first
    end if;
    update contacts set full_name = r.names[1], phone = nullif(phones[1], ''),
      notes = nullif(concat_ws(E'\n', nullif(notes, ''), r.notes), '')
    where id = r.id;
    for i in 2 .. coalesce(array_length(r.names, 1), 1) loop
      select id into v_id from contacts where full_name = r.names[i] and id <> r.id limit 1;
      if v_id is null then
        insert into contacts (full_name, phone) values (r.names[i], nullif(phones[i], '')) returning id into v_id;
      end if;
      insert into company_contacts (company_id, contact_id, is_primary)
      select company_id, v_id, false from company_contacts where contact_id = r.id
      on conflict do nothing;
      v_id := null;
    end loop;
  end loop;

  -- "Önder Yalçınkaya - MagicWall" is the same person as Önder Yalçınkaya (348).
  if exists (select 1 from contacts where id = 360) then
    insert into company_contacts (company_id, contact_id, is_primary)
    select company_id, 348, is_primary from company_contacts where contact_id = 360 on conflict do nothing;
    delete from company_contacts where contact_id = 360;
    delete from contacts where id = 360;
  end if;
end $$;

-- Repair: the merge above lost Magic Wall Panel's link (362); Önder Yalçınkaya is its primary contact.
insert into company_contacts (company_id, contact_id, is_primary) values (362, 348, true) on conflict do nothing;
