# 근무 대조 기록

적용된 마이그레이션 `hr_work_comparison_and_exit_identity` 참고용 사본입니다. 기존 HR 관리자와 재직 기간 검사를 사용합니다. 표에는 정정과 제외를 새 행으로 저장합니다. 조회 시 가장 최근 버전을 먼저 선택한 뒤 제외 여부를 반영합니다.

```sql
alter table public.exited_teachers add column history_teacher_id bigint;
create table public.hr_work_records(
  work_day date not null,
  teacher_id bigint not null,
  kind text not null check (kind in ('plan','external')),
  revision integer not null check(revision>=1),
  start_min integer check(start_min between 0 and 1439),
  end_min integer check(end_min between 1 and 1440),
  break_min integer check(break_min between 0 and 1439),
  source text not null check(length(source) between 1 and 100),
  withdrawn boolean not null default false,
  saved_at timestamptz not null default now(),
  saved_by uuid not null default auth.uid(),
  primary key(work_day,teacher_id,kind,revision),
  check(withdrawn or start_min is not null or end_min is not null),
  check(withdrawn or kind<>'plan' or (start_min is not null and end_min is not null)),
  check(end_min>start_min and coalesce(break_min,0)<=end_min-start_min)
);
alter table public.hr_work_records enable row level security;
revoke all on public.hr_work_records from public,anon,authenticated;
grant select on public.hr_work_records to authenticated;
grant insert(work_day,teacher_id,kind,revision,start_min,end_min,break_min,source,withdrawn) on public.hr_work_records to authenticated;
create policy hr_work_read on public.hr_work_records for select to authenticated using
  (exists(select 1 from public.payroll_admins a where a.user_id=(select auth.uid())));
create policy hr_work_add on public.hr_work_records for insert to authenticated with check (
  saved_by=(select auth.uid()) and exists(select 1 from public.payroll_admins a where a.user_id=(select auth.uid())) and
  exists(select 1 from public.teachers t where t.id=teacher_id and t.branch in ('공릉','중계') and (t.start_date is null or t.start_date<=work_day) and (t.planned_exit_date is null or t.planned_exit_date>=work_day))
);
create view public.hr_work_latest with (security_invoker=true) as
  select distinct on (work_day,teacher_id,kind) work_day,teacher_id,kind,revision,start_min,end_min,break_min,source,withdrawn,saved_at
  from public.hr_work_records order by work_day,teacher_id,kind,revision desc;
revoke all on public.hr_work_latest from public,anon,authenticated;
grant select on public.hr_work_latest to authenticated;
notify pgrst,'reload schema';
```
