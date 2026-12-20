// Salary agreements and payment transactions are separate records.
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./payroll-core.js'),require('./leave-core.js'));
  else root.StaffHistory=factory(root.HRPayroll,root.LeaveCore);
})(typeof globalThis!=='undefined'?globalThis:this,function(P,L){
  'use strict';
  const month=v=>String(v||'').slice(0,7);
  function identity(t){
    const id=t.sourceTeacherId??t.historyTeacherId??(t.exitDate?null:t.id);
    return id!=null?'teacher:'+id:'archived:'+t.id;
  }
  function rowKey(branch,entry){
    const key=String(entry.employee_key);
    return /^(teacher|archived):\d+$/.test(key)?key:JSON.stringify([branch,key,entry.name]);
  }
  function eligible(people,branch,period){
    const m=month(period);
    return people.filter(t=>t.branch===branch&&t.branch!=='potential'&&(!t.start||month(t.start)<=m)&&
      (!(t.plannedExitDate||t.exitDate)||month(t.plannedExitDate||t.exitDate)>=m));
  }
  function catalog(people,runs){
    const index=new Map();
    for(const t of people)if(t.branch!=='potential'){
      const key=identity(t);
      index.set(key,{key,teacher:t,name:t.name,branch:t.branch,from:month(t.start),to:month(t.plannedExitDate||t.exitDate),rows:[]});
    }
    for(const run of runs){
      for(const entry of run.entries){
        const k=entry.employee_key;
        // Legacy unlinked records never merge into a profile by name.
        const key=rowKey(run.branch,entry);
        if(!index.has(key))index.set(key,{key,name:entry.name,branch:run.branch,from:'',to:'',rows:[],unlinked:true});
        const person=index.get(key),payments=(run.payments||[]).filter(p=>p.employee_key===k);
        let calc=null;
        try{calc=P.calculate(entry);}catch{}
        const valid=payments.filter(p=>!p.voided);
        const paid=valid.length?valid.reduce((a,p)=>a+Number(p.amount),0):null;
        const confirmed=run.status==='confirmed';
        const state=!calc?'계산 확인':!confirmed?'작성 중':paid===null?'확정':paid===calc.net?'지급 완료':paid<calc.net?'일부 지급':'금액 확인';
        person.rows.push({entry,branch:run.branch,month:month(run.month),payments,paid,calc,confirmed,state});
      }
    }
    return [...index.values()].map(p=>({...p,rows:p.rows.sort((a,b)=>b.month.localeCompare(a.month)||a.branch.localeCompare(b.branch))}));
  }
  function timeline(person,asOf=L.today()){
    const limit=month(asOf),byMonth=new Map();
    for(const r of person.rows){
      if(r.month>limit)continue;
      if(!byMonth.has(r.month))byMonth.set(r.month,[]);
      byMonth.get(r.month).push(r);
    }
    const valid=v=>/^(19|20)\d\d-(0[1-9]|1[0-2])$/.test(v);
    const begin=valid(person.from)?person.from:'';
    const finish=valid(person.to)&&person.to<limit?person.to:limit;
    if(begin&&begin<=finish){
      const d=new Date(begin+'-01T00:00:00Z');
      for(let cursor=begin;cursor<=finish;cursor=d.toISOString().slice(0,7)){
        if(!byMonth.has(cursor))byMonth.set(cursor,[]);
        d.setUTCMonth(d.getUTCMonth()+1);
      }
    }
    return [...byMonth.entries()].sort(([a],[b])=>b.localeCompare(a)).map(([value,rows])=>({
      month:value,rows,outside:!!((begin&&value<begin)||value>finish)
    }));
  }
  function totals(periods){
    const rows=periods.flatMap(p=>p.rows);
    const total=values=>values.length?values.reduce((sum,x)=>sum+x,0):null;
    return {
      months:periods.filter(p=>p.rows.length).length,
      missing:periods.filter(p=>!p.rows.length).length,
      drafts:rows.filter(r=>!r.confirmed).length,
      net:total(rows.filter(r=>r.confirmed&&r.calc).map(r=>r.calc.net)),
      paid:total(rows.filter(r=>r.paid!=null).map(r=>r.paid))
    };
  }
  function sheets(periods,name){
    const main=[['직원','귀속월','캠퍼스','상태','기본급','수당','근태 차감','세금·보험','환급','조정','계산 실지급액','지급 기록 합계','검토','메모']];
    const payments=[['직원','귀속월','캠퍼스','지급일','지급액','상태','메모']];
    const extras=[['직원','귀속월','캠퍼스','항목','금액','별도 공제율(%)']];
    for(const {month,rows,outside} of periods){
      if(!rows.length)main.push([name,month,'','자료 없음']);
      for(const {branch,entry:e,payments:items,calc:c,state,paid} of rows){
        main.push([name,month,branch,state,c?.base,c?.extra,c?.attendance,c?.withheld,c?.refund,c?.adjustment,c?.net,paid,
          outside?'재직 기간 확인':e.reviewed?'검토함':'검토 필요',e.note||'']);
        for(const p of items)payments.push([name,month,branch,p.date,p.amount,p.voided?'취소':'유효',p.note||'']);
        for(const item of e.items||[])extras.push([name,month,branch,item.label,item.amount,item.taxRate]);
      }
    }
    return [['월별 급여',main],['지급 기록',payments],['수당 상세',extras]];
  }
  return {identity,rowKey,eligible,catalog,timeline,totals,sheets};
});
