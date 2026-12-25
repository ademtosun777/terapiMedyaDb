-- Monthly import of ad spend from the panels at terapimedya.com (Meta, Google Ads, Microsoft/Bing).

-- Which ad account belongs to which ad service. Several accounts may feed one service.
create table public.ad_accounts (
  platform text not null check (platform in ('meta', 'google', 'microsoft')),
  external_id text not null,
  name text not null,
  currency char(3) not null default 'TRY',
  subscription_id int references public.subscriptions(id) on delete set null,
  -- trp: only campaigns whose name starts with TRP are ours, plus the ids in extra_campaigns; all: every campaign
  rule text not null default 'trp' check (rule in ('trp', 'all')),
  extra_campaigns text[] not null default '{}',
  primary key (platform, external_id)
);
create index ad_accounts_subscription_idx on public.ad_accounts (subscription_id);
alter table public.ad_accounts enable row level security;
create policy ad_accounts_finance on public.ad_accounts for all to authenticated
  using ((select current_app_role()) in ('admin', 'muhasebe'))
  with check ((select current_app_role()) in ('admin', 'muhasebe'));

-- One row per import, with what was written, skipped or failed.
create table public.ad_import_runs (
  id int generated always as identity primary key,
  period date not null check (extract(day from period) = 1),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  started_by uuid references auth.users(id) on delete set null,
  ok boolean,
  details jsonb
);
create index ad_import_runs_period_idx on public.ad_import_runs (period, id desc);
create index ad_import_runs_started_by_idx on public.ad_import_runs (started_by);
alter table public.ad_import_runs enable row level security;
create policy ad_import_runs_finance on public.ad_import_runs for select to authenticated
  using ((select current_app_role()) in ('admin', 'muhasebe'));

