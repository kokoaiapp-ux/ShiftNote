-- Additive generic-template and nonclinical usage storage. No clinical bodies.
alter table public.smart_sessions add column clinical_content_cleared_at timestamptz;
create index smart_sessions_pending_clinical_retention on public.smart_sessions(expires_at)
where clinical_content_cleared_at is null;
create table public.personal_template_definitions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade,
  connection_id uuid,
  clinician_key text,
  demo_key text,
  expires_at timestamptz,
  template_id uuid not null,
  purpose_id text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((organization_id is not null and connection_id is not null and clinician_key is not null and demo_key is null) or
         (organization_id is null and connection_id is null and clinician_key is null and demo_key is not null and expires_at is not null)),
  foreign key(connection_id,organization_id) references public.smart_connections(id,organization_id)
);
create unique index personal_template_clinician_unique on public.personal_template_definitions(organization_id,connection_id,clinician_key,template_id) where organization_id is not null;
create unique index personal_template_demo_unique on public.personal_template_definitions(demo_key,template_id) where demo_key is not null;
create index personal_template_expiry on public.personal_template_definitions(expires_at) where expires_at is not null;
alter table public.personal_template_definitions enable row level security;
revoke all on public.personal_template_definitions from anon, authenticated;
-- Verified SMART ownership is enforced by the server; direct browser access is denied.
grant all on public.personal_template_definitions to service_role;

create table public.enterprise_usage_events (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  connection_id uuid not null,
  clinician_key text not null,
  event_type text not null check(event_type in ('session_active','copilot_used','auto_generate_used','documentation_generated','ehr_success','ehr_failure')),
  mode_id text,
  template_key text,
  created_at timestamptz not null default now(),
  foreign key(connection_id,organization_id) references public.smart_connections(id,organization_id) on delete cascade
);
create index enterprise_usage_org_time on public.enterprise_usage_events(organization_id,created_at desc);
create index enterprise_usage_active_clinicians on public.enterprise_usage_events(organization_id,clinician_key,created_at desc);
alter table public.enterprise_usage_events enable row level security;
revoke all on public.enterprise_usage_events from anon, authenticated;
grant select on public.enterprise_usage_events to authenticated;
create policy usage_admin_read on public.enterprise_usage_events for select to authenticated using (public.is_enterprise_admin(organization_id) or public.is_koko_admin());
grant all on public.enterprise_usage_events to service_role;

create table public.enterprise_documentation_policies (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  required_fields text[] not null default '{}',
  updated_at timestamptz not null default now()
);
alter table public.enterprise_documentation_policies enable row level security;
revoke all on public.enterprise_documentation_policies from anon, authenticated;
grant select on public.enterprise_documentation_policies to authenticated;
create policy documentation_policy_read on public.enterprise_documentation_policies for select to authenticated using (public.is_enterprise_admin(organization_id) or public.is_koko_admin());
grant all on public.enterprise_documentation_policies to service_role;

-- Personal templates store reviewed catalog definitions only; no AI initialization or locks.

create function public.enterprise_usage_summary(p_organization uuid) returns jsonb
language sql stable security invoker set search_path=public,pg_temp as $$
  select jsonb_build_object(
    'dailyActive',count(distinct clinician_key) filter(where created_at>=date_trunc('day',now())),
    'weeklyActive',count(distinct clinician_key) filter(where created_at>=now()-interval '7 days'),
    'monthlyActive',count(distinct clinician_key) filter(where created_at>=now()-interval '30 days'),
    'yearlyActive',count(distinct clinician_key) filter(where created_at>=now()-interval '365 days'),
    'generated',count(*) filter(where event_type='documentation_generated'),
    'copilot',count(*) filter(where event_type='copilot_used'),
    'autoGenerate',count(*) filter(where event_type='auto_generate_used'),
    'sent',count(*) filter(where event_type='ehr_success'),
    'failed',count(*) filter(where event_type='ehr_failure')
  ) from public.enterprise_usage_events where organization_id=p_organization;
$$;
revoke all on function public.enterprise_usage_summary(uuid) from public,anon;
grant execute on function public.enterprise_usage_summary(uuid) to authenticated,service_role;

create function public.documentation_workflow_timestamp() returns trigger
language plpgsql set search_path=public,pg_temp as $$
begin new.updated_at=now();return new;end;$$;
create trigger personal_template_timestamp before update on public.personal_template_definitions
for each row execute function public.documentation_workflow_timestamp();
create trigger documentation_policy_timestamp before update on public.enterprise_documentation_policies
for each row execute function public.documentation_workflow_timestamp();
