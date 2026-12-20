# 근로계약과 연봉계약 일정

운영 Supabase에 기록된 변경은 `20261220114548_separate_employment_and_salary_document_schedules`이다.
새 환경에서는 기존 `public.teachers`와 HR 접근 정책을 먼저 준비한다. 다음은 적용된 스키마의 참조본이다.

```sql
alter table public.teachers
  add column contract_type text check (contract_type in ('fixed','indefinite')),
  add column contract_start date,
  add column salary_period_start date,
  add column salary_period_end date,
  add column work_document_due date,
  add column pay_document_due date,
  add column work_document_stage text check (work_document_stage in ('planned','agreed','drafted','signed')),
  add column pay_document_stage text check (pay_document_stage in ('planned','agreed','drafted','signed')),
  add constraint teachers_contract_type_end check (
    contract_type is null or (contract_type='fixed' and end_date is not null)
    or (contract_type='indefinite' and end_date is null and work_document_due is null and work_document_stage is null)
  ),
  add constraint teachers_contract_dates check (contract_start is null or end_date is null or contract_start<=end_date),
  add constraint teachers_salary_dates check (
    (salary_period_start is null and salary_period_end is null and pay_document_due is null and pay_document_stage is null)
    or (salary_period_start is not null and salary_period_end is not null and salary_period_start<=salary_period_end)
  );
comment on column public.teachers.contract_start is 'Start of the current agreement. Separate from hire date and service history.';
comment on column public.teachers.work_document_stage is 'Next employment agreement preparation status for the current period end.';
comment on column public.teachers.pay_document_stage is 'Next pay agreement preparation status for the current salary period end.';
notify pgrst, 'reload schema';
```

- `start_date`는 입사일, `contract_start`는 현재 근로계약의 시작일이다. 근속 기간은 기존 기준을 유지한다.
- `contract_type`은 기간제 `fixed`, 무기계약 `indefinite`, 미등록 `null`로 구분한다. 무기계약에는 근로계약 종료일을 저장하지 않는다.
- 계약서별로 다음 서류의 진행 상태를 저장한다. `planned`, `agreed`, `drafted`, `signed` 순서이고 모르는 값은 비워 둔다.
- 다음 서류 작성 예정일이 없으면 해당 기간 종료일을 기준으로 일정을 표시한다. 계약 기간 변경과 급여액 변경은 각각 별도로 처리한다.
- 기존 자료의 날짜 의미는 원본 계약서를 확인한 뒤 배포 환경에서만 정리한다. 직원별 자료는 저장소에 넣지 않는다.
