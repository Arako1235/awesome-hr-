// Synthetic fixtures only. Run with: node --test hiring.test.cjs
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const Hiring=require('./hiring-core.js'),Leave=require('./leave-core.js'),Employment=require('./employment-core.js'),Payroll=require('./payroll-core.js');
const positions=['풀타임강사','파트타임강사'];
const candidate=(extra={})=>({id:91,name:'Synthetic candidate',branch:'potential',position:'풀타임강사',start:'2026-08-01',baseSalary:250,salary:250,memo:'Recruiting notes',phone:'synthetic-phone',birth:'1990-01-01',...extra});
const form=(extra={})=>({branch:'공릉',position:'풀타임강사',start:'2027-01-04',end:'2028-01-03',salary:'270',openEnded:false,...extra});
test('conversion updates employment fields on the existing identity and preserves personal notes',()=>{
  const t=candidate(),patch=Hiring.prepare(t,form(),positions,[t,{id:1,branch:'공릉',name:'Other',sort_order:4}]);
  assert.equal(patch.sort_order,5);assert.equal(patch.start_date,'2027-01-04');assert.equal(patch.base_salary,270);
  for(const key of ['id','name','memo','phone','birth'])assert.equal(Object.hasOwn(patch,key),false,key);
  assert.equal(t.branch,'potential');assert.equal(t.start,'2026-08-01');
  assert.equal(patch.planned_exit_date,null);
});
test('validation rejects malformed contracts, wrong branches and duplicate identities before writes',()=>{
  for(const changes of [{branch:''},{branch:'potential'},{position:''},{position:'unknown'},{start:'2027-02-30'},{end:'2026-12-31'},{end:''},{salary:'-1'},{salary:'2500000'},{salary:'2.5'},{salary:'invalid'}]){
    assert.throws(()=>Hiring.prepare(candidate(),form(changes),positions),Error);
  }
  assert.throws(()=>Hiring.prepare(candidate({branch:'공릉'}),form(),positions),/Potential/);
  assert.throws(()=>Hiring.prepare(candidate(),form(),positions,[candidate({id:92,branch:'중계'})]),/이미 등록/);
});
test('open-ended contracts and unknown initial monthly salary are represented explicitly',()=>{
  const patch=Hiring.prepare(candidate(),form({openEnded:true,end:'',salary:''}),positions);
  assert.equal(patch.end_date,null);assert.equal(patch.salary,0);
});
test('default one-year term handles New Year, month ends and leap days',()=>{
  assert.equal(Hiring.defaultEnd('2027-01-01'),'2027-12-31');
  assert.equal(Hiring.defaultEnd('2026-01-31'),'2027-01-30');
  assert.equal(Hiring.defaultEnd('2024-02-29'),'2025-02-28');
  assert.equal(Hiring.defaultEnd('2027-02-30'),'');
});
test('new hire connects the same ID to payroll and starts leave from the actual contract date',()=>{
  const patch=Hiring.prepare(candidate(),form(),positions),t={...candidate(),branch:patch.branch,start:patch.start_date,baseSalary:patch.base_salary};
  assert.equal(Payroll.employeeKey(t.name,[t],t.branch),'teacher:91');
  assert.equal(Employment.forPayroll([t],'2026-12').length,0);
  assert.equal(Employment.forPayroll([t],'2027-01').length,1);
  assert.equal(Leave.entitlement(t,'2026-12-11').quota,0);
  assert.equal(Leave.entitlement(t,'2027-02-04').quota,1);
  assert.equal(Leave.entitlement(t,'2028-01-04').quota,15);
});

