-- Run after site-access.sql. Every synthetic data change is rolled back.
begin;
do $verify_site$
declare
  hr_table text; expected jsonb:='{}'; seen bigint; member_id uuid;
  blocked boolean; fixture_id bigint;
  tables text[]:=array['teachers','exited_teachers','interviews','checkins','salary_history','growth_history','leaves','leave_quotas','birthday_memos','settings','retention_rates'];
begin
  select user_id into member_id from public.payroll_admins order by created_at limit 1;
  if member_id is null then raise exception 'Configure a site member before testing'; end if;
  foreach hr_table in array tables loop
    execute format('select count(*) from public.%I',hr_table) into seen;
    expected:=expected||jsonb_build_object(hr_table,seen);
    if has_table_privilege('anon',format('public.%I',hr_table),'SELECT')
       or has_table_privilege('anon',format('public.%I',hr_table),'INSERT')
       or has_table_privilege('authenticated',format('public.%I',hr_table),'TRUNCATE') then
      raise exception 'Unsafe privilege remains: %',hr_table;
    end if;
  end loop;
  perform set_config('request.jwt.claim.sub',member_id::text,true);
  execute 'set local role authenticated';
  foreach hr_table in array tables loop
    execute format('select count(*) from public.%I',hr_table) into seen;
    if seen<>(expected->>hr_table)::bigint then raise exception 'Member cannot read expected rows: %',hr_table; end if;
  end loop;
  insert into public.teachers(name,branch) values('SYNTHETIC_SITE_ACCESS_TEST','공릉') returning id into fixture_id;
  update public.teachers set position='SYNTHETIC_TEST' where id=fixture_id;
  delete from public.teachers where id=fixture_id;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000099',true);
  foreach hr_table in array tables loop
    execute format('select count(*) from public.%I',hr_table) into seen;
    if seen<>0 then raise exception 'Unlisted user can read HR rows: %',hr_table; end if;
  end loop;
  blocked:=false;
  begin
    insert into public.teachers(name,branch) values('SYNTHETIC_UNAUTHORIZED_TEST','공릉');
  exception when insufficient_privilege then blocked:=true;end;
  if not blocked then raise exception 'Unlisted user can write HR rows';end if;
  execute 'set local role anon';
  foreach hr_table in array tables loop
    blocked:=false;
    begin execute format('select count(*) from public.%I',hr_table) into seen;
    exception when insufficient_privilege then blocked:=true;end;
    if not blocked then raise exception 'Anonymous HR read not rejected: %',hr_table;end if;
  end loop;
  execute 'reset role';
end;
$verify_site$;
rollback;
select 'PASS: 11 HR tables deny anonymous and unlisted accounts; site members retain CRUD; TRUNCATE blocked; synthetic writes rolled back' as site_access_verification;
