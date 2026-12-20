(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./leave-core.js'));
  else root.HiringCore=factory(root.LeaveCore);
})(typeof globalThis!=='undefined'?globalThis:this,function(Leave){
  'use strict';
  function prepare(teacher,form,positions,records=[]){
    if(!teacher||teacher.branch!=='potential')throw new Error('Potential 강사만 전환할 수 있습니다. 최신 목록을 확인해주세요.');
    if(!['공릉','중계'].includes(form.branch))throw new Error('근무 지점을 선택해주세요.');
    if(!form.position||!positions.includes(form.position))throw new Error('직급을 선택해주세요.');
    if(Leave.day(form.start)===null)throw new Error('실제 입사일을 입력해주세요.');
    if(!form.openEnded&&(Leave.day(form.end)===null||form.end<form.start))throw new Error('계약 만료일은 입사일 이후로 입력해주세요.');
    const salary=form.salary===''?0:Number(form.salary);
    if(!Number.isSafeInteger(salary)||salary<0||salary>=10000)throw new Error('초봉은 만원 단위 정수로 입력해주세요. 미등록 시 비워둘 수 있습니다.');
    const existing=records.find(t=>String(t.id)!==String(teacher.id)&&t.branch!=='potential'&&t.name.trim()===teacher.name.trim());
    if(existing)throw new Error('같은 이름의 강사가 이미 등록되어 있습니다. 기존 기록을 먼저 확인해주세요.');
    const order=Math.max(-1,...records.filter(t=>t.branch===form.branch).map(t=>Number(t.sort_order)||0))+1;
    // Update only employment fields; identity, contact, memo, and history stay.
    return {branch:form.branch,position:form.position,start_date:form.start,end_date:form.openEnded?null:form.end,
      contract_type:form.openEnded?'indefinite':'fixed',contract_start:form.start,
      work_document_due:null,work_document_stage:null,pay_document_due:null,pay_document_stage:null,
      salary_period_start:null,salary_period_end:null,
      salary,base_salary:salary,current_salary:salary,status:'safe',sort_order:order,
      planned_exit_date:null,planned_exit_reason:null,planned_exit_note:null};
  }
  function defaultEnd(start){
    const day=Leave.day(start);if(day===null)return '';
    const date=new Date(day*86400000);date.setUTCFullYear(date.getUTCFullYear()+1);
    return new Date(date.getTime()-86400000).toISOString().slice(0,10);
  }
  return {prepare,defaultEnd};
});
