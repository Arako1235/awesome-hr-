-- Additive setup. Existing HR tables and their access policies are untouched.
-- Apply with the Supabase migration tool. Admin membership is provisioned separately.
create schema if not exists payroll_private;
revoke all on schema payroll_private from public, anon, authenticated;

create table public.payroll_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create table public.payroll_runs (
  id uuid primary key default gen_random_uuid(),
  branch text not null check (branch in ('공릉','중계')),
  month date not null check (extract(day from month)=1),
  status text not null default 'draft' check (status in ('draft','confirmed')),
  entries jsonb not null default '[]' check (jsonb_typeof(entries)='array'),
  payments jsonb not null default '[]' check (jsonb_typeof(payments)='array'),
  revision integer not null default 0,
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (branch,month)
);
create index payroll_runs_month_idx on public.payroll_runs(month desc);
create table public.payroll_audit (
  id bigint generated always as identity primary key,
  run_id uuid not null references public.payroll_runs(id),
  revision integer not null,
  actor_id uuid,
  status text not null,
  action text not null,
  before_value jsonb,
  after_value jsonb not null,
  created_at timestamptz not null default now()
);
create index payroll_audit_run_time_idx on public.payroll_audit(run_id,created_at desc);
alter table public.payroll_admins enable row level security;
alter table public.payroll_runs enable row level security;
alter table public.payroll_audit enable row level security;
revoke all on public.payroll_admins,public.payroll_runs,public.payroll_audit from public,anon,authenticated;
grant select on public.payroll_admins to authenticated;
grant select,insert,update on public.payroll_runs to authenticated;
grant select on public.payroll_audit to authenticated;

create policy payroll_membership_self on public.payroll_admins for select to authenticated
  using (user_id=(select auth.uid()));
create policy payroll_admin_read on public.payroll_runs for select to authenticated
  using (exists(select 1 from public.payroll_admins where user_id=(select auth.uid())));
create policy payroll_admin_insert on public.payroll_runs for insert to authenticated
  with check (exists(select 1 from public.payroll_admins where user_id=(select auth.uid())));
create policy payroll_admin_update on public.payroll_runs for update to authenticated
  using (exists(select 1 from public.payroll_admins where user_id=(select auth.uid())))
  with check (exists(select 1 from public.payroll_admins where user_id=(select auth.uid())));
create policy payroll_admin_audit_read on public.payroll_audit for select to authenticated
  using (exists(select 1 from public.payroll_admins where user_id=(select auth.uid())));

create function payroll_private.validate_run() returns trigger
language plpgsql security invoker set search_path='' as $$
declare
  entry jsonb; item jsonb; payment jsonb; normalized jsonb:='[]';
  base numeric; rate numeric; hours numeric; days numeric; total_days numeric;
  gross numeric; withheld numeric; tax_rate numeric; attendance numeric; deduction numeric;
  refund numeric; adjustment numeric; net numeric; item_amount numeric;
  entry_key text; keys text[]:='{}'; payment_ids text[]:='{}';
