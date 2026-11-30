-- Apply after the site-wide login frontend is live. This protects the existing
-- HR tables as well as the already protected payroll tables. Other apps sharing
-- this Supabase project keep their existing workspace policies.
do $site_access$
declare hr_table text; sequence_name text;
begin
  foreach hr_table in array array[
    'teachers','exited_teachers','interviews','checkins','salary_history',
    'growth_history','leaves','leave_quotas','birthday_memos','settings','retention_rates'
  ] loop
    if to_regclass(format('public.%I',hr_table)) is null then raise exception 'Missing HR table: %',hr_table; end if;
    execute format('alter table public.%I enable row level security',hr_table);
    execute format('revoke all on table public.%I from public,anon,authenticated',hr_table);
    execute format('grant select,insert,update,delete on table public.%I to authenticated',hr_table);
    -- Restrictive policies AND with every permissive policy, including legacy
    -- "allow all" rules. The grant revocation also blocks TRUNCATE/DDL bypasses.
    execute format('drop policy if exists hr_site_members_guard on public.%I',hr_table);
    execute format(
      'create policy hr_site_members_guard on public.%I as restrictive for all to public
       using (exists(select 1 from public.payroll_admins where user_id=(select auth.uid())))
       with check (exists(select 1 from public.payroll_admins where user_id=(select auth.uid())))',hr_table);
    if exists(select 1 from information_schema.columns c where c.table_schema='public' and c.table_name=hr_table and c.column_name='id') then
      sequence_name:=pg_get_serial_sequence(format('public.%I',hr_table),'id');
      if sequence_name is not null then
        execute format('revoke all on sequence %s from public,anon,authenticated',sequence_name);
        execute format('grant usage on sequence %s to authenticated',sequence_name);
      end if;
    end if;
  end loop;
end;
$site_access$;

-- Internal event-trigger helpers do not need API execution privileges.
revoke execute on function public.rls_auto_enable() from public,anon,authenticated;
