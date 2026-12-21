-- Web talepleri: yalnızca admin silebilir.
create policy web_leads_delete on web_leads for delete to authenticated
  using (current_app_role() = 'admin');
