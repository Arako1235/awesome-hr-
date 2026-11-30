/* Private payroll data stays in memory. Persistence is exclusively through RLS-protected tables. */
const PayrollApp=(()=>{
  'use strict';
  const P=HRPayroll,esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const amount=value=>Number(value||0).toLocaleString('ko-KR',{maximumFractionDigits:6})+'원';
  const today=()=>salaryDateKST(),uid=()=>crypto.randomUUID();
  const state={user:null,allowed:false,loading:true,busy:false,runs:[],month:'',branch:'공릉',search:'',allMonths:false,
    year:'',notice:'',error:false,editor:null,payment:null,audit:null,pending:null,epoch:0};
  const host=()=>document.getElementById('payroll-root');
  const chosen=()=>state.runs.find(r=>r.branch===state.branch&&r.month.slice(0,7)===state.month);
  const matches=()=>state.runs.filter(r=>r.branch===state.branch&&(state.allMonths||r.month.slice(0,7)===state.month));
  const paid=(run,key)=>(run.payments||[]).filter(p=>p.employee_key===key&&!p.voided).reduce((sum,p)=>sum+p.amount,0);
  const safeTotal=e=>{try{return P.calculate(e).net;}catch{return Number(e.net)||0;}};
  const action=(name,label,extra='',cls='')=>`<button type="button" class="btn ${cls}" data-pr-action="${name}" ${extra} ${state.busy?'disabled':''}>${label}</button>`;
  function message(text,error=false){state.notice=text;state.error=error;render();}
  function resetPrivate(){state.runs=[];state.editor=null;state.payment=null;state.audit=null;state.pending=null;state.allowed=false;state.year='';state.epoch++;}
  function guard(){AppAuth.assert();if(!state.allowed||!state.user)throw new Error('사이트 로그인이 필요합니다.');}
  function clearSession(){resetPrivate();state.user=null;state.loading=false;state.notice='';state.error=false;render();}
  async function setSession(user){
    if(!user){clearSession();return;}
    if(state.user?.id!==user.id)resetPrivate();
    state.user=user;state.allowed=true;
    const epoch=state.epoch;
    state.loading=true;render();
    try{
      await loadRuns();
    }catch(error){if(epoch===state.epoch){state.notice=error.message;state.error=true;}}
    finally{if(epoch===state.epoch){state.loading=false;render();}}
  }
  async function loadRuns(){
    guard();const epoch=state.epoch,year=state.month.slice(0,4);
    const result=await sb.from('payroll_runs').select('*').gte('month',year+'-01-01').lt('month',String(+year+1)+'-01-01').order('month',{ascending:false});
    if(epoch!==state.epoch)return;
    if(result.error)throw new Error('급여를 불러오지 못했습니다. '+result.error.message);
    state.runs=result.data||[];state.year=year;
  }
  async function persist(next,previous){
    guard();P.validateRun(next,next.status==='confirmed');
    const payload={branch:next.branch,month:next.month,status:next.status,entries:next.entries.map(e=>({...e,net:P.calculate(e).net})),payments:next.payments||[]};
    const epoch=state.epoch;
    const query=previous?sb.from('payroll_runs').update(payload).eq('id',previous.id).eq('revision',previous.revision):sb.from('payroll_runs').insert(payload);
    const result=await query.select().maybeSingle();
    if(epoch!==state.epoch)throw new Error('로그인이 변경되었습니다. 다시 로그인해주세요.');
    if(result.error)throw new Error(result.error.code==='23505'?'같은 지점·월의 급여대장이 이미 있습니다. 새로고침 후 확인해주세요.':result.error.message);
    if(!result.data)throw new Error('다른 창에서 내역이 변경되었습니다. 현재 입력을 확인한 뒤 새로고침해주세요.');
    state.runs=state.runs.filter(r=>r.id!==result.data.id).concat(result.data).sort((a,b)=>b.month.localeCompare(a.month));
    return result.data;
  }
  function render(){
    const root=host();if(!root)return;
    if(state.loading){root.innerHTML='<div class="pr-empty" role="status">급여대장을 불러오는 중...</div>';return;}
    const notice=state.notice?`<div class="pr-notice ${state.error?'error':''}" role="${state.error?'alert':'status'}">${esc(state.notice)}</div>`:'';
    if(!state.allowed){
      root.innerHTML='';
      return;
    }
    const run=chosen();
    const rows=matches().flatMap(r=>r.entries.filter(e=>!state.search||P.aliases(e.name).some(a=>a.includes(P.key(state.search)))||e.name.toLowerCase().includes(state.search.toLowerCase())).map(e=>({run:r,entry:e})));
    const net=rows.reduce((s,x)=>s+safeTotal(x.entry),0),paidSum=rows.reduce((s,x)=>s+paid(x.run,x.entry.employee_key),0);
    const unreviewed=run?run.entries.filter(e=>!e.reviewed).length:0;
    const completed=run?.status==='confirmed'&&run.entries.length>0&&run.entries.every(e=>paid(run,e.employee_key)>=safeTotal(e));
    const stage=run?.status==='confirmed'?3:run?.entries.length&&!unreviewed?2:1;
    const period=state.month.slice(0,4)+'년 '+Number(state.month.slice(5))+'월';
    const heading=`<div class="pr-month-heading"><div><h2>${period} · ${state.branch}</h2><p>${run?run.entries.length+'명'+(unreviewed?' · 검토 필요 '+unreviewed+'명':' · 검토 완료'):'이달 급여 작성을 시작하세요.'}</p></div><span class="pr-badge ${run?.status||'draft'}">${completed?'지급 기록 완료':run?.status==='confirmed'?'급여 확정':run?'작성 중':'작성 전'}</span></div><ol class="pr-steps" aria-label="선택한 월의 급여 진행">${['급여 작성','검토·확정','지급 기록'].map((label,i)=>`<li class="${i+1<stage?'done':i+1===stage?'current':''}" ${i+1===stage?'aria-current="step"':''}><span>${i+1<stage?'✓':i+1}</span>${label}</li>`).join('')}</ol>`;
    root.innerHTML=notice+heading+`<div class="pr-toolbar"><label>귀속월<input id="pr-month" type="month" value="${state.month}" aria-label="귀속월"></label><label>지점<select id="pr-branch"><option ${state.branch==='공릉'?'selected':''}>공릉</option><option ${state.branch==='중계'?'selected':''}>중계</option></select></label><label>직원 검색<input id="pr-search" type="search" value="${esc(state.search)}" placeholder="이름"></label><label class="pr-history-toggle"><input id="pr-all-months" type="checkbox" ${state.allMonths?'checked':''}>해당 연도 전체 월</label><span class="pr-spacer"></span>${action('refresh','새로고침')}</div>
      <div class="pr-summary"><div><small>${state.allMonths?state.month.slice(0,4)+'년 전체':'선택한 월'}${state.search?' · 검색 결과':''} · ${rows.length}건 실지급액</small><strong>${amount(net)}</strong></div><div><small>지급 기록 합계</small><strong>${amount(paidSum)}</strong></div><div><small>남은 지급액</small><strong>${amount(net-paidSum)}</strong></div></div>
      <div class="pr-actions">${action('add','+ 직원 급여 추가','','btn-green')}${action('copy','전월 불러오기')}${action('import','엑셀 가져오기')}${action('export','엑셀 내보내기')}${run?action('status',run.status==='confirmed'?'확정 해제':'이달 급여 확정','',run.status==='draft'?'btn-green':''):''}${run?action('audit','수정 이력'):''}<input id="pr-files" type="file" accept=".xlsx" multiple hidden></div>
      <p class="pr-help">${esc(state.month)} ${state.branch} · ${run?(run.status==='confirmed'?'확정한 급여입니다. 지급 내역을 기록할 수 있습니다.':'작성 중입니다. 직원별 내역을 검토한 뒤 확정해주세요.'):'등록한 급여가 없습니다. 직원 급여를 추가하거나 기존 엑셀을 가져오세요.'}</p>
      ${state.pending?renderImport():''}${state.editor?renderEditor():''}${state.payment?renderPayment():''}${state.audit?renderAudit():''}
      <div class="pr-scroll"><table class="pr-table"><thead><tr><th>직원 / 귀속월</th><th>기본급</th><th>추가 수당</th><th>차감·공제</th><th>실지급액</th><th>지급 기록</th><th>상태</th><th>관리</th></tr></thead><tbody>${rows.length?rows.map(({run:r,entry:e})=>{
        const c=P.calculate(e),p=paid(r,e.employee_key),attrs=`data-run="${r.id}" data-key="${esc(e.employee_key)}"`;
        return `<tr><td><span class="pr-name">${esc(e.name)}</span><span class="pr-muted">${r.month.slice(0,7)} · ${esc(e.position)}</span></td><td>${amount(c.base)}</td><td>${amount(c.extra)}</td><td>${amount(c.attendance+c.withheld)}</td><td><strong>${amount(c.net)}</strong>${c.refund||c.adjustment?'<br><span class="pr-muted">정산 포함</span>':''}</td><td>${amount(p)}<br><span class="pr-muted">잔액 ${amount(c.net-p)}</span></td><td><span class="pr-badge ${r.status}">${r.status==='draft'?'작성 중':p>=c.net?'지급 기록 완료':p?'일부 지급':'확정'}</span>${!e.reviewed?'<br><span class="pr-muted">검토 필요</span>':''}</td><td>${action('edit',r.status==='confirmed'?'상세':'수정',attrs)} ${r.status==='confirmed'?action('payment','지급 기록',attrs):''}</td></tr>`;
      }).join(''):`<tr><td colspan="8"><div class="pr-empty">${state.search?'검색한 직원의 급여 내역이 없습니다.':'아직 등록한 급여가 없습니다.<br>처음에는 엑셀 가져오기, 다음 달부터는 전월 불러오기를 이용하세요.'}</div></td></tr>`}</tbody></table></div>`;
  }
  function field(label,name,value,type='number',attributes=''){
    return `<label>${label}<input data-pr-field="${name}" type="${type}" value="${esc(value)}" ${attributes} ${state.editor?.readonly?'disabled':''}></label>`;
  }
  function renderBreakdown(entry){
    try{
      const c=P.calculate(entry);
      return `<dl class="pr-breakdown"><div><dt>기본급 + 추가 수당</dt><dd>${amount(c.base+c.extra)}</dd></div><div><dt>근태 차감 + 세금·보험</dt><dd>− ${amount(c.attendance+c.withheld)}</dd></div><div><dt>환급·조정</dt><dd>${amount(c.refund+c.adjustment)}</dd></div></dl>`;
    }catch{return '<p class="pr-help">입력한 금액을 확인하면 계산 내역이 표시됩니다.</p>';}
  }
  function renderEditor(){
    const {entry:e,readonly}=state.editor,select=(v,s)=>v===s?'selected':'';
    const teacherOptions=data.teachers.filter(t=>t.branch===state.branch).map(t=>`<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('');
    return `<section class="pr-editor" id="pr-editor" aria-label="직원 급여 상세" aria-busy="${state.busy}"><h3>${readonly?'확정 급여 상세':'직원 급여 작성'}</h3>
      ${state.editor.isNew?`<label>등록된 직원에서 선택<select id="pr-teacher"><option value="">직접 입력</option>${teacherOptions}</select></label><p class="pr-help">기본급은 해당 월 1일의 급여 이력을 참고합니다. 중도 변경·입퇴사는 직접 확인해주세요.</p>`:''}
      <div class="pr-grid">${field('직원 이름','name',e.name,'text','maxlength="100" required')}${field('직분','position',e.position,'text','maxlength="100"')}<label>급여 방식<select data-pr-field="payType" ${readonly?'disabled':''}><option value="monthly" ${select(e.payType,'monthly')}>월급 / 확정 금액</option><option value="hourly" ${select(e.payType,'hourly')}>시급 × 근무시간</option><option value="prorated" ${select(e.payType,'prorated')}>월급 일할계산</option></select></label>${field(e.payType==='hourly'?'시급 (원)':'월급 / 기본 금액 (원)','rate',e.rate,'number','min="0" step="0.000001"')}${e.payType==='hourly'?field('근무시간 (시간)','hours',e.hours,'number','min="0" step="0.01"'):''}${e.payType==='prorated'?field('지급일수','days',e.days,'number','min="0" max="31" step="0.5"')+field('월 기준일수','daysInMonth',e.daysInMonth,'number','min="1" max="31"'):''}${field('기본급 별도 공제율 (%)','baseTaxRate',e.baseTaxRate,'number','min="0" max="100" step="0.000001"')}${field('근태 차감액 (원, 양수)','attendance',e.attendance,'number','min="0" step="0.000001"')}${field('세금·보험 직접 입력액 (원)','deduction',e.deduction,'number','min="0" step="0.000001"')}${field('환급·추가 정산 (원)','refund',e.refund,'number','step="0.000001"')}${field('계산 조정 (원, ±)','adjustment',e.adjustment,'number','step="0.000001"')}<label>최종 금액 원 단위 처리<select data-pr-field="rounding" ${readonly?'disabled':''}><option value="round" ${select(e.rounding,'round')}>반올림</option><option value="floor" ${select(e.rounding,'floor')}>원 미만 버림</option><option value="ceil" ${select(e.rounding,'ceil')}>원 미만 올림</option><option value="none" ${select(e.rounding,'none')}>원본 소수 보존 (확정 전 확인)</option></select></label></div>
      <p class="pr-help">공제율로 계산한 금액과 직접 입력한 공제액은 합산됩니다. 같은 공제를 중복 입력하지 않도록 확인해주세요.</p>
      <div class="pr-item-heading">추가 수당</div>${e.items.map((item,i)=>`<div class="pr-item"><label>항목<input data-pr-item="${i}" data-pr-prop="label" value="${esc(item.label)}" ${readonly?'disabled':''}></label><label>금액 (원)<input type="number" min="0" step="0.000001" data-pr-item="${i}" data-pr-prop="amount" value="${item.amount}" ${readonly?'disabled':''}></label><label>별도 공제율 (%)<input type="number" min="0" max="100" step="0.000001" data-pr-item="${i}" data-pr-prop="taxRate" value="${item.taxRate}" ${readonly?'disabled':''}></label>${readonly?'':action('remove-item','제외',`data-index="${i}"`)}</div>`).join('')}${readonly?'':action('add-item','+ 수당 항목')}
      <label class="pr-note">계산 근거·메모<textarea data-pr-field="note" maxlength="5000" ${readonly?'disabled':''}>${esc(e.note)}</textarea></label>
      <div class="pr-grid">${field('1차 지급 예정액 (원, 선택)','plannedFirst',e.plannedFirst??'','number','min="0" step="1"')}${field('2차 지급 예정액 (원, 선택)','plannedSecond',e.plannedSecond??'','number','min="0" step="1"')}</div>
      ${e.source?`<details class="pr-source"><summary>가져온 원본과 확인 사항</summary><p>${esc(e.source.file)} · ${esc(e.source.sheet)} · ${e.source.row}행<br>원본 실지급액: ${amount(e.source.net)}</p><ul>${(e.source.issues||[]).map(w=>`<li>${esc(w)}</li>`).join('')}<li>메모의 수업시간·일할계산 근거를 원본과 대조해주세요.</li></ul><pre>${esc(JSON.stringify(e.source.inputs,null,2))}</pre></details>`:''}
      <label class="pr-check"><input type="checkbox" data-pr-field="reviewed" ${e.reviewed?'checked':''} ${readonly?'disabled':''}>근무시간·수당·공제·정산 내역을 검토했습니다.</label>
      <div id="pr-editor-breakdown">${renderBreakdown(e)}</div><div class="pr-editor-total"><span>실지급액</span><strong id="pr-editor-net">${amount(safeTotal(e))}</strong></div><div id="pr-editor-error" class="pr-inline-error" role="alert"></div><div class="pr-actions">${readonly?'':action('save-entry','급여 저장','','btn-green')}${action('close-editor',readonly?'닫기':'취소')}${!readonly&&!state.editor.isNew?action('remove-entry','직원 항목 제외'):''}</div></section>`;
  }
  function renderPayment(){
    const {runId,key}=state.payment,run=state.runs.find(r=>r.id===runId),entry=run.entries.find(e=>e.employee_key===key),balance=safeTotal(entry)-paid(run,key);
    return `<section class="pr-editor" id="pr-payment"><h3>${esc(entry.name)} · 지급 내역</h3><p class="pr-help">실제 송금한 금액과 날짜를 기록해주세요. 남은 지급액 ${amount(balance)}</p>
      ${(run.payments||[]).filter(p=>p.employee_key===key).map(p=>`<div class="pr-pay-row"><span>${p.date} · ${amount(p.amount)} · ${esc(p.note||'')}</span>${p.voided?'<span class="pr-muted">취소한 기록</span>':action('void-payment','기록 취소',`data-payment="${p.id}"`)}</div>`).join('')||'<p class="pr-help">아직 지급 기록이 없습니다.</p>'}
      ${balance>0?`<form data-pr-form="payment"><div class="pr-grid"><label>지급일<input type="date" name="date" value="${today()}" max="${today()}" required></label><label>지급액 (원)<input type="number" name="amount" min="1" max="${Math.floor(balance)}" step="1" value="${Math.floor(balance)}" required></label><label>구분·메모<input name="note" placeholder="1차 지급 / 2차 지급" maxlength="200"></label></div><div class="pr-actions"><button class="btn btn-green" ${state.busy?'disabled':''}>지급 내역 저장</button></div></form>`:''}${action('close-payment','닫기')}</section>`;
  }
  function renderImport(){
    return `<section class="pr-editor pr-import"><h3>엑셀 가져오기 확인</h3><p class="pr-help">선택한 월을 새 급여대장으로 저장합니다. 모두 ‘작성 중’ 상태로 가져오며 실제 지급 기록은 생성하지 않습니다. 이미 저장된 월은 덮어쓰지 않습니다.</p>${state.pending.warnings?.length?`<div class="pr-import-warnings" role="status"><strong>가져오지 않은 시트를 확인해주세요.</strong><ul>${state.pending.warnings.map(w=>`<li>${esc(w)}</li>`).join('')}</ul></div>`:''}${state.pending.runs.map((r,i)=>{
      const exists=state.runs.some(v=>v.branch===r.branch&&v.month===r.month),issues=r.entries.reduce((s,e)=>s+(e.source?.issues.length||0),0);
      return `<label><input type="checkbox" data-pr-import-index="${i}" ${r.selected&&!exists?'checked':''} ${exists?'disabled':''}><span>${r.branch} ${r.month.slice(0,7)} · ${r.entries.length}명 · ${amount(r.entries.reduce((s,e)=>s+safeTotal(e),0))}<br><small class="pr-muted">${exists?'이미 등록한 월':issues?'계산 확인 사항 '+issues+'건':'직원별 내역 검토 필요'}</small></span></label>`;
    }).join('')}<div class="pr-actions">${action('save-import','선택한 월 저장','','btn-green')}${action('close-import','취소')}</div></section>`;
  }
  function renderAudit(){return `<section class="pr-editor"><h3>급여 수정 이력</h3>${state.audit.length?state.audit.map(a=>`<div class="pr-audit">${new Date(a.created_at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})} · 버전 ${a.revision}<br>${esc(a.action)} · ${a.status==='confirmed'?'확정':'작성 중'}</div>`).join(''):'기록이 없습니다.'}<div class="pr-actions">${action('close-audit','닫기')}</div></section>`;}
  function newRun(){return {branch:state.branch,month:state.month+'-01',status:'draft',entries:[],payments:[],revision:0};}
  function findTarget(button){const run=state.runs.find(r=>r.id===button.dataset.run);const entry=run?.entries.find(e=>e.employee_key===button.dataset.key);if(!run||!entry)throw new Error('급여 항목을 찾지 못했습니다.');return {run,entry};}
  async function withBusy(fn){
    if(state.busy)return;state.busy=true;
    try{await fn();}catch(error){message(error.message,true);}
    finally{state.busy=false;render();}
  }
  async function handleAction(button){
    const name=button.dataset.prAction;
    guard();
    if(name==='refresh'){if(state.editor&&!confirm('저장하지 않은 입력을 닫고 다시 불러올까요?'))return;state.editor=null;await loadRuns();state.notice='최신 내역을 불러왔습니다.';return;}
    if(name==='add'){
      if(chosen()?.status==='confirmed')throw new Error('확정을 해제한 뒤 직원을 추가해주세요.');
      state.editor={entry:P.blankEntry('','manual:'+uid()),runId:chosen()?.id,isNew:true,readonly:false};state.payment=null;render();document.getElementById('pr-editor')?.scrollIntoView({block:'start',behavior:'smooth'});return;
    }
    if(name==='edit'){const {run,entry}=findTarget(button);state.editor={entry:P.clone(entry),runId:run.id,isNew:false,readonly:run.status==='confirmed'};state.payment=null;render();document.getElementById('pr-editor')?.scrollIntoView({block:'start',behavior:'smooth'});return;}
    if(name==='close-editor'){state.editor=null;return;}
    if(name==='add-item'){state.editor.entry.items.push({label:'',amount:0,taxRate:0});return;}
    if(name==='remove-item'){state.editor.entry.items.splice(+button.dataset.index,1);return;}
    if(name==='save-entry'){
      const editor=state.editor,previous=state.runs.find(r=>r.id===editor.runId)||chosen(),run=previous?P.clone(previous):newRun();
      if(run.status!=='draft')throw new Error('확정한 급여는 수정할 수 없습니다.');
      const entry=P.clone(editor.entry);P.calculate(entry);
      if(editor.isNew)entry.employee_key=P.employeeKey(entry.name,data.teachers,state.branch);
      if(editor.isNew)run.entries.push(entry);else run.entries=run.entries.map(e=>e.employee_key===entry.employee_key?entry:e);
      await persist(run,previous);state.editor=null;state.notice='급여를 저장했습니다.';state.error=false;return;
    }
    if(name==='remove-entry'){
      if(!confirm('이 월의 직원 급여 항목을 제외할까요? 수정 이력은 보존됩니다.'))return;
      const previous=state.runs.find(r=>r.id===state.editor.runId),run=P.clone(previous);
      if(run.status!=='draft')throw new Error('확정한 급여입니다.');
      run.entries=run.entries.filter(e=>e.employee_key!==state.editor.entry.employee_key);
      await persist(run,previous);state.editor=null;return;
    }
    if(name==='copy'){
      if(chosen())throw new Error('선택한 월에는 급여대장이 이미 있습니다.');
      const d=new Date(state.month+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()-1);const previousMonth=d.toISOString().slice(0,7);
      let previous=state.runs.find(r=>r.branch===state.branch&&r.month===previousMonth+'-01');
      if(!previous){const result=await sb.from('payroll_runs').select('*').eq('branch',state.branch).eq('month',previousMonth+'-01').maybeSingle();if(result.error)throw result.error;previous=result.data;}
      if(!previous)throw new Error('전월 급여대장이 없습니다.');
      await persist(P.copyRun(previous,state.month));state.notice='전월 기본급과 공제 설정을 불러왔습니다. 근무시간·일회성 수당·정산·지급 기록은 초기화했습니다. 직원별 내역을 검토해주세요.';state.error=false;return;
    }
    if(name==='status'){
      const previous=chosen();if(!previous)return;
      const next=P.clone(previous);
      if(next.status==='confirmed'){
        if(next.payments.some(p=>!p.voided))throw new Error('지급 기록을 먼저 정정한 뒤 확정을 해제해주세요.');
        if(!confirm('급여 확정을 해제하고 다시 작성할까요?'))return;next.status='draft';
      }else{P.validateRun(next,true);if(!confirm('직원별 급여를 확정할까요? 확정 후 지급 내역을 기록할 수 있습니다.'))return;next.status='confirmed';}
      await persist(next,previous);state.editor=null;state.notice=next.status==='confirmed'?'급여를 확정했습니다.':'확정을 해제했습니다.';state.error=false;return;
    }
    if(name==='payment'){const {run,entry}=findTarget(button);state.payment={runId:run.id,key:entry.employee_key};state.editor=null;return;}
    if(name==='close-payment'){state.payment=null;return;}
    if(name==='void-payment'){
      if(!confirm('이 지급 기록을 취소 상태로 정정할까요? 원래 기록은 남습니다.'))return;
      const previous=state.runs.find(r=>r.id===state.payment.runId),next=P.clone(previous),payment=next.payments.find(p=>p.id===button.dataset.payment);
      payment.voided=true;await persist(next,previous);return;
    }
    if(name==='audit'){
      const result=await sb.from('payroll_audit').select('id,created_at,revision,status,action').eq('run_id',chosen().id).order('created_at',{ascending:false}).limit(30);
      if(result.error)throw result.error;state.audit=result.data||[];return;
    }
    if(name==='close-audit'){state.audit=null;return;}
    if(name==='import'){document.getElementById('pr-files').click();return;}
    if(name==='close-import'){state.pending=null;return;}
    if(name==='save-import'){
      const pending=state.pending.runs.filter(r=>r.selected&&!state.runs.some(old=>old.branch===r.branch&&old.month===r.month));
      if(!pending.length)throw new Error('가져올 월을 선택해주세요.');
      const payload=pending.map(r=>{P.validateRun(r);return {branch:r.branch,month:r.month,status:'draft',entries:r.entries.map(e=>({...e,net:P.calculate(e).net})),payments:[]};});
      const result=await sb.from('payroll_runs').insert(payload).select();
      if(result.error)throw new Error(result.error.code==='23505'?'이미 등록한 월이 포함되어 저장하지 못했습니다. 새로고침 후 다시 선택해주세요.':result.error.message);
      const destination=pending.filter(r=>r.branch===state.branch).sort((a,b)=>b.month.localeCompare(a.month))[0]||pending.slice().sort((a,b)=>b.month.localeCompare(a.month))[0];
      state.month=destination.month.slice(0,7);state.branch=destination.branch;state.search='';state.allMonths=false;state.editor=null;state.payment=null;state.audit=null;
      state.pending=null;await loadRuns();state.notice=pending.length+'개월의 급여를 작성 중 상태로 가져왔습니다. 직원별 계산 내역을 검토해주세요.';state.error=false;return;
    }
    if(name==='export'){await exportFile();return;}
  }
  function updateEditor(target){
    if(!state.editor||state.editor.readonly)return;
    const entry=state.editor.entry;
    if(target.dataset.prField){const k=target.dataset.prField;entry[k]=target.type==='checkbox'?target.checked:target.type==='number'?(target.value===''?(k.startsWith('planned')?null:''):Number(target.value)):target.value;}
    else if(target.dataset.prItem!==undefined){const item=entry.items[+target.dataset.prItem],prop=target.dataset.prProp;if(item)item[prop]=prop==='label'?target.value:target.value===''?'':Number(target.value);}
    document.getElementById('pr-editor-breakdown').innerHTML=renderBreakdown(entry);
    try{document.getElementById('pr-editor-net').textContent=amount(P.calculate(entry).net);document.getElementById('pr-editor-error').textContent='';}
    catch(error){document.getElementById('pr-editor-net').textContent='확인 필요';document.getElementById('pr-editor-error').textContent=error.message;}
  }
  let xlsxPromise;
  async function xlsx(){
    if(window.XLSX)return window.XLSX;
    if(!xlsxPromise)xlsxPromise=new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';script.onload=()=>window.XLSX?resolve(window.XLSX):reject(new Error('엑셀 도구를 불러오지 못했습니다.'));script.onerror=()=>{xlsxPromise=null;script.remove();reject(new Error('엑셀 도구를 불러오지 못했습니다. 인터넷 연결을 확인해주세요.'));};document.head.appendChild(script);});
    return xlsxPromise;
  }
  async function importFiles(files){
    guard();const epoch=state.epoch,X=await xlsx(),runs=[],warnings=[];
    for(const file of files){
      if(file.size>10*1024*1024)throw new Error('파일은 각각 10MB 이하로 선택해주세요.');
      const wb=X.read(await file.arrayBuffer(),{type:'array',cellFormula:true,cellDates:false});
      const result=P.importWorkbook(wb,file.name,data.teachers);
      for(const run of result.runs){if(runs.some(r=>r.branch===run.branch&&r.month===run.month))throw new Error('같은 지점·월이 여러 파일에 포함되어 있습니다. 파일을 하나씩 선택해주세요.');run.selected=run.month.slice(0,7)<=today().slice(0,7);runs.push(run);}
      warnings.push(...result.warnings);
    }
    if(epoch!==state.epoch)return;
    state.pending={runs,warnings};state.notice='저장할 월을 선택해주세요. 미래 월은 기본 선택하지 않습니다.';state.error=false;
  }
  async function exportFile(){
    guard();const epoch=state.epoch,X=await xlsx(),runs=matches();if(epoch!==state.epoch)return;
    const rows=[['귀속월','지점','직원','직분','기본급','추가수당','근태차감','공제합계','환급','계산조정','실지급액','지급기록','잔액','상태','메모']];
    const payments=[['귀속월','지점','직원','지급일','지급액','구분·메모','기록상태']],items=[['귀속월','지점','직원','수당항목','금액','별도공제율(%)']];
    for(const run of runs)for(const e of run.entries){
      if(state.search&&!e.name.toLowerCase().includes(state.search.toLowerCase())&&!P.aliases(e.name).some(a=>a.includes(P.key(state.search))))continue;
      const c=P.calculate(e),sum=paid(run,e.employee_key);
      rows.push([run.month.slice(0,7),run.branch,e.name,e.position,c.base,c.extra,c.attendance,c.withheld,c.refund,c.adjustment,c.net,sum,c.net-sum,run.status==='draft'?'작성 중':'확정',e.note]);
      for(const p of run.payments.filter(p=>p.employee_key===e.employee_key))payments.push([run.month.slice(0,7),run.branch,e.name,p.date,p.amount,p.note||'',p.voided?'취소':'유효']);
      for(const item of e.items)items.push([run.month.slice(0,7),run.branch,e.name,item.label,item.amount,item.taxRate]);
    }
    if(rows.length===1)throw new Error('내보낼 급여 내역이 없습니다.');
    const wb=X.utils.book_new();
    for(const [name,values]of [['급여대장',rows],['수당상세',items],['지급내역',payments]]){
      const sheet=X.utils.aoa_to_sheet(values);sheet['!cols']=values[0].map((_,i)=>({wch:i===2?22:i===14?60:16}));
      for(const [address,cell]of Object.entries(sheet))if(!address.startsWith('!')&&cell.t==='n')cell.z='#,##0.######';
      X.utils.book_append_sheet(wb,sheet,name);
    }
    X.writeFile(wb,`급여대장_${state.branch}_${state.allMonths?state.month.slice(0,4):state.month}.xlsx`);
  }
  async function submit(form){
    if(form.dataset.prForm==='payment'){
      guard();const previous=state.runs.find(r=>r.id===state.payment.runId),next=P.clone(previous);
      if(next.status!=='confirmed')throw new Error('확정한 급여에만 지급을 기록할 수 있습니다.');
      const date=form.elements.date.value;if(date>today())throw new Error('미래 날짜를 실제 지급일로 기록할 수 없습니다.');
      next.payments.push({id:uid(),employee_key:state.payment.key,amount:Number(form.elements.amount.value),date,note:form.elements.note.value.trim(),voided:false});
      await persist(next,previous);state.notice='지급 내역을 저장했습니다.';state.error=false;
    }
  }
  function openTeacher(name){
    state.search=String(name||'');state.allMonths=true;
    const teacher=data.teachers.find(t=>t.name===name)||data.exited.find(t=>t.name===name);if(teacher&&['공릉','중계'].includes(teacher.branch))state.branch=teacher.branch;
    document.getElementById('profile-overlay').classList.remove('open');go('payroll');
  }
  function init(){
    state.month=today().slice(0,7);
    host().addEventListener('click',event=>{
      const button=event.target.closest('[data-pr-action]');if(!button||button.disabled)return;
      if(button.dataset.prAction==='import'){if(state.allowed&&!state.busy)document.getElementById('pr-files').click();return;}
      void withBusy(()=>handleAction(button));
    });
    host().addEventListener('submit',event=>{event.preventDefault();void withBusy(()=>submit(event.target));});
    host().addEventListener('input',event=>{if(event.target.dataset.prField||event.target.dataset.prItem!==undefined)updateEditor(event.target);});
    host().addEventListener('change',event=>{
      const target=event.target;
      if(target.dataset.prField){updateEditor(target);if(target.dataset.prField==='payType')render();return;}
      if(target.dataset.prImportIndex!==undefined){state.pending.runs[+target.dataset.prImportIndex].selected=target.checked;return;}
      if(target.id==='pr-files'){const files=Array.from(target.files||[]);if(files.length)void withBusy(()=>importFiles(files));return;}
      if(target.id==='pr-teacher'){
        const t=data.teachers.find(t=>String(t.id)===target.value);if(!t)return;
        const entry=state.editor.entry,asOf=state.month+'-01',history=(data.salaryHistory[t.name]||[]).filter(h=>h.date<=asOf).sort((a,b)=>b.date.localeCompare(a.date)||Number(b.id)-Number(a.id));
        entry.name=t.name;entry.employee_key='teacher:'+t.id;entry.position=t.position||'';
        const rate=currentSalaryAt(t,asOf);entry.payType=/\[시급\]/.test(history[0]?.reason||'')?'hourly':'monthly';entry.rate=entry.payType==='monthly'&&rate<10000?rate*10000:rate;render();return;
      }
      if(['pr-month','pr-branch','pr-search','pr-all-months'].includes(target.id)){
        if(state.editor&&!confirm('저장하지 않은 입력을 닫고 조회 조건을 바꿀까요?')){render();return;}
        state.editor=null;state.payment=null;state.audit=null;
        if(target.id==='pr-month'){try{P.month(target.value);}catch{render();return;}state.month=target.value;}
        if(target.id==='pr-branch')state.branch=target.value;
        if(target.id==='pr-search')state.search=target.value.trim();
        if(target.id==='pr-all-months')state.allMonths=target.checked;
        if(state.year!==state.month.slice(0,4))void withBusy(loadRuns);else render();
      }
    });
    render();
  }
  document.addEventListener('DOMContentLoaded',init);
  return {render,openTeacher,setSession,clearSession};
})();
