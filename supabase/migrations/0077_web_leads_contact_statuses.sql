-- Web talepleri: "Mail gönderildi" (mailed) ve "Arandı" (called) durumları.
alter table public.web_leads drop constraint if exists web_leads_status_check;
alter table public.web_leads add constraint web_leads_status_check
  check (status in ('new','mailed','called','contacted','proposal','won','lost','spam'));