-- Panel sign-in. No policies on purpose: only the server's secret key can read it.
create table public.ad_panel_tokens (
  platform text primary key check (platform = 'meta'),
  client_id text not null,
  access_token text not null,
  refresh_token text,
  expires_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.ad_panel_tokens enable row level security;
revoke all on public.ad_panel_tokens from anon, authenticated;
revoke all on public.ad_accounts, public.ad_import_runs from anon;

-- Ad services running in the month, for the server.
create function public.ad_import_subscriptions(p_period date)
returns table (id int, currency char(3), companies jsonb, services jsonb)
language sql stable security invoker set search_path = public, pg_temp as $$
  select s.id, s.currency, jsonb_build_object('name', c.name), jsonb_build_object('name', v.name)
  from subscriptions s
  join services v on v.id = s.service_id
  join companies c on c.id = s.company_id
  where v.kind = 'ads' and subscription_runs_in(s, p_period)
$$;
revoke all on function public.ad_import_subscriptions(date) from public, anon, authenticated;
grant execute on function public.ad_import_subscriptions(date) to service_role;

-- First matching, found by comparing November 2026 with the amounts entered by hand.
-- Names and currencies are filled in by the first import.
insert into public.ad_accounts (platform, external_id, name, subscription_id, rule, extra_campaigns)
select v.platform, v.external_id, v.external_id, s.id, v.rule, v.extra::text[]
from (values
  ('meta', '509174987388919', 1, 'trp', '{}'),
  ('meta', '1211758964851350', 1, 'trp', '{}'),
  ('meta', '1284069508932030', 13, 'trp', '{}'),
  ('meta', '901920847889433', 13, 'trp', '{}'),
  ('meta', '3201781166703335', 13, 'trp', '{}'),
  ('meta', '183075955584356', 20, 'trp', '{}'),
  ('meta', '626778149278533', 20, 'trp', '{}'),
  ('meta', '533068169013999', 20, 'trp', '{}'),
  ('meta', '1068354180534047', 20, 'trp', '{}'),
  ('meta', '1012550113476096', 20, 'trp', '{}'),
  ('meta', '847097839992462', 20, 'trp', '{}'),
  ('meta', '101025663938080', 20, 'trp', '{}'),
  ('meta', '360704722502560', 24, 'trp', '{}'),
  ('meta', '107338225642431', 24, 'trp', '{}'),
  ('meta', '3119867151646464', 24, 'trp', '{}'),
  ('meta', '913652066426792', 26, 'trp', '{120246927181950609}'),
  ('meta', '959045631580537', 26, 'trp', '{}'),
  ('meta', '1400635264004317', 26, 'trp', '{}'),
  ('meta', '676178867596579', 26, 'trp', '{}'),
  ('meta', '272346514649107', 31, 'trp', '{}'),
  ('meta', '180229815121507', 31, 'trp', '{}'),
  ('meta', '775955700606346', 33, 'trp', '{}'),
  ('meta', '1016365451113172', 33, 'trp', '{}'),
  ('meta', '2727846840852753', 33, 'trp', '{}'),
  ('meta', '1851784432298233', 34, 'trp', '{}'),
  ('meta', '645674790303499', 34, 'trp', '{}'),
  ('meta', '741624170965586', 34, 'trp', '{}'),
  ('meta', '2743968489234020', 34, 'trp', '{}'),
  ('meta', '1150563812435939', 37, 'trp', '{}'),
  ('meta', '647004979982866', 37, 'trp', '{}'),
  ('meta', '514346830317913', 37, 'trp', '{}'),
  ('meta', '607060337737850', 37, 'trp', '{}'),
  ('meta', '577953006762295', 41, 'trp', '{120249544682180207}'),
  ('meta', '629355991910877', 41, 'trp', '{}'),
  ('meta', '664921110578247', 55, 'trp', '{}'),
  ('meta', '803697337477011', 55, 'trp', '{}'),
  ('meta', '1060386505753510', 55, 'trp', '{}'),
  ('meta', '1744157963160268', 55, 'trp', '{}'),
  ('meta', '189740444059187', 66, 'trp', '{}'),
  ('meta', '2541674589357205', 67, 'trp', '{}'),
  ('meta', '915259699555027', 67, 'trp', '{}'),
  ('meta', '1159347625021620', 67, 'trp', '{}'),
  ('meta', '2255336831272172', 72, 'trp', '{}'),
  ('meta', '766125988092572', 72, 'trp', '{}'),
  ('meta', '853962305942963', 72, 'trp', '{}'),
  ('meta', '2720577978164931', 90, 'trp', '{}'),
  ('meta', '1272511140132017', 91, 'trp', '{}'),
  ('meta', '1149827066389338', 110, 'trp', '{}'),
  ('meta', '1450453687070059', 110, 'trp', '{}'),
  ('meta', '336325372782919', 121, 'trp', '{}'),
  ('meta', '1545396223095983', 121, 'trp', '{}'),
  ('meta', '268642239668776', 121, 'trp', '{}'),
  ('meta', '1162079988159864', 128, 'trp', '{}'),
  ('meta', '1256973235827863', 128, 'trp', '{}'),
  ('meta', '25047481284850885', 132, 'trp', '{}'),
  ('meta', '782253043740471', 135, 'trp', '{}'),
  ('meta', '1018361916536811', 159, 'trp', '{}'),
  ('meta', '188725147638516', 161, 'trp', '{}'),
  ('meta', '216032561264168', 165, 'trp', '{}'),
  ('meta', '783198649458706', 165, 'trp', '{}'),
  ('meta', '1570414047193094', 167, 'trp', '{}'),
  ('meta', '1313895179356456', 168, 'trp', '{}'),
  ('meta', '1374341147323362', 169, 'trp', '{}'),
  ('meta', '590433242091864', 173, 'trp', '{}'),
  ('meta', '856166775810823', 177, 'trp', '{}'),
  ('meta', '3652799298336078', 178, 'trp', '{}'),
  ('meta', '955134158952883', 178, 'trp', '{}'),
  ('meta', '1935477657216417', 180, 'trp', '{}'),
  ('meta', '1873938617140377', 180, 'trp', '{}'),
  ('meta', '913276001840560', 180, 'trp', '{}'),
  ('meta', '3066826236982603', 180, 'trp', '{}'),
  ('meta', '102869877144170', 188, 'trp', '{}'),
  ('meta', '743420582035633', 189, 'trp', '{}'),
  ('meta', '1384846719098652', 189, 'trp', '{}'),
  ('meta', '27326526863600074', 189, 'trp', '{}'),
  ('meta', '3342473035903008', 189, 'trp', '{}'),
  ('meta', '326096637002226', 193, 'trp', '{}'),
  ('meta', '1179015216109399', 196, 'trp', '{}'),
  ('meta', '849486028236866', 196, 'trp', '{}'),
  ('meta', '2174602710037675', 196, 'trp', '{}'),
  ('meta', '2087440415099027', 203, 'trp', '{}'),
  ('meta', '2065740730817749', 203, 'trp', '{}'),
  ('meta', '1858115521788573', 207, 'trp', '{}'),
  ('meta', '39488304344149484', 207, 'trp', '{}'),
  ('meta', '2183268815590545', 208, 'trp', '{}'),
  ('meta', '985334077251366', 208, 'trp', '{}'),
  ('meta', '1340880316660514', 208, 'trp', '{}'),
  ('meta', '1287251443582631', 216, 'trp', '{}'),
  ('meta', '403769536103948', 216, 'trp', '{}'),
  ('meta', '605940536622597', 217, 'trp', '{}'),
  ('meta', '1098393242912181', 217, 'trp', '{}'),
  ('meta', '1858145737729863', 217, 'trp', '{}'),
  ('meta', '1371201380516624', 220, 'trp', '{}'),
  ('meta', '2222433421535801', 225, 'trp', '{}'),
  ('meta', '1456936299256776', 225, 'trp', '{}'),
  ('meta', '1382022870761379', 226, 'trp', '{}'),
  ('google', '545-147-0156', 11, 'trp', '{}'),
  ('google', '610-534-2564', 25, 'trp', '{}'),
  ('google', '446-200-6513', 32, 'trp', '{}'),
  ('google', '645-124-6799', 38, 'all', '{}'),
  ('google', '547-370-2603', 80, 'trp', '{}'),
  ('google', '412-764-3270', 81, 'trp', '{}'),
  ('google', '605-617-3578', 81, 'trp', '{}'),
  ('google', '453-114-9327', 84, 'trp', '{}'),
  ('google', '664-978-5003', 115, 'trp', '{}'),
  ('google', '943-623-4223', 115, 'trp', '{}'),
  ('google', '961-059-5499', 162, 'trp', '{}'),
  ('google', '360-842-9097', 166, 'trp', '{}'),
  ('google', '457-838-4158', 166, 'trp', '{}'),
  ('google', '330-859-3449', 170, 'trp', '{}'),
  ('google', '174-931-1358', 171, 'trp', '{}'),
  ('google', '218-075-3790', 174, 'trp', '{}'),
  ('google', '859-864-5600', 175, 'trp', '{}'),
  ('google', '616-388-8723', 176, 'trp', '{}'),
  ('google', '112-562-8997', 176, 'trp', '{}'),
  ('google', '708-936-7594', 190, 'trp', '{}'),
  ('google', '572-129-2676', 195, 'trp', '{}'),
  ('google', '107-278-6296', 199, 'trp', '{}'),
  ('google', '495-049-0229', 200, 'trp', '{}'),
  ('google', '946-971-4927', 201, 'trp', '{}'),
  ('google', '462-284-7484', 204, 'trp', '{}'),
  ('google', '518-108-0166', 205, 'all', '{}'),
  ('google', '269-310-3039', 209, 'trp', '{}'),
  ('google', '448-548-1034', 210, 'trp', '{}'),
  ('google', '961-045-4827', 210, 'trp', '{}'),
  ('google', '736-356-5100', 211, 'trp', '{}'),
  ('google', '342-674-7258', 212, 'trp', '{}'),
  ('google', '217-639-2137', 213, 'trp', '{}'),
  ('google', '809-077-8484', 218, 'trp', '{}'),
  ('google', '447-886-8356', 219, 'trp', '{}'),
  ('google', '420-855-3233', 219, 'trp', '{}'),
  ('google', '335-619-7015', 222, 'trp', '{}'),
  ('google', '376-404-6386', 223, 'trp', '{}'),
  ('google', '946-926-1750', 224, 'all', '{}'),
  ('google', '655-212-1060', 227, 'trp', '{}'),
  ('google', '346-755-2217', 228, 'trp', '{}'),
  ('google', '820-128-5390', 229, 'trp', '{}'),
  ('google', '357-859-5399', 231, 'all', '{}'),
  ('microsoft', 'G1453BKS', 25, 'trp', '{}')
) as v(platform, external_id, subscription_id, rule, extra)
join public.subscriptions s on s.id = v.subscription_id;
