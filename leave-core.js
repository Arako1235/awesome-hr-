(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory();
  else root.LeaveCore=factory();
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const DAY=86400000;
  function today(now=new Date()){
    const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
    const get=type=>parts.find(part=>part.type===type).value;
    return `${get('year')}-${get('month')}-${get('day')}`;
  }
  function day(value){
    if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;
    const [y,m,d]=value.split('-').map(Number),date=new Date(Date.UTC(y,m-1,d));
    return date.getUTCFullYear()===y&&date.getUTCMonth()===m-1&&date.getUTCDate()===d?date.getTime()/DAY:null;
  }
  function iso(value){return new Date(value*DAY).toISOString().slice(0,10);}
  // Calendar periods stay anchored to the hire date. If that date does not
  // exist in a target month, the completed period ends on its last day.
  function anniversary(start,months){
    const date=new Date(day(start)*DAY),m=date.getUTCMonth()+months,y=date.getUTCFullYear();
    const first=new Date(Date.UTC(y,m,1)),last=new Date(Date.UTC(y,m+1,0)).getUTCDate();
    return Date.UTC(first.getUTCFullYear(),first.getUTCMonth(),date.getUTCDate()<=last?date.getUTCDate():last+1)/DAY;
  }
  function annualDays(years){return Math.min(25,15+Math.floor((years-1)/2));}
  function policy(branch){return branch==='공릉'?'법정 연차':branch==='중계'?'복지 휴가':null;}
  function accruedEntitlement(teacher,asOf=today()){
    const start=teacher?.start??teacher?.start_date,begin=day(start),at=day(asOf),label=policy(teacher?.branch);
    if(begin===null||at===null||!label)return {status:'review',quota:null,policy:label,reason:'입사일·지점 확인 필요'};
    if(at<begin)return {status:'pending',quota:0,policy:label,start,periodStart:start,periodEnd:iso(anniversary(start,12)-1),nextDate:iso(anniversary(start,1)),nextQuota:1,years:0};
    const firstYear=anniversary(start,12);
    if(at<firstYear){
      let months=0;
      while(months<11&&anniversary(start,months+1)<=at)months++;
      return {status:'monthly',quota:months,policy:label,start,periodStart:start,periodEnd:iso(firstYear-1),years:0,
        nextDate:iso(months<11?anniversary(start,months+1):firstYear),nextQuota:months<11?months+1:15};
    }
    let years=Number(asOf.slice(0,4))-Number(start.slice(0,4));
    if(anniversary(start,years*12)>at)years--;
    const next=anniversary(start,(years+1)*12);
    return {status:'annual',quota:annualDays(years),policy:label,start,years,
      periodStart:iso(anniversary(start,years*12)),periodEnd:iso(next-1),nextDate:iso(next),nextQuota:annualDays(years+1)};
  }
  function entitlement(teacher,asOf=today()){
    const last=teacher?.plannedExitDate??teacher?.planned_exit_date;
    if(!last)return accruedEntitlement(teacher,asOf);
    const start=teacher?.start??teacher?.start_date;
    if(day(last)===null||day(start)===null||last<start)return {status:'review',quota:null,reason:'퇴사 예정일 확인 필요'};
    const capped=asOf>last?last:asOf,ent=accruedEntitlement(teacher,capped);
    if(ent.status==='review')return ent;
    const next=ent.nextDate&&ent.nextDate<=last;
    return {...ent,calculatedAsOf:capped,plannedExitDate:last,ended:asOf>last,
      periodEnd:ent.periodEnd>last?last:ent.periodEnd,nextDate:next?ent.nextDate:null,nextQuota:next?ent.nextQuota:null};
  }
  function inPeriod(record,ent){
    const date=record?.date??record?.leave_date;
    return day(date)!==null&&ent.periodStart&&date>=ent.periodStart&&date<=ent.periodEnd;
  }
  function summary(teacher,records=[],asOf=today()){
    const ent=entitlement(teacher,asOf);
    if(ent.status==='review')return {...ent,used:0,remaining:null};
    const used=records.filter(record=>(record.teacher??record.teacher_name)===teacher.name&&inPeriod(record,ent))
      .reduce((sum,record)=>{const days=Number(record.days);return sum+(Number.isFinite(days)&&days>0?days:0);},0);
    return {...ent,used,remaining:ent.quota-used};
  }
  return {today,day,entitlement,inPeriod,summary};
});
