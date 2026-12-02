-- Accounts from the "Terapi Cash Budget" sheet (DashBoard, 2026-12-03):
-- Office - Ankara → Terapi-Ankara (Adem Tosun), Office - Antalya → Terapi-Antalya (R. Tolga İncekoca),
-- Wise Account → new Terapi-Wise (Emin Moonflower). Opening balances are the remaining amounts per
-- currency; for Office Ankara TRY the physical count (46.700) is used instead of the table (47.300).
-- Bank accounts get their bank names; their opening balances are entered in the app.

insert into accounts (name, entity_id, kind, currency, holder, bank_name, sort_order, notes)
select 'Terapi-Wise', e.id, 'online', 'USD', 'Emin Moonflower', 'Wise', 25, 'Yurt dışı tahsilatlar (USD / EUR / GBP)'
from entities e where e.name = 'Terapi Medya'
on conflict (name) do nothing;

update accounts set holder = 'Adem Tosun'        where name = 'Terapi-Ankara';
update accounts set holder = 'R. Tolga İncekoca' where name = 'Terapi-Antalya';
update accounts set bank_name = 'ING Bank',  holder = 'TRP Medya Web Yazılım Bilgisayar Reklamcılık Ltd. Şti.',
                    iban = 'TR28 0009 9029 4658 6700 1000 01' where name = 'Terapi-INGBank';
update accounts set bank_name = 'Yapı Kredi', holder = 'TRP Medya Web Yazılım Bilgisayar Reklamcılık Ltd. Şti.' where name = 'Terapi-YapıKredi';
update accounts set bank_name = 'QNB',        holder = 'TRP Medya Web Yazılım Bilgisayar Reklamcılık Ltd. Şti.' where name = 'Terapi-QNB';
update accounts set holder = 'Terapi Media Global' where name = 'Terapi-Dubai';
update accounts set holder = 'Adem Tosun' where name = 'Adem-Personal';
update accounts set holder = 'R. Tolga İncekoca' where name = 'Tolga-Personal';

insert into account_openings (account_id, currency, amount, opening_date)
select a.id, v.cur, v.amount, date '2026-12-03'
from (values
  ('Terapi-Ankara',  'TRY',  46700.00), ('Terapi-Ankara',  'EUR', 98620.00),
  ('Terapi-Ankara',  'GBP',  66390.00), ('Terapi-Ankara',  'USD',  1400.00),
  ('Terapi-Antalya', 'TRY', 711110.00), ('Terapi-Antalya', 'EUR', 19475.00),
  ('Terapi-Antalya', 'GBP',  17475.00),
  ('Terapi-Wise',    'USD',   4915.00), ('Terapi-Wise',    'EUR',  9572.00),
  ('Terapi-Wise',    'GBP',   1000.00)
) as v(acc, cur, amount)
join accounts a on a.name = v.acc
on conflict (account_id, currency) do update set amount = excluded.amount, opening_date = excluded.opening_date;
