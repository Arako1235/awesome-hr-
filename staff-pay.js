const StaffPay=(()=>{
  'use strict';
  const H=StaffHistory,esc=candidateEscape;
  const money=n=>n==null?'—':Number(n).toLocaleString('ko-KR',{maximumFractionDigits:6})+'원';
  const root=()=>document.getElementById('staff-pay-view');
  let generation=0,selected='',year='',only=false,people=[],active=[];
  function reset(){generation++;people=[];selected='';active=[];year='';only=false;if(root())root().replaceChildren();}
  async function load(){
    const ticket=AppAuth.assert(),turn=++generation;
    const view=root();
    view.innerHTML='<p class="sp-empty" role="status">전 기간 급여대장을 조회하는 중…</p>';
    people=[];active=[];
    try{
      const rows=[],asOf=LeaveCore.today().slice(0,7)+'-01';
      for(let start=0;;){
        const result=await sb.from('payroll_runs').select('month,branch,status,entries,payments',{count:'exact'}).lte('month',asOf)
          .order('month',{ascending:false}).order('branch',{ascending:true}).range(start,start+99);
        if(!AppAuth.isCurrent(ticket)||turn!==generation||currentSubPage!=='payhistory')return;
        if(result.error||result.count==null)throw Error();
        rows.push(...result.data);start+=result.data.length;
        if(start>=result.count)break;
        if(!result.data.length)throw Error();
      }
      people=H.catalog([...data.teachers,...data.exited],rows);
      if(!people.length){view.innerHTML='<p class="sp-empty">조회할 직원이 없습니다.</p>';return;}
      if(!selected)selected=people[0].key;
      draw();
    }catch{
      if(turn!==generation||!AppAuth.isCurrent(ticket))return;
      view.innerHTML='<p role="alert" class="sp-empty">급여 내역을 불러오지 못했습니다. <button onclick="StaffPay.load()">다시 시도</button></p>';
    }
  }
  function open(key=''){
    selected=key;year='';only=false;
    document.getElementById('profile-overlay').classList.remove('open');
    go('payhistory');
  }
  function detail(r){
    const c=r.calc,e=r.entry;
    const list=(label,value)=>'<div><dt>'+esc(label)+'</dt><dd>'+esc(value)+'</dd></div>';
    return `<div class="sp-break">
      <div><b>${esc(r.branch)} · ${esc(r.state)}</b> ${!e.reviewed?' · 검토 필요':''}</div>
      <dl>${c?list('기본급',money(c.base))+list('추가 수당',money(c.extra))+list('근태 차감',money(c.attendance))+list('세금·보험',money(c.withheld))+list('환급',money(c.refund))+list('조정',money(c.adjustment))+list('계산 실지급액',money(c.net)):'계산 정보 확인 필요'}</dl>
      ${e.payType==='hourly'?'<p>시급 '+money(e.rate)+' × '+esc(e.hours)+'시간</p>':e.payType==='prorated'?'<p>일할계산 '+esc(e.days)+' / '+esc(e.daysInMonth)+'일</p>':''}
      ${(e.items||[]).length?'<p>수당 내역 · '+e.items.map(x=>esc(x.label)+' '+money(x.amount)).join(' / ')+'</p>':''}
      ${e.note?'<p>메모 · '+esc(e.note)+'</p>':''}
      <p>지급 기록 · ${r.payments.length?r.payments.map(p=>esc(p.date)+' '+money(p.amount)+(p.voided?' (취소)':'')+' '+esc(p.note)).join(' / '):'기록 없음'}</p>
    </div>`;
  }
  function periodRow(period){
    if(!period.rows.length)return '<div class="sp-gap"><span>'+esc(period.month)+'</span><span>자료 없음</span></div>';
    return period.rows.map(r=>`<details class="sp-row"><summary>
      <span>${esc(r.month)}<small>${esc(r.branch)}${period.outside?' · 기간 확인':''}</small></span>
      <span class="sp-wide">${money(r.calc?.base)}</span><span class="sp-wide">${money(r.calc?.extra)}</span>
      <strong>${money(r.calc?.net)}</strong><span>${money(r.paid)}</span>
      <span><i class="sp-badge ${r.confirmed?'ok':''}">${esc(r.state)}</i></span>
    </summary>${detail(r)}</details>`).join('');
  }
  function draw(){
    const person=people.find(p=>p.key===selected);
    const groups=[['직원',p=>p.teacher&&!p.teacher.exitDate],['퇴사',p=>p.teacher?.exitDate],['직원 미연결 · 원본별',p=>p.unlinked]];
    const menu='<label>직원<select id="sp-person">'+groups.map(([label,fn])=>{
      const list=people.filter(fn);
      return list.length?'<optgroup label="'+label+'">'+list.map(p=>'<option value="'+people.indexOf(p)+'" '+(p===person?'selected':'')+'>'+esc(p.name)+' · '+esc(p.branch)+(p.unlinked?' · 미연결':'')+'</option>').join('')+'</optgroup>':'';
    }).join('')+'</select></label>';
    if(!person){root().innerHTML='<p class="sp-empty">해당 직원을 찾지 못했습니다. <button onclick="StaffPay.open()">목록으로</button></p>';return;}
    const periods=H.timeline(person),years=[...new Set(periods.map(p=>p.month.slice(0,4)))];
    if(!years.includes(year))year='';
    active=periods.filter(p=>!year||p.month.startsWith(year));
    const sums=H.totals(active),show=only?active.filter(p=>p.rows.length):active;
    const metric=(label,value,desc)=>'<div><small>'+label+'</small><strong>'+value+'</strong><small>'+desc+'</small></div>';
    const info=person.unlinked?'이름으로만 남은 원본입니다. 직원별 합계에 자동으로 포함하지 않습니다.':
      !person.from?'입사일이 없어 등록된 월만 표시합니다.':person.teacher?.exitDate&&!person.teacher?.sourceTeacherId&&!person.teacher?.historyTeacherId?'과거 퇴사자입니다. 직접 연결한 급여만 포함되므로 미연결 원본도 확인하세요.':'';
    const oneProfile=person.teacher&&people.filter(p=>p.teacher&&p.name===person.name).length===1;
    const rateChanges=oneProfile?(data.salaryHistory[person.name]||[]).filter(e=>e.date&&(!year||e.date.startsWith(year))
      &&(!person.teacher.start||e.date>=person.teacher.start)&&(!person.to||e.date.slice(0,7)<=person.to)
      &&e.date<=LeaveCore.today()).sort((a,b)=>b.date.localeCompare(a.date)):[];
    const rateLabel=e=>String(e.reason||'').includes('[시급]')?money(e.amount>=1000?e.amount:e.amount*10000)+'/시간':fmtSal(e.amount);
    const span=active.length?active.at(-1).month+' ~ '+active[0].month:'등록 기간 없음';
    root().innerHTML=`<div class="sp-controls">${menu}
      <label>조회 기간<select id="sp-year"><option value="">입사 이후 전체</option>${years.map(y=>'<option '+(y===year?'selected':'')+' value="'+y+'">'+y+'년</option>').join('')}</select></label>
      <label><input type="checkbox" id="sp-only" ${only?'checked':''}> 기록 있는 달만</label>
      <button type="button" class="staff-btn" id="sp-export" ${sums.months?'':'disabled'}>엑셀 백업 ↓</button>
    </div>
    <div id="sp-message" role="status">${esc(info)}</div>
    <div class="staff-stats">
      ${metric('급여대장',sums.months+'개월',esc(span))}
      ${metric('확정 실지급액',money(sums.net),'작성 중 '+sums.drafts+'건 제외')}
      ${metric('지급 기록 합계',money(sums.paid),'취소 기록 제외')}
      ${metric('자료 없는 달',sums.missing+'개월','미지급 여부는 별도 확인')}
    </div>
    <p class="sp-note">귀속월을 누르면 계산 근거와 지급일이 열립니다. ‘—’는 기록이 없다는 뜻입니다.</p>
    <div class="sp-table">
      <div class="sp-thead"><span>귀속월</span><span class="sp-wide">기본급</span><span class="sp-wide">수당</span><span>계산 실지급액</span><span>지급 기록</span><span>상태</span></div>
      ${years.filter(y=>!year||year===y).map(y=>{
        const set=show.filter(x=>x.month.startsWith(y));
        if(!set.length)return '';
        const stats=H.totals(set);
        return '<details class="sp-year" '+(year||stats.months?'open':'')+'><summary>'+y+'년 <small>기록 '+stats.months+'개월'+(!only&&stats.missing?' · 자료 없음 '+stats.missing+'개월':'')+'</small></summary>'+set.map(periodRow).join('')+'</details>';
      }).join('')||'<p class="sp-empty">선택한 기간의 급여 내역이 없습니다.</p>'}
    </div>
    ${rateChanges.length?'<details class="sp-rates"><summary>약정 급여 변경 이력 · '+rateChanges.length+'건</summary><p>월별 지급 기록과 별개입니다.</p>'+rateChanges.map(e=>'<div>'+esc(e.date)+'　'+esc(rateLabel(e))+'　'+esc(e.reason)+'</div>').join('')+'</details>':''}`;
    document.getElementById('sp-person').onchange=e=>{selected=people[Number(e.target.value)].key;year='';draw();};
    document.getElementById('sp-year').onchange=e=>{year=e.target.value;draw();};
    document.getElementById('sp-only').onchange=e=>{only=e.target.checked;draw();};
    document.getElementById('sp-export').onclick=async ev=>{
      const button=ev.currentTarget,turn=generation,who=selected,period=year;
      button.disabled=true;
      try{
        const ticket=AppAuth.assert(),X=await PayrollApp.xlsx();
        if(!AppAuth.isCurrent(ticket)||!button.isConnected||currentSubPage!=='payhistory'||generation!==turn||who!==selected||period!==year)return;
        const wb=X.utils.book_new();
        for(const [title,rows] of H.sheets(show,person.name)){
          const sheet=X.utils.aoa_to_sheet(rows);
          sheet['!cols']=rows[0].map(()=>({wch:19}));
          X.utils.book_append_sheet(wb,sheet,title);
        }
        X.writeFile(wb,('급여_'+person.name+'_'+(year||'전기간')+'.xlsx').replace(/[\\/:*?"<>|]/g,'_'));
      }catch{const n=document.getElementById('sp-message');if(n)n.textContent='백업 파일 생성에 실패했습니다. 연결을 확인해주세요.';}
      finally{button.disabled=false;}
    };
  }
  return {load,open,reset};
})();
