create policy subscriptions_ad_assignment_read on public.subscriptions
as restrictive for select to authenticated
using (
  (select current_app_role()) is distinct from 'reklamci'
  or (
    responsible_id = (select current_team_member())
    and exists (
      select 1 from public.services service
      where service.id = subscriptions.service_id and service.kind = 'ads'
    )
  )
);