const html=readFileSync(__dirname+'/index.html','utf8');
const handlers=html.slice(html.indexOf('let candidateHireBusy='),html.indexOf('function renderPotentialView'));
function setup({failure=false,loadFailure=false,gate=null}={}){
  const nodes=new Map(),node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',textContent:'',innerHTML:'',hidden:false,disabled:false,checked:false,dataset:{},focus(){},classList:{contains:()=>true}});return nodes.get(id);};
  const state={row:candidate(),writes:0,filters:[],opened:null};
  const sb={from(table){assert.equal(table,'teachers');return {
    update(patch){state.patch=patch;return this;},eq(key,value){state.filters.push([key,value]);return this;},select(){return this;},async single(){
      state.writes++;if(gate)await gate;
      if(failure)return {error:{message:'network failed'}};
      if(state.row.branch!=='potential')return {error:{code:'PGRST116',message:'No row'}};
      state.row={...state.row,...state.patch};return {data:{id:state.row.id,name:state.row.name,branch:state.row.branch}};
    }
  };}};
  const s={data:{teachers:[candidate()],teacherRecords:[candidate()],positions,potentialBoard:{entries:{'91':{availability:'Recruiting details'}},order:{available:['91']}}},
    currentProfileTeacher:'Synthetic candidate',candidateUndo:{},candidateNotice:'',HiringCore:Hiring,LeaveCore:{...Leave,today:()=> '2026-12-11'},
    candidateEscape:value=>String(value??'').replaceAll('"','&quot;'),document:{getElementById:node},sb,
    async loadAll(){if(loadFailure)throw Error('Reload failed');s.data.teachers=[{...state.row,start:state.row.start_date,end:state.row.end_date,baseSalary:state.row.base_salary}];s.data.teacherRecords=s.data.teachers;},
    render(){},go(page){state.page=page;},openProfile(name){state.opened=name;}};
  vm.createContext(s);vm.runInContext(handlers,s);s.resetCandidateHire(s.data.teachers[0]);s.showCandidateHire();
  function fill(){for(const [id,value]of Object.entries({'ph-branch':'공릉','ph-position':'풀타임강사','ph-start':'2027-01-04','ph-end':'2028-01-03','ph-salary':'270'}))node(id).value=value;}
  return {s,state,node,fill};
}
test('form defaults to today rather than stale availability date and preserves custom contract end',()=>{
  const t=setup();assert.equal(t.node('ph-start').value,'2026-12-11');assert.equal(t.node('ph-end').value,'2027-12-10');
  t.node('ph-start').value='2027-01-04';t.s.setCandidateHireStart();assert.equal(t.node('ph-end').value,'2028-01-03');
  t.node('ph-end').value='2027-12-31';t.node('ph-start').value='2027-01-05';t.s.setCandidateHireStart();assert.equal(t.node('ph-end').value,'2027-12-31');
  t.node('ph-open-ended').checked=true;t.s.toggleCandidateHireEnd();assert.equal(t.node('ph-end').disabled,true);
});
test('successful registration updates one row, preserves data and opens the ordinary teacher profile',async()=>{
  const t=setup();t.fill();await t.s.hireCandidate();
  assert.equal(t.state.writes,1);assert.equal(t.state.row.id,91);assert.equal(t.state.row.memo,'Recruiting notes');assert.equal(t.state.row.phone,'synthetic-phone');
  assert.ok(t.state.filters.some(([key,value])=>key==='branch'&&value==='potential'));
  assert.equal(t.state.opened,'Synthetic candidate');assert.equal(t.state.page,'teachers');
  assert.match(t.node('profile-hire-result').textContent,/공릉 강사로 등록.*입사 예정 2027-01-04/);
  assert.equal(t.s.data.potentialBoard.entries['91'].availability,'Recruiting details');
  await t.s.hireCandidate();assert.equal(t.state.writes,1);
});
test('validation and cancel leave the potential candidate untouched',async()=>{
  const t=setup();await t.s.hireCandidate();assert.equal(t.state.writes,0);assert.match(t.node('ph-result').textContent,/지점/);
  t.s.cancelCandidateHire();assert.equal(t.node('ph-form').hidden,true);assert.equal(t.state.row.branch,'potential');
});
test('double submit is suppressed while the atomic candidate-only update is pending',async()=>{
  let release;const gate=new Promise(resolve=>{release=resolve;}),t=setup({gate});t.fill();
  const first=t.s.hireCandidate();await t.s.hireCandidate();assert.equal(t.state.writes,1);release();await first;
  assert.equal(t.state.writes,1);
});
test('failed writes and saved-but-reload-failed outcomes are clearly distinguished',async()=>{
  const failed=setup({failure:true});failed.fill();await failed.s.hireCandidate();
  assert.equal(failed.state.row.branch,'potential');assert.match(failed.node('ph-result').textContent,/전환 실패/);assert.equal(failed.state.opened,null);
  const saved=setup({loadFailure:true});saved.fill();await saved.s.hireCandidate();
  assert.equal(saved.state.row.branch,'공릉');assert.match(saved.node('ph-result').textContent,/전환은 저장되었습니다/);assert.equal(saved.node('ph-save').disabled,true);
});
test('potential board removes converted identity from visible ordering without losing recruiting metadata',()=>{
  const board={entries:{91:{status:'available',availability:'Prior contact'}},order:{available:['91']}};
  const s={data:{potentialBoard:board,teachers:[candidate({branch:'공릉'})]},CANDIDATE_CATEGORIES:{available:'즉시가능',later:'추후가능',unavailable:'현재불가',unknown:'미확인'}};
  vm.createContext(s);vm.runInContext(html.slice(html.indexOf('function candidateNormalize('),html.indexOf('function candidateMoved(')),s);
  const result=s.candidateNormalize();assert.equal(result.order.available.length,0);assert.equal(result.entries['91'].availability,'Prior contact');
});
test('future hires stay out of current headcount and salary totals until their actual start',()=>{
  const nodes=new Map(),s={data:{teachers:[candidate({branch:'공릉',start:'2027-01-04'}),candidate({id:1,name:'Active',branch:'공릉',start:'2026-01-01'})]},salaryDateKST:()=> '2026-12-11',sc:()=> 'safe',pendingPromises:()=>0,currentSalaryAt:()=>270,
    document:{getElementById:id=>{if(!nodes.has(id))nodes.set(id,{textContent:''});return nodes.get(id);}}};
  vm.createContext(s);vm.runInContext(html.slice(html.indexOf('function renderDash(){'),html.indexOf('  // 재직 강사만 포함하며'))+'\n}',s);
  s.renderDash();assert.equal(nodes.get('m-total').textContent,1);assert.equal(nodes.get('m-sal-1').textContent,'270만원');
});
test('changed scripts parse and hiring form remains hidden until opened',()=>{
  for(const script of html.matchAll(/<script>([\s\S]*?)<\/script>/g))new vm.Script(script[1]);
  new vm.Script(readFileSync(__dirname+'/hiring-core.js','utf8'));
  assert.match(html,/#ph-form\[hidden\]/);
});
