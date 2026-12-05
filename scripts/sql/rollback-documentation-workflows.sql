-- Emergency schema rollback ONLY before the new application has written data.
-- Revert application code first. After new writes, retain the additive schema instead.
-- Run as a transaction; deliberately no CASCADE and no deletion of stored records.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.personal_template_definitions, public.enterprise_usage_events,
  public.enterprise_documentation_policies, public.smart_sessions in access exclusive mode;
do $$ begin
  if exists(select 1 from public.personal_template_definitions)
    or exists(select 1 from public.enterprise_usage_events)
    or exists(select 1 from public.enterprise_documentation_policies)
    or exists(select 1 from public.smart_sessions where clinical_content_cleared_at is not null)
  then raise exception 'Rollback refused: new workflow data exists. Retain schema and revert application only.';
  end if;
end $$;
drop function public.enterprise_usage_summary(uuid);
drop trigger personal_template_timestamp on public.personal_template_definitions;
drop trigger documentation_policy_timestamp on public.enterprise_documentation_policies;
drop function public.documentation_workflow_timestamp();
drop table public.personal_template_definitions;
drop table public.enterprise_usage_events;
drop table public.enterprise_documentation_policies;
drop index public.smart_sessions_pending_clinical_retention;
alter table public.smart_sessions drop column clinical_content_cleared_at;
commit;
-- Migration-history reconciliation is a separate reviewed release operation.
