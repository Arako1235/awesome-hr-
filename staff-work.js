(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./leave-core.js'),require('./payroll-core.js'));
  else root.StaffWork=factory(root.LeaveCore,root.HRPayroll);
})(typeof globalThis!=='undefined'?globalThis:this,function(L,P){
  'use strict';
  const time=m=>m==null?'—':String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
  const length=m=>m==null?'—':Math.floor(m/60)+'시간'+(m%60?' '+m%60+'분':'');
  function minutes(v,end){
    if(v===''||v==='-'||v==='미기록')return null;
    if(end&&v==='24:00')return 1440;
    const match=v.match(/^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/);
    if(!match)throw Error('시각은 09:30처럼 분 단위로 입력해주세요.');
    return Number(match[1])*60+Number(match[2]);
  }
  function prepare({text,source,kind,month,teachers,records,asOf=L.today()}){
    if(!['external','plan'].includes(kind)||!source.trim()||source.trim().length>100)throw Error('기록 구분과 출처를 확인해주세요.');
    const lines=text.split(/\r?\n/),warnings=[],preview=[],seen=new Set();
    if(lines.length>1001)throw Error('한 번에 1,000줄까지 대조할 수 있습니다.');
    const headers=[['직원','성명','이름','강사','직원명','사원명','사용자명','근무자명','근무자'],
      ['날짜','근무일','근무일자','일자','근태일자','근무날짜','출근일'],
      ['출근','출근시각','출근시간','출근시각(시분)','시작','시작시간','근무시작','출근예정시간'],
      ['퇴근','퇴근시각','퇴근시간','종료','종료시간','근무종료','퇴근예정시간'],
      ['휴게','휴게분','휴게시간','휴게시간(분)','휴게(분)','휴식시간(분)']];
    let first=true,order=null,width=0;
    for(const [idx,line] of lines.entries()){
      if(!line.trim())continue;
      try{
        const cells=line.split(line.includes('\t')?'\t':',').map(v=>v.trim().replace(/^"(.*)"$/,'$1'));
        if(first){
          first=false;
          const names=cells.map(s=>s.replace(/\s+/g,''));
          const columns=headers.map(list=>names.flatMap((s,i)=>list.includes(s)?[i]:[]));
          if(columns.some(col=>col.length)){
            if(columns.slice(0,4).some(col=>col.length!==1)||columns[4].length>1)
              return {preview:[],warnings:[(idx+1)+'행 · 열 제목은 이름, 날짜, 출근, 퇴근, 휴게분을 사용해주세요.']};
            order=columns.map(col=>col[0]);width=cells.length;continue;
          }
        }
        if(order?cells.length!==width:cells.length<4||cells.length>5)throw Error('이름, 날짜, 출근, 퇴근, 휴게 분 순서와 열 개수를 확인해주세요.');
        const [name,raw,start,end,rest='']=order?order.map(i=>cells[i]):cells;
        const date=raw.replace(/^(\d{4})[.\/-]\s*(\d{1,2})[.\/-]\s*(\d{1,2})\.?$/,(_,y,m,d)=>y+'-'+m.padStart(2,'0')+'-'+d.padStart(2,'0'));
        if(L.day(date)===null||date.slice(0,7)!==month)throw Error('선택한 월의 날짜인지 확인해주세요.');
        if(kind==='external'&&date>asOf)throw Error('미래 날짜는 출퇴근 기록으로 저장할 수 없습니다.');
        const normalized=P.key(name);
        const matches=teachers.filter(t=>t.branch!=='potential'&&P.aliases(t.name).includes(normalized));
        if(!normalized||matches.length!==1)throw Error('한 명으로 확인되지 않습니다. 등록된 전체 이름과 캠퍼스를 확인해주세요.');
        const t=matches[0];
        if((t.start&&t.start>date)||(t.plannedExitDate&&date>t.plannedExitDate))throw Error('재직 기간을 확인해주세요.');
        const begin=minutes(start,false),finish=minutes(end,true);
        if((begin==null&&finish==null)||(kind==='plan'&&(begin==null||finish==null)))throw Error('근무 시각이 비어 있습니다.');
        if(rest&&!/^\d{1,4}$/.test(rest))throw Error('휴게는 분 단위 정수입니다.');
        const pause=rest===''?null:Number(rest);
        if(pause>1439||(begin!=null&&finish!=null&&(finish<=begin||pause>finish-begin)))throw Error('출퇴근 순서와 휴게시간을 확인해주세요.');
        const key=t.id+'@'+date;
        if(seen.has(key))throw Error('같은 직원의 같은 날짜가 두 번 있습니다. 중복을 확인해주세요.');
        seen.add(key);
        const old=records.find(r=>r.teacher_id===t.id&&r.work_day===date&&r.kind===kind);
        const row={teacher_id:t.id,work_day:date,kind,start_min:begin,end_min:finish,break_min:pause,source:source.trim(),revision:(old?.revision||0)+1};
        const same=old&&!old.withdrawn&&['start_min','end_min','break_min'].every(k=>old[k]===row[k]);
        preview.push({name:t.name,branch:t.branch,row,old,action:same?'동일':old&&!old.withdrawn?'정정':'신규'});
      }catch(error){warnings.push((idx+1)+'행 · '+error.message);}
    }
    if(!warnings.length&&!preview.length)throw Error('대조할 행을 입력해주세요.');
    return {preview,warnings};
  }
  function compare(t,records,leaves,month,asOf=L.today()){
    const days=new Map();
    const get=d=>{if(!days.has(d))days.set(d,{date:d,leave:0});return days.get(d);};
    const id=t.sourceTeacherId??t.historyTeacherId??t.id;
    for(const r of records)if(r.teacher_id===id&&!r.withdrawn&&r.work_day.slice(0,7)===month)get(r.work_day)[r.kind]=r;
    for(const v of leaves)if(v.teacher===t.name&&v.date?.slice(0,7)===month)get(v.date).leave+=Number(v.days);
    const list=[...days.values()].sort((a,b)=>b.date.localeCompare(a.date));
    for(const v of list){
      const a=v.external,p=v.plan;
      v.minutes=a&&[a.start_min,a.end_min,a.break_min].every(Number.isInteger)?a.end_min-a.start_min-a.break_min:null;
      const issues=[];
      if(a){
        if(a.start_min==null)issues.push('출근 누락');
        if(a.end_min==null)issues.push(v.date===asOf?'퇴근 미기록':'퇴근 누락');
        if(a.break_min==null)issues.push('휴게 미확인');
        if(v.leave>=1)issues.push('연차일 출근');
        if(!p)issues.push('근무표 없음');
        if(p&&(a.start_min!==p.start_min||a.end_min!==p.end_min))issues.push('시각 차이');
        if(p&&p.break_min!=null&&a.break_min!=null&&a.break_min!==p.break_min)issues.push('휴게 차이');
      }else if(p&&v.date<asOf&&v.leave<1)issues.push('출퇴근 미기록');
      v.check=issues.length>0;
      v.status=issues.join(' · ')||(a?(v.leave>0?'일치 · 부분 연차':'일치'):v.leave>=1?'연차':v.leave>0?'부분 연차':'예정');
    }
    const known=list.filter(d=>d.minutes!=null);
    return {list,days:list.filter(d=>d.external).length,issues:list.filter(d=>d.check).length,
      minutes:known.length?known.reduce((s,d)=>s+d.minutes,0):null,known:known.length};
  }
  return {time,length,prepare,compare};
});
