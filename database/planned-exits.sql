-- Planned date is the LAST day of the employment relationship, inclusive.
-- Existing teachers RLS and table privileges continue to protect these fields.
alter table public.teachers
  add column if not exists planned_exit_date date,
  add column if not exists planned_exit_reason text,
  add column if not exists planned_exit_note text;

do $planned_exit$
begin
  if not exists(select 1 from pg_constraint where conrelid='public.teachers'::regclass and conname='teachers_planned_exit_after_start') then
    alter table public.teachers add constraint teachers_planned_exit_after_start
      check(planned_exit_date is null or (start_date is not null and planned_exit_date >= start_date and coalesce(branch,'') <> 'potential'));
  end if;
end;
$planned_exit$;

comment on column public.teachers.planned_exit_date is 'Inclusive last employment day. Active through this date; classified as exited from the next Korean calendar date. Contract expiry alone does not imply an exit.';
