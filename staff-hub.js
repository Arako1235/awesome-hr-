const StaffHub=(()=>{
  'use strict';
  const W=StaffWork,H=StaffHistory,E=candidateEscape,L=LeaveCore;
  const root=()=>document.getElementById('staff-hub');
  let month='',campus='',selected=null,section='work',rev=0,work=[],runs=[],people=[],msg='',loading=false;
  function reset(){rev++;month='';campus='';selected=null;work=[];runs=[];people=[];msg='';loading=false;if(root())root().replaceChildren();}
  const dateText=v=>v?String(v).replaceAll('-','.').slice(2):'—';
  const cash=n=>n==null?'—':Number(n).toLocaleString('ko-KR',{maximumFractionDigits:6})+'원';
  const span=r=>r&&!r.withdrawn?W.time(r.start_min)+'–'+W.time(r.end_min):'—';
  const get=id=>document.getElementById(id);
  const button=(label,action,cls='staff-btn')=>'<button type="button" class="'+cls+'" onclick="'+action+'">'+label+'</button>';
  const empty=text=>'<p class="sp-empty">'+E(text)+'</p>';
  function open(id=null,pane='work'){
    month=L.today().slice(0,7);campus='';selected=id;section=pane;
    get('profile-overlay').classList.remove('open');go('team');
  }
  async function load(){
    const ticket=AppAuth.assert(),n=++rev;
    month=month||L.today().slice(0,7);
    const from=month+'-01',last=new Date(Date.UTC(+month.slice(0,4),+month.slice(5),0)).toISOString().slice(0,10);
    root().innerHTML=empty('직원 현황을 불러오는 중…');
    loading=true;
    try{
      const [a,p]=await Promise.all([
        sb.from('hr_work_latest').select('*',{count:'exact'}).gte('work_day',from).lte('work_day',last).order('work_day'),
        sb.from('payroll_runs').select('month,branch,status,entries,payments').eq('month',from)
      ]);
      if(!AppAuth.isCurrent(ticket)||n!==rev||currentSubPage!=='team')return;
      work=a.error||a.count!==a.data?.length?null:a.data;
      runs=p.error?null:p.data;
      const through=last>L.today()?L.today():last;
      const list=data.teacherRecords.filter(t=>t.branch!=='potential'&&(!t.start||t.start<=through)&&(!t.plannedExitDate||t.plannedExitDate>=from));
      const archive=H.catalog(list,runs||[]);
      people=list.map(t=>{
        const rows=archive.find(p=>p.key===H.identity(t))?.rows||[];
        const end=t.plannedExitDate&&t.plannedExitDate<through?t.plannedExitDate:through;
        const related=arr=>arr.filter(r=>r.teacher===t.name&&r.date<=end&&(!t.start||r.date>=t.start)).sort((a,b)=>b.date.localeCompare(a.date));
        const interviews=related(data.interviews),reviews=related(data.checkins);
        return {t,rows,interviews,reviews,promises:interviews.filter(i=>i.promise?.trim()&&!i.promiseDone),
          leave:L.summary(t,data.leaves,end),asOf:end,work:W.compare(t,work||[],data.leaves,month)};
      });
      if(selected!=null&&!people.some(p=>p.t.id===selected))selected=null;
      loading=false;draw();
    }catch{
      if(n===rev&&AppAuth.isCurrent(ticket)){loading=false;root().innerHTML=empty('현황을 불러올 수 없습니다.')+button('다시 시도','StaffHub.load()');}
    }
  }
  function line(p){
    const {t,rows,interviews,promises,leave}=p;
    const w=p.work,net=rows.length&&rows.every(r=>r.calc)?rows.reduce((s,r)=>s+r.calc.net,0):null;
    const payLabel=!runs?'조회 오류':rows.length?[...new Set(rows.map(r=>r.state))].join(' · '):'자료 없음';
    const tile=(part,title,primary,secondary='',cls='')=>`<button type="button" class="hub-cell ${cls}" data-caption="${title}" onclick="StaffHub.pick(${t.id},'${part}')"><b>${primary}</b>${secondary?'<small>'+secondary+'</small>':''}</button>`;
    return `<div class="hub-line ${selected===t.id?'chosen':''}">
      ${tile('info','직원',E(t.name),E(t.branch)+' · '+E(t.position||'강사'),'hub-person')}
      ${tile('work','출퇴근',work?(w.days?w.days+'일':'미등록'):'조회 오류',work&&(w.issues?'확인 '+w.issues+'일':w.days?'대조 완료':''),w.issues?'needs':'')}
      ${tile('work','근무시간',work?W.length(w.minutes):'—',w.days&&w.known<w.days?w.known+'일만 합산':'')}
      ${tile('leave','잔여 연차',leave.remaining==null?'미확인':leave.remaining+'일',leave.remaining!=null?'사용·예정 '+leave.used+'일':'')}
      ${tile('talk','최근 면담',dateText(interviews[0]?.date),promises.length?'미이행 '+promises.length+'건':interviews.length+'건',promises.length?'needs':'')}
      ${tile('risk','위험도','<span class="badge b-'+sc(t)+'">'+scL(t)+'</span>',p.reviews[0]?.score!=null?'만족도 '+E(p.reviews[0].score)+'/10':'')}
      ${tile('pay','계산 실지급액',cash(net),payLabel,'hub-pay')}
    </div>`;
  }
  function draw(){
    const list=people.filter(p=>!campus||p.t.branch===campus);
    const metric=(title,value,sub)=>'<div><small>'+title+'</small><strong>'+value+'</strong><small>'+sub+'</small></div>';
    const sum=fn=>list.reduce((a,p)=>a+fn(p),0);
    const acts=list.filter(p=>p.t.id===selected);
    root().innerHTML=`<div class="hub-tools">
      <label>근무월<input type="month" id="hub-period" min="1900-01" max="${L.today().slice(0,7)}" value="${month}"></label>
      <div class="hub-switch">${['','공릉','중계'].map(c=>`<button type="button" data-campus="${c}" aria-pressed="${campus===c}">${c||'전체'}</button>`).join('')}</div>
      ${button('직원별 급여','StaffPay.open()')}
      ${work?button('근무표·출퇴근 대조','StaffHub.compare()','staff-btn primary'):button('다시 시도','StaffHub.load()')}
    </div>
    ${msg?'<p class="hub-msg" role="status">'+E(msg)+'</p>':''}
    ${!work||!runs?'<p role="alert">일부 자료 조회에 실패했습니다. '+button('다시 시도','StaffHub.load()')+'</p>':''}
    <div class="staff-stats">
      ${metric('해당 월 재직',list.length+'명',work?'출퇴근 기록 '+sum(p=>p.work.days>0?1:0)+'명':'근무자료 조회 오류')}
      ${metric('근무 확인 필요',work?sum(p=>p.work.issues)+'건':'—','직원별 날짜 기준')}
      ${metric('미이행 약속',sum(p=>p.promises.length)+'건','선택 월말까지 면담 기준')}
      ${metric('현재 주의·위험',sum(p=>sc(p.t)!=='safe'?1:0)+'명','등록된 상태 기준')}
    </div>
    <p class="sp-note">항목을 누르면 직원별 내역이 열립니다. 근무시간은 휴게시간이 확인된 날만 합산합니다.</p>
    <div class="hub-grid"><div class="hub-line hub-head">${['직원','출퇴근','근무시간','잔여 연차','최근 면담','위험도','계산 실지급액'].map(s=>'<span>'+s+'</span>').join('')}</div>
    ${list.map(line).join('')||empty('해당 월의 직원이 없습니다.')}</div>
    <dialog id="hub-detail" aria-labelledby="hub-detail-title"></dialog>`;
    msg='';
    get('hub-period').onchange=e=>{const v=e.target.value;if(!/^\d{4}-\d\d$/.test(v)||v>L.today().slice(0,7)||v<'1900-01'){e.target.value=month;return;}month=v;selected=null;load();};
    for(const b of root().querySelectorAll('[data-campus]'))b.onclick=()=>{campus=b.dataset.campus;selected=null;draw();};
    if(acts.length)pick(selected,section);
  }
  function dialog(title,body){
    const d=get('hub-detail');
    d.innerHTML=`<div class="hub-detail-top"><h2 id="hub-detail-title">${E(title)}</h2><button type="button" aria-label="닫기" onclick="this.closest('dialog').close()">✕</button></div>`+body;
    d.onclose=()=>{selected=null;};
    if(!d.open)d.showModal();
    d.scrollTop=0;
    return d;
  }
  function pick(id,part){
    const p=people.find(v=>v.t.id===id);if(!p)return;
    const {t,interviews,reviews,leave}=p;
    if(part==='pay'){get('hub-detail')?.close();StaffPay.open(H.identity(t));return;}
    if(part==='info'){get('hub-detail')?.close();openProfile(t.name);return;}
    selected=id;section=part;
    const tabs=[['work','근무'],['leave','연차'],['talk','상담·면담'],['risk','위험도'],['pay','급여 ↗'],['info','프로필 ↗']];
    const top='<div class="hub-switch hub-tabs">'+tabs.map(([key,label])=>`<button type="button" aria-pressed="${part===key}" onclick="StaffHub.pick(${id},'${key}')">${label}</button>`).join('')+'</div>';
    const links=(page,label)=>data.teachers.some(a=>a.id===id)?button(label,"StaffHub.toRecord('"+page+"',"+id+")"):'';
    const record=(title,body)=>'<div class="hub-record"><b>'+E(title)+'</b><p>'+E(body)+'</p></div>';
    let body='';
    if(part==='work'){
      const w=p.work;
      body=work?`<h3>${month} · 출퇴근 ${w.days}일 · 확인된 근무 ${W.length(w.minutes)}</h3>
        <p class="sp-note">출퇴근 시각을 근무표와 대조한 결과입니다. 차이는 급여에 자동 반영되지 않습니다.</p>
        ${w.list.map(day=>`<details class="hub-day"><summary><strong>${day.date.slice(5)}</strong><span>${span(day.external)}</span><span>${W.length(day.minutes)}</span><small class="${day.check?'needs':''}">${day.status}</small></summary>
          <p>근무표　${span(day.plan)} · 휴게 ${day.plan?.break_min==null?'미확인':day.plan.break_min+'분'}　${E(day.plan?.source)}</p>
          <p>외부 기록　${span(day.external)} · 휴게 ${day.external?.break_min==null?'미확인':day.external.break_min+'분'}　${E(day.external?.source)}</p>
          ${day.leave?'<p>연차 '+day.leave+'일</p>':''}
          ${['plan','external'].filter(k=>day[k]).map(k=>button((k==='plan'?'근무표':'출퇴근')+' 기록 제외',"StaffHub.withdraw("+id+",'"+day.date+"','"+k+"',this)")).join(' ')}</details>`).join('')||empty('선택한 월에 등록된 근무·연차 내역이 없습니다.')}
        ${button('근무표·출퇴근 대조','StaffHub.compare()')}`:empty('근무자료를 불러오지 못했습니다.');
    }else if(part==='leave'){
      body='<h3>'+(leave.remaining==null?'입사일 확인 필요':'잔여 '+leave.remaining+'일 · 발생 '+leave.quota+'일 · 사용·예정 '+leave.used+'일')+'</h3>'+
        '<p class="sp-note">'+E(p.asOf)+' 기준 · '+E(leave.policy||'산정 보류')+' · '+E(leave.periodStart)+' ~ '+E(leave.periodEnd)+'</p>'+
        links('leave','연차 관리 ↗')+'<h3>전체 사용·예정 내역</h3>'+
        (data.leaves.filter(l=>l.teacher===t.name).sort((a,b)=>b.date.localeCompare(a.date)).map(l=>record(l.date+' · '+l.days+'일', [l.reason,l.memo].filter(Boolean).join(' · '))).join('')||empty('등록된 연차 내역이 없습니다.'));
    }else if(part==='talk'){
      body='<h3>'+p.asOf+'까지 면담 '+interviews.length+'건 · 미이행 약속 '+p.promises.length+'건</h3>'+links('interview','면담 기록 ↗')+
        (interviews.map(i=>record(i.date+' · '+i.type,[i.said,i.feedback&&'피드백 · '+i.feedback,i.promise&&(i.promiseDone?'이행 · ':'미이행 · ')+i.promise].filter(Boolean).join('\n'))).join('')||empty('등록된 면담이 없습니다.'));
    }else{
      const labels={none:'없음',burnout:'번아웃 징후',communication:'소통 회피',personal:'개인사정 변화',overload:'수업 부담 호소',jobhunt:'타 직장 언급'};
      body='<h3>현재 상태 · '+scL(t)+'</h3><p class="sp-note">등록된 체크인 신호와 관리자가 확인한 상태입니다. 근무시간·급여·계약일은 위험도 산정에 쓰지 않습니다.</p>'+
        (data.teachers.some(x=>x.id===id)?'<div class="hub-tools"><label>관리 상태<select id="hub-status">'+['safe','warn','danger'].map((v,i)=>'<option value="'+v+'" '+(t.status===v?'selected':'')+'>'+['안정','주의','위험'][i]+'</option>').join('')+'</select></label>'+button('상태 저장','StaffHub.review('+id+',this)')+links('checkin','체크인 기록 ↗')+'</div><p id="hub-response" role="status"></p>':'')+
        '<h3>'+p.asOf+'까지 체크인</h3>'+(reviews.map(r=>record(r.date+' · '+(labels[r.signal]||'미등록'),[r.stage,r.score!=null?'만족도 '+r.score+'/10':'',r.hard,r.need].filter(Boolean).join(' · '))).join('')||empty('체크인 기록이 없습니다.'));
    }
    dialog(t.name+' · '+t.branch,top+body);
  }

  function toRecord(page,id){
    const t=data.teachers.find(t=>t.id===id),prefix={leave:'lv',interview:'iv',checkin:'ci'}[page];
    const field=get(prefix+'-teacher');
    if(!t||!field)return;
    if(field.value!==t.name&&(field.value||[...document.querySelectorAll('#page-'+page+' textarea')].some(v=>v.value.trim()))){
      if(!confirm('기존 입력란에 작성 중인 내용이 있을 수 있습니다. 선택한 직원을 '+t.name+' 님으로 바꿀까요?'))return;
    }
    get('hub-detail').close();
    go(page);field.value=t.name;field.focus();
  }
  async function review(id,btn){
    const t=data.teachers.find(t=>t.id===id),v=get('hub-status').value,response=get('hub-response');
    if(!t||!['safe','warn','danger'].includes(v))return;
    if(v===t.status){response.textContent='이미 저장된 상태입니다.';return;}
    if(!confirm(t.name+' 님의 관리 상태를 '+scL({status:v})+'(으)로 저장할까요?'))return;
    const ticket=AppAuth.assert();
    btn.disabled=true;
    try{
      const q=sb.from('teachers').update({status:v}).eq('id',id);
      const result=await (t.status==='safe'?q.or('status.eq.safe,status.is.null'):q.eq('status',t.status)).select('id,status').maybeSingle();
      if(!AppAuth.isCurrent(ticket))return;
      if(result.error||!result.data)throw Error();
      t.status=result.data.status;
      if(currentSubPage==='team'){selected=null;get('hub-detail')?.close();msg='관리 상태를 저장했습니다.';render();}
    }catch{response.textContent='변경사항을 저장하지 못했습니다. 새로고침 후 기존 상태를 확인해 주세요.';}
    finally{btn.disabled=false;}
  }
  function compare(){
    if(!work||loading)return;
    const person=people.find(p=>p.t.id===selected);
    const group=people.filter(p=>person?p.t.id===selected:!campus||p.t.branch===campus);
    const teachers=group.map(p=>p.t);
    const d=dialog('근무표·출퇴근 대조 · '+month+' · '+(person?.t.name||campus||'전체'),`
      <p class="sp-note">근무표와 기기 기록을 각각 한 번씩 붙여넣으세요. 두 자료가 모두 있으면 날짜별 차이를 확인할 수 있습니다.</p>
      <div class="hub-tools"><label>자료 선택<select id="hw-kind"><option value="external">출퇴근 기록</option><option value="plan">근무표</option></select></label>
      <label>출처<input type="text" id="hw-source" maxlength="100" value="출퇴근 앱·지문인식기"></label></div>
      <label class="hw-paste">직원 1명당 하루 1행 · 탭 또는 쉼표로 구분
      <textarea id="hw-text" rows="6" spellcheck="false" autocomplete="off" placeholder="이름,날짜,출근,퇴근,휴게분&#10;홍길동,${month}-01,13:00,21:00,30"></textarea></label>
      <p class="sp-note">이름, 날짜, 출근, 퇴근, 휴게분 순서로 복사하세요. 열 제목이 있으면 순서를 자동으로 맞춥니다. 시각은 분 단위로 대조하며 초는 버립니다. 휴게시간을 모르면 비워 두세요. 같은 직원·날짜의 변경분은 정정 이력으로 보존합니다.</p>
      <div class="hub-tools"><button type="button" class="staff-btn primary" id="hw-preview">대조 결과 보기</button>
        <button type="button" class="staff-btn" disabled id="hw-save">저장</button></div>
      <div id="hw-result" aria-live="polite"></div>`);
    const kind=get('hw-kind'),input=get('hw-text'),source=get('hw-source'),result=get('hw-result'),save=get('hw-save'),preview=get('hw-preview');
    let rows=[];
    function clear(){rows=[];save.disabled=true;save.textContent='저장';result.replaceChildren();}
    for(const field of [kind,source,input])field.oninput=clear;
    kind.onchange=()=>{source.value=kind.value==='plan'?'근무표':'출퇴근 앱·지문인식기';clear();};
    preview.onclick=()=>{
      clear();
      try{
        const res=W.prepare({text:input.value,source:source.value,kind:kind.value,month,teachers,records:work});
        const pending=res.preview.filter(x=>x.action!=='동일').map(x=>x.row);
        const trial=[...work,...pending];
        const all=new Map(teachers.map(t=>[t.id,W.compare(t,trial,data.leaves,month).list]));
        const describe=r=>span(r)+(r&&!r.withdrawn?' · 휴게 '+(r.break_min==null?'미확인':r.break_min+'분'):'');
        result.innerHTML=(res.warnings.length?'<p class="needs">'+res.warnings.map(E).join('<br>')+'<br>오류를 모두 수정한 뒤 다시 대조하세요.</p>':'')+
          '<h3>입력 '+res.preview.length+'건 · 변경 '+pending.length+'건</h3>'+
          res.preview.map(({name,branch,row,action,old})=>{
            const v=all.get(row.teacher_id).find(day=>day.date===row.work_day);
            return '<div class="hub-record"><b>'+E(name)+' · '+E(branch)+' · '+row.work_day+' · '+action+'</b><p>근무표　'+describe(v.plan)+'<br>출퇴근　'+describe(v.external)+
              (action==='정정'?'<br>변경 전　'+describe(old):'')+'</p><strong class="'+(v.check?'needs':'')+'">'+v.status+'</strong></div>';
          }).join('');
        if(!res.warnings.length&&pending.length){rows=pending;save.disabled=false;save.textContent=pending.length+'건 저장';}
      }catch(error){result.textContent=error.message;}
    };
    save.onclick=async()=>{
      if(!rows.length||save.disabled)return;
      if(!confirm(month+' '+kind.selectedOptions[0].textContent+' '+rows.length+'건을 저장할까요? 기존 내역은 이력에 남습니다.'))return;
      const controls=[kind,input,source,preview,save];
      controls.forEach(el=>el.disabled=true);
      const ok=await append(rows);
      if(!ok){controls.forEach(el=>el.disabled=false);clear();result.textContent='저장 결과를 확인하지 못했습니다. 화면을 새로고침하고 다시 대조해 주세요.';}
    };
  }
  async function append(rows){
    const ticket=AppAuth.assert(),version=rev;
    try{
      const result=await sb.from('hr_work_records').insert(rows).select('teacher_id,work_day,revision');
      if(!AppAuth.isCurrent(ticket)||version!==rev)return false;
      if(result.error||result.data.length!==rows.length)return false;
      if(currentSubPage==='team'){
        selected=null;get('hub-detail')?.close();
        msg='근무 기록 '+rows.length+'건을 저장했습니다. 급여와 관리 상태는 변경되지 않았습니다.';
        await load();
      }
      return true;
    }catch{return false;}
  }
  async function withdraw(id,date,kind,btn){
    const r=work?.find(v=>v.teacher_id===id&&v.work_day===date&&v.kind===kind&&!v.withdrawn);
    if(!r||!confirm(date+' '+(kind==='external'?'출퇴근':'근무표')+' 기록을 대조에서 제외할까요? 원본은 이력에 남습니다.'))return;
    btn.disabled=true;
    if(!await append([{teacher_id:id,work_day:date,kind,revision:r.revision+1,withdrawn:true,source:r.source}])){
      btn.disabled=false;alert('결과를 확인하지 못했습니다. 새로고침 후 확인해 주세요.');
    }
  }
  return {reset,open,load,pick,toRecord,review,compare,withdraw};
})();
