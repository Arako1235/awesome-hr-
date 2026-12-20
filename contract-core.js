(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./leave-core.js'));
  else root.ContractCore=factory(root.LeaveCore);
})(typeof globalThis!=='undefined'?globalThis:this,function(Leave){
  'use strict';
  const stages={planned:'협의 예정',agreed:'협의 완료',drafted:'작성 완료',signed:'서명 완료'};
  const columns=['contract_type','contract_start','end_date','work_document_due','work_document_stage',
    'salary_period_start','salary_period_end','pay_document_due','pay_document_stage'];
  function fromRow(row){
    return Object.fromEntries(columns.map(k=>[k,row[k]??null]));
  }
  function typeLabel(c){
    return c.contract_type==='indefinite'?'무기계약':c.contract_type==='fixed'?'기간제':'형태 미등록';
  }
  // The documents being prepared belong to the next term. Dates describe the
  // current term. An explicit preparation date takes priority for reminders.
  function documents(teacher,asOf=Leave.today()){
    const c=teacher.contract||{}, day=Leave.day(asOf);
    if(teacher.branch==='potential'||teacher.exitDate||teacher.start>asOf||day===null)return [];
    const list=[];
    function add(kind,end,planned,stage){
      if(Leave.day(end)===null)return;
      const due=planned||end;
      if(Leave.day(due)===null)return;
      const label=kind==='work'?'근로계약':'연봉계약';
      list.push({teacher,kind,label,end,due,planned:!!planned,stage:stage||null,
        status:stages[stage]||'미등록',days:Leave.day(due)-day});
    }
    if(c.contract_type!=='indefinite')add('work',c.end_date||teacher.end,c.work_document_due,c.work_document_stage);
    add('pay',c.salary_period_end,c.pay_document_due,c.pay_document_stage);
    return list;
  }
  function schedule(teachers,asOf=Leave.today()){
    const all=teachers.flatMap(t=>documents(t,asOf)).sort((a,b)=>a.days-b.days);
    const pending=all.filter(e=>e.stage!=='signed');
    return {all,pending,soon:pending.filter(e=>e.days>=0&&e.days<=30),
      past:pending.filter(e=>e.days<0),signed:all.filter(e=>e.stage==='signed')};
  }
  function countdown(days){
    return days<0?'D+'+(-days):days===0?'오늘':'D-'+days;
  }
  function validate(input){
    const c=fromRow(input);
    if(!['fixed','indefinite'].includes(c.contract_type))throw Error('근로계약 형태를 선택해주세요.');
    if(c.contract_type==='indefinite'){
      c.end_date=null;c.work_document_due=null;c.work_document_stage=null;
    }else if(!c.end_date)throw Error('기간제 근로계약 종료일을 입력해주세요.');
    for(const [key,value] of Object.entries(c)){
      if(value===null||key==='contract_type')continue;
      if(key.endsWith('_stage')){
        if(!Object.hasOwn(stages,value))throw Error('진행 상태를 확인해주세요.');
      }else if(Leave.day(value)===null)throw Error('계약 날짜를 확인해주세요.');
    }
    if(c.contract_start&&c.end_date&&c.contract_start>c.end_date)throw Error('근로계약 시작일과 종료일 순서를 확인해주세요.');
    if(!!c.salary_period_start!==!!c.salary_period_end)throw Error('연봉 적용 시작일과 종료일을 모두 입력해주세요.');
    if(c.salary_period_start&&c.salary_period_start>c.salary_period_end)throw Error('연봉 적용 시작일과 종료일 순서를 확인해주세요.');
    if(!c.salary_period_end&&(c.pay_document_stage||c.pay_document_due))throw Error('연봉계약 일정을 관리하려면 연봉 적용 기간을 입력해주세요.');
    return c;
  }
  // Compare each previously loaded contract field so that a stale profile
  // cannot overwrite changes made in a different session.
  async function update(client,t,input){
    const patch=validate(input),previous=fromRow(t.contract);
    if(patch.end_date&&t.start&&patch.end_date<t.start)throw Error('근로계약 종료일은 입사일보다 빠를 수 없습니다.');
    let query=client.from('teachers').update(patch).eq('id',t.id).eq('branch',t.branch);
    for(const [key,value] of Object.entries(previous)){
      query=value===null?query.is(key,null):query.eq(key,value);
    }
    const result=await query.select('id,'+columns.join(',')).maybeSingle();
    if(result.error)throw Error('계약 정보를 저장하지 못했습니다. 연결과 권한을 확인해주세요.');
    if(!result.data||String(result.data.id)!==String(t.id))throw Error('다른 곳에서 정보가 변경됐어요. 새로고침 후 다시 확인해주세요.');
    return fromRow(result.data);
  }
  return {columns,stages,fromRow,typeLabel,documents,schedule,countdown,validate,update};
});
