// Shown inside the existing authenticated employee profile.
function contractInfo(t){
  const c=t.contract,esc=candidateEscape;
  const term=c.contract_type==='indefinite'?'기간의 정함 없음':c.end_date||'종료일 미등록';
  const hasPay=!!c.salary_period_end;
  const meta=(prefix)=>[
    c[prefix+'_document_due']?'작성 예정 '+esc(c[prefix+'_document_due']):'',
    ContractCore.stages[c[prefix+'_document_stage']]||''
  ].filter(Boolean).join(' · ');
  const info=(label,period,status)=>`<div class="ct-period"><b>${label}</b><div>${period}${status?'<small>'+status+'</small>':''}</div></div>`;
  return `<section id="ct-info" class="ct-info">
    <div class="ct-head"><h3>계약 정보 <span class="ct-chip">${ContractCore.typeLabel(c)}</span></h3>
      <button type="button" class="btn" onclick="editContract(${Number(t.id)})">계약 수정</button></div>
    ${info('근로계약',esc(c.contract_start||'시작일 미등록')+' ~ '+esc(term),meta('work'))}
    ${info('연봉 적용',hasPay?esc(c.salary_period_start)+' ~ '+esc(c.salary_period_end):'기간 미등록',meta('pay'))}
    <div id="ct-editor" hidden></div>
    <p id="ct-result" role="status"></p>
  </section>`;
}
function editContract(id){
  const teacher=data.teachers.find(t=>String(t.id)===String(id));
  if(!teacher||!teacher.contract||teacher.branch==='potential')return;
  const editor=document.getElementById('ct-editor'),c=teacher.contract,esc=candidateEscape;
  const date=(key,title)=>`<div class="field"><label for="ct-${key}">${title}</label><input type="date" id="ct-${key}" name="${key}" value="${esc(c[key])}"></div>`;
  const stage=(prefix,title)=>{
    const key=prefix+'_document_stage';
    return `<div class="field"><label for="ct-${key}">${title} 진행 상태</label>
      <select id="ct-${key}" name="${key}"><option value="">미등록</option>${Object.entries(ContractCore.stages).map(([v,label])=>
      '<option value="'+v+'"'+(c[key]===v?' selected':'')+'>'+label+'</option>').join('')}</select></div>`;
  };
  editor.innerHTML=`<form class="ct-form">
    <p>현재 적용 중인 기간과 다음 계약서의 작성 일정을 입력하세요. 작성 예정일을 비워 두면 현재 기간의 종료일을 기준으로 알려드립니다.</p>
    <div class="field"><label for="ct-contract_type">근로계약 형태</label><select id="ct-contract_type" name="contract_type" required>
      <option value="">선택</option><option value="fixed">기간제</option><option value="indefinite">무기계약</option>
    </select></div>
    <div class="ct-grid">${date('contract_start','근로계약 시작일')}${date('end_date','근로계약 종료일')}</div>
    <div class="ct-grid" id="ct-work-row">${date('work_document_due','근로계약서 작성 예정일')}${stage('work','근로계약')}</div>
    <div class="ct-grid ct-pay">${date('salary_period_start','연봉 적용 시작일')}${date('salary_period_end','연봉 적용 종료일')}</div>
    <div class="ct-grid">${date('pay_document_due','연봉계약서 작성 예정일')}${stage('pay','연봉계약')}</div>
    <small>서명 완료 건은 준비 목록에서 빠집니다. 종료일을 변경하면 해당 계약의 작성 예정일과 진행 상태가 초기화됩니다.</small>
    <p class="ct-feedback" role="alert"></p>
    <div class="ct-actions"><button class="btn" type="button" id="ct-cancel">취소</button><button class="btn btn-green" type="submit">계약 저장</button></div>
  </form>`;
  const form=editor.querySelector('form'),fields=form.elements,feedback=form.querySelector('.ct-feedback');
  const type=fields.contract_type;
  type.value=c.contract_type||'';
  let previousEnd=fields.end_date.value;
  const syncType=()=>{
    const open=type.value==='indefinite';
    fields.end_date.disabled=open;
    fields.end_date.required=!open;
    if(open){
      previousEnd=fields.end_date.value;
      fields.end_date.value='';
    }else if(!fields.end_date.value)fields.end_date.value=previousEnd;
    document.getElementById('ct-work-row').hidden=open;
    if(open&&c.contract_type==='fixed')feedback.textContent='무기계약으로 저장하면 근로계약 종료일과 해당 작성 일정이 지워집니다.';
    else feedback.textContent='';
  };
  type.onchange=syncType;syncType();
  for(const [key,prefix] of [['end_date','work'],['salary_period_end','pay']]){
    fields[key].onchange=()=>{
      if(fields[key].value!==(c[key]||'')){
        fields[prefix+'_document_due'].value='';
        fields[prefix+'_document_stage'].value='';
      }
    };
  }
  document.getElementById('ct-result').textContent='';
  const trigger=editor.parentElement.querySelector('.ct-head button');
  trigger.hidden=true;
  const close=()=>{editor.hidden=true;editor.replaceChildren();trigger.hidden=false;trigger.focus();};
  form.querySelector('#ct-cancel').onclick=close;
  let busy=false;
  form.onsubmit=async event=>{
    event.preventDefault();
    if(busy||!editor.isConnected||teacher.name!==currentProfileTeacher)return;
    const input=Object.fromEntries(ContractCore.columns.map(k=>[k,fields[k].value||null]));
    const buttons=Array.from(form.elements);
    busy=true;
    const busyState=buttons.map(b=>b.disabled);
    buttons.forEach(b=>b.disabled=true);
    feedback.textContent='저장 중…';
    try{
      const saved=await ContractCore.update(sb,teacher,input);
      const record=data.teacherRecords.find(t=>t.id===teacher.id);
      if(!record)return;
      record.contract=saved;record.end=saved.end_date;
      render();
      if(editor.isConnected&&currentProfileTeacher===teacher.name){
        document.getElementById('ct-info').outerHTML=contractInfo(record);
        document.getElementById('ct-result').textContent='계약 정보를 저장했습니다.';
      }
    }catch(error){
      feedback.textContent=error.message;
      buttons.forEach((b,i)=>b.disabled=busyState[i]);
      busy=false;
    }
  };
  editor.hidden=false;
  type.focus({preventScroll:true});
  editor.scrollIntoView({block:'nearest'});
}
function contractProfile(id){
  const t=data.teachers.find(t=>String(t.id)===String(id));
  if(!t)return;
  openProfile(t.name);
  document.getElementById('ct-info')?.scrollIntoView({block:'nearest'});
}
function renderContract(){
  const esc=candidateEscape;
  const {all,soon,past,pending,signed}=ContractCore.schedule(data.teachers);
  document.getElementById('ct-soon').textContent=soon.length+'건';
  document.getElementById('ct-past').textContent=past.length+'건';
  document.getElementById('ct-signed').textContent=signed.length+'건';
  const timeline=document.getElementById('contract-timeline');
  const visible=new Set(all.map(e=>e.teacher.id));
  const unscheduled=data.teachers.filter(t=>t.branch!=='potential'&&(!t.start||t.start<=LeaveCore.today())&&!visible.has(t.id));
  const person=t=>`<span class="ct-person">${esc(t.name)} <small>${esc(t.branch)}</small></span>`;
  function line(e){
    const complete=e.stage==='signed';
    const badge=complete?'완료':ContractCore.countdown(e.days);
    const dueLabel=e.planned?'작성 예정':e.kind==='work'?'근로기간 종료':'연봉기간 종료';
    return `<button type="button" class="ct-item" onclick="contractProfile(${Number(e.teacher.id)})">
      <span class="ct-when ${!complete&&e.days<=30?'ct-soon':''}">${badge}</span>
      ${person(e.teacher)}
      <span class="ct-chip ${e.kind}">${e.label}</span>
      <span class="ct-date">${esc(e.due)} <small>${dueLabel}</small></span>
      <span class="ct-stage">${e.status} <span aria-hidden="true">›</span></span>
    </button>`;
  }
  timeline.innerHTML=(pending.length?pending.map(line).join(''):'<p class="ct-empty">남은 작성·갱신 일정이 없습니다.</p>')+
    (signed.length?`<details class="ct-more"><summary>서명 완료 ${signed.length}건</summary>${signed.map(line).join('')}</details>`:'')+
    (unscheduled.length?`<details class="ct-more"><summary>등록된 일정 없음 · ${unscheduled.length}명</summary>${unscheduled.map(t=>`<button type="button" class="ct-item" onclick="contractProfile(${Number(t.id)})">${person(t)}<span>계약 정보 열기 ›</span></button>`).join('')}</details>`:'');
}
