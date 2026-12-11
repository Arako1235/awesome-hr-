(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./leave-core.js'));
  else root.EmploymentCore=factory(root.LeaveCore);
})(typeof globalThis!=='undefined'?globalThis:this,function(Leave){
  'use strict';
  function lastDay(t){return t?.plannedExitDate??t?.planned_exit_date??null;}
  function validate(t,date){
    if(!t||t.branch==='potential')return '재직 강사를 선택해주세요.';
    if(Leave.day(date)===null)return '마지막 재직일을 올바르게 입력해주세요.';
    const start=t.start??t.start_date;
    if(Leave.day(start)===null)return '입사일을 먼저 확인해주세요.';
    if(date<start)return '마지막 재직일은 입사일보다 빠를 수 없습니다.';
    return null;
  }
  function nextDay(date){return new Date((Leave.day(date)+1)*86400000).toISOString().slice(0,10);}
  function isEnded(t,asOf=Leave.today()){
    const date=lastDay(t);
    return !!date&&!validate(t,date)&&date<asOf;
  }
  function months(start,end){
    const [sy,sm,sd]=start.split('-').map(Number),[ey,em,ed]=end.split('-').map(Number);
    return Math.max(0,(ey-sy)*12+em-sm-(ed<sd?1:0));
  }
  // Classification is derived from the stored plan, even if no browser was
  // open on the transition date. Source IDs and all payroll/history remain.
  function project(records,archived=[],asOf=Leave.today()){
    const teachers=[],exited=[...archived];
    for(const t of records){
      if(!isEnded(t,asOf)){teachers.push(t);continue;}
      const date=lastDay(t),exitDate=nextDay(date);
      exited.push({...t,id:'planned-'+t.id,sourceTeacherId:t.id,exitDate,
        months:months(t.start,exitDate),reason:t.plannedExitReason||'계약 만료 후 미갱신',
        retro:'',rehire:null,last:null});
    }
    return {teachers,exited};
  }
  function storage(t,active){
    return t.sourceTeacherId?{table:'teachers',id:t.sourceTeacherId}:{table:active?'teachers':'exited_teachers',id:t.id};
  }
  function forPayroll(records,month){
    return records.filter(t=>t.branch!=='potential'&&(!t.start||Leave.day(t.start)===null||t.start.slice(0,7)<=month)&&(!lastDay(t)||validate(t,lastDay(t))||month<=lastDay(t).slice(0,7)));
  }
  return {lastDay,validate,nextDay,isEnded,project,storage,forPayroll};
});