begin
  if not exists(select 1 from public.payroll_admins where user_id=(select auth.uid())) then
    raise exception '급여 관리자 권한이 필요합니다.' using errcode='42501';
  end if;
  if jsonb_typeof(new.entries)<>'array' or jsonb_array_length(new.entries)>100
     or jsonb_typeof(new.payments)<>'array' or jsonb_array_length(new.payments)>500
     or octet_length(new.entries::text)>2000000 then
    raise exception '급여 항목 개수를 확인해주세요.';
  end if;
  if tg_op='INSERT' then
    if new.status<>'draft' or new.payments<>'[]'::jsonb then raise exception '새 급여대장은 작성 중 상태로 등록해주세요.'; end if;
    new.revision:=0;
  else
    if new.id<>old.id or new.branch<>old.branch or new.month<>old.month or new.created_at<>old.created_at then
      raise exception '급여대장의 지점·귀속월은 변경할 수 없습니다.';
    end if;
    if old.status='confirmed' and new.entries is distinct from old.entries then
      raise exception '확정한 급여는 수정할 수 없습니다. 먼저 확정을 해제해주세요.';
    end if;
    if old.status='confirmed' and new.status='draft' and exists(
      select 1 from jsonb_array_elements(new.payments) p where coalesce((p->>'voided')::boolean,false)=false
    ) then raise exception '지급 기록을 먼저 정정해주세요.'; end if;
    new.revision:=old.revision+1;
  end if;
  if new.status='confirmed' and jsonb_array_length(new.entries)=0 then raise exception '직원을 추가해주세요.'; end if;
  for entry in select value from jsonb_array_elements(new.entries) loop
    if jsonb_typeof(entry)<>'object' then raise exception '직원 급여 형식을 확인해주세요.'; end if;
    entry_key:=entry->>'employee_key';
    if entry_key is null or length(entry_key)>200 or length(trim(entry_key))=0
       or coalesce(length(trim(entry->>'name')),0)=0 or length(entry->>'name')>100
       or entry_key=any(keys) then raise exception '직원 이름 또는 중복 항목을 확인해주세요.'; end if;
    keys:=array_append(keys,entry_key);
    rate:=(entry->>'rate')::numeric;
    if rate is null or rate<0 or rate>10000000000 then raise exception '기본급을 확인해주세요.'; end if;
    base:=rate;
    if entry->>'payType'='hourly' then
      hours:=(entry->>'hours')::numeric;
      if hours is null or hours<0 or hours>1000 then raise exception '근무시간을 확인해주세요.'; end if;
      base:=rate*hours;
    elsif entry->>'payType'='prorated' then
      days:=(entry->>'days')::numeric;total_days:=(entry->>'daysInMonth')::numeric;
      if days is null or total_days is null or total_days<=0 or total_days>31 or days<0 or days>total_days then raise exception '일할계산 일수를 확인해주세요.'; end if;
      base:=rate*days/total_days;
    elsif entry->>'payType' is distinct from 'monthly' then raise exception '급여 방식을 확인해주세요.';
    end if;
    tax_rate:=(entry->>'baseTaxRate')::numeric;
    if tax_rate is null or tax_rate<0 or tax_rate>100 then raise exception '공제율을 확인해주세요.'; end if;
    gross:=base;withheld:=base*tax_rate/100;
    if jsonb_typeof(entry->'items') is distinct from 'array' or jsonb_array_length(entry->'items')>40 then raise exception '수당 항목을 확인해주세요.'; end if;
    for item in select value from jsonb_array_elements(entry->'items') loop
      item_amount:=(item->>'amount')::numeric;tax_rate:=(item->>'taxRate')::numeric;
      if coalesce(length(trim(item->>'label')),0)=0 or length(item->>'label')>200
         or item_amount is null or item_amount<0 or item_amount>10000000000
         or tax_rate is null or tax_rate<0 or tax_rate>100 then raise exception '수당 금액과 공제율을 확인해주세요.'; end if;
      gross:=gross+item_amount;withheld:=withheld+item_amount*tax_rate/100;
    end loop;
    attendance:=(entry->>'attendance')::numeric;deduction:=(entry->>'deduction')::numeric;
    refund:=(entry->>'refund')::numeric;adjustment:=(entry->>'adjustment')::numeric;
    if attendance is null or attendance<0 or deduction is null or deduction<0 or refund is null or adjustment is null then raise exception '차감·공제·정산액을 확인해주세요.'; end if;
    net:=gross-withheld-attendance-deduction+refund+adjustment;
    case entry->>'rounding'
      when 'round' then net:=round(net);
      when 'floor' then net:=floor(net);
      when 'ceil' then net:=ceil(net);
      when 'none' then net:=round(net,6);
      else raise exception '원 단위 처리 방식을 확인해주세요.';
    end case;
    if net<0 or net>10000000000 then raise exception '실지급액을 확인해주세요.'; end if;
    if new.status='confirmed' and (net<>trunc(net) or coalesce((entry->>'reviewed')::boolean,false)=false) then
      raise exception '직원별 계산 내역 검토와 원 단위 처리를 완료해주세요.';
    end if;
    normalized:=normalized||jsonb_build_array(jsonb_set(entry,'{net}',to_jsonb(net)));
  end loop;
  new.entries:=normalized;
  for payment in select value from jsonb_array_elements(new.payments) loop
    if coalesce(length(payment->>'id'),0)=0 or payment->>'id'=any(payment_ids)
       or not coalesce((payment->>'employee_key')=any(keys),false) then raise exception '지급 대상 또는 중복 기록을 확인해주세요.'; end if;
    payment_ids:=array_append(payment_ids,payment->>'id');
    if (payment->>'amount')::numeric is null or (payment->>'amount')::numeric<=0
       or (payment->>'amount')::numeric<>trunc((payment->>'amount')::numeric)
       or (payment->>'date')::date is null or (payment->>'date')::date>(now() at time zone 'Asia/Seoul')::date then
      raise exception '지급액과 지급일을 확인해주세요.';
    end if;
    if new.status<>'confirmed' and coalesce((payment->>'voided')::boolean,false)=false then raise exception '확정한 급여에만 지급을 기록할 수 있습니다.'; end if;
  end loop;
  if exists(
    select 1 from jsonb_array_elements(new.entries) e
    where (select coalesce(sum((p->>'amount')::numeric),0) from jsonb_array_elements(new.payments) p
      where p->>'employee_key'=e->>'employee_key' and coalesce((p->>'voided')::boolean,false)=false)>(e->>'net')::numeric
  ) then raise exception '지급 기록 합계가 실지급액보다 큽니다.'; end if;
  new.updated_by:=(select auth.uid());new.updated_at:=now();
  return new;
end;
$$;
revoke all on function payroll_private.validate_run() from public,anon,authenticated;
create trigger payroll_validate before insert or update on public.payroll_runs
for each row execute function payroll_private.validate_run();

-- Definer is limited to an internal, non-exposed audit trigger. No client can call it.
create function payroll_private.audit_run() returns trigger
language plpgsql security definer set search_path='' as $$
declare label text;
begin
  if not exists(select 1 from public.payroll_admins where user_id=(select auth.uid())) then
    raise exception '급여 관리자 권한이 필요합니다.' using errcode='42501';
  end if;
  if tg_op='INSERT' then label:='급여대장 생성';
  elsif new.status<>old.status then label:='급여 상태 변경';
  elsif new.payments is distinct from old.payments then label:='지급 기록 변경';
  else label:='급여 계산 변경';end if;
  insert into public.payroll_audit(run_id,revision,actor_id,status,action,before_value,after_value)
    values(new.id,new.revision,(select auth.uid()),new.status,label,
      case when tg_op='UPDATE' then to_jsonb(old) else null end,to_jsonb(new));
  return new;
end;
$$;
revoke all on function payroll_private.audit_run() from public,anon,authenticated;
create trigger payroll_audit_change after insert or update on public.payroll_runs
for each row execute function payroll_private.audit_run();
