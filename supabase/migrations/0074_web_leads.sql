-- Web sitelerinden (terapimedya.com, terapimedia.com) gelen teklif talepleri.
-- Yazma yalnızca sunucudaki /api/public/leads ucundan, gizli anahtarla yapılır; panelde giriş yapan herkes okur,
-- admin ve muhasebe durum/not günceller.
create table if not exists web_leads (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  site text not null,
  lang text,
  services text[] not null default '{}',
  pages text, languages text, sector text, budget text, timing text,
  name text not null,
  phone text not null,
  email text, company text, message text,
  page text, source text,
  utm jsonb not null default '{}',
  ip text, user_agent text,
  status text not null default 'new' check (status in ('new','contacted','proposal','won','lost','spam')),
  notes text
);
create index if not exists web_leads_created_idx on web_leads (created_at desc);

alter table web_leads enable row level security;
create policy web_leads_read on web_leads for select to authenticated
  using (current_app_role() is not null);
create policy web_leads_update on web_leads for update to authenticated
  using (current_app_role() in ('admin','muhasebe','user'))
  with check (current_app_role() in ('admin','muhasebe','user'));
