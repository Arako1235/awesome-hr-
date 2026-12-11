// Synthetic fixtures only. Run with: node --test employment.test.cjs
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const Employment=require('./employment-core.js'),Leave=require('./leave-core.js');
const teacher=(extra={})=>({id:71,name:'Synthetic teacher',branch:'공릉',start:'2018-05-01',end:'2026-12-31',plannedExitDate:'2026-12-31',plannedExitReason:'계약 만료 후 미갱신',plannedExitNote:'Handover',...extra});
const native={id:71,name:'Archived teacher',exitDate:'2025-10-01',months:12,reason:'기타'};
test('planned last employment date is inclusive and expiry alone never retires someone',()=>{
  const t=teacher(),other=teacher({id:72,name:'Contract expiry only',plannedExitDate:null});
  for(const date of ['2026-12-11','2026-12-31'])assert.equal(Employment.project([t,other],[],date).teachers.length,2);
  const result=Employment.project([t,other],[native],'2027-01-01');
  assert.equal(result.teachers.length,1);assert.equal(result.teachers[0].id,72);
  assert.equal(result.exited.length,2);assert.equal(result.exited[1].id,'planned-71');
  assert.equal(result.exited[1].sourceTeacherId,71);assert.equal(result.exited[1].exitDate,'2027-01-01');
  assert.equal(t.id,71);assert.equal(t.exitDate,undefined);
});
test('classification remains stable after long offline gaps and is reversible',()=>{
  const records=[teacher()];
  for(let i=0;i<3;i++)assert.equal(Employment.project(records,[native],'2029-01-01').exited.length,2);
  const canceled=[teacher({plannedExitDate:null})];
  assert.equal(Employment.project(canceled,[native],'2029-01-01').teachers.length,1);
  assert.equal(Employment.project(canceled,[native],'2029-01-01').exited.length,1);
});
test('plan validation rejects missing/impossible dates, pre-hire dates and candidates',()=>{
  for(const date of ['',null,'bad','2026-02-30','2018-04-30'])assert.ok(Employment.validate(teacher(),date));
  assert.ok(Employment.validate(teacher({branch:'potential'}),'2026-12-31'));
  assert.equal(Employment.validate(teacher(),'2026-12-31'),null);
});
test('source identity is retained for payroll and salary edits without colliding with archived IDs',()=>{
  const planned=Employment.project([teacher()],[native],'2027-01-01').exited[1];
  assert.deepEqual(Employment.storage(planned,false),{table:'teachers',id:71});
  assert.deepEqual(Employment.storage(native,false),{table:'exited_teachers',id:71});
  assert.deepEqual(Employment.storage(teacher(),true),{table:'teachers',id:71});
  assert.equal(Employment.forPayroll([teacher()],'2026-12').length,1);
  assert.equal(Employment.forPayroll([teacher()],'2027-01').length,0);
  assert.equal(Employment.forPayroll([teacher({plannedExitDate:null})],'2027-01').length,1);
});
test('leave allowance freezes on the last employment date without prorating or future grants',()=>{
  const t=teacher(),records=[{teacher:t.name,date:'2026-05-22',days:1},{teacher:t.name,date:'2026-07-07',days:1},{teacher:t.name,date:'2027-01-02',days:4}];
  for(const asOf of ['2026-12-11','2026-12-31','2027-01-01','2028-12-31']){
    const result=Leave.summary(t,records,asOf);
    assert.equal(result.quota,18);assert.equal(result.used,2);assert.equal(result.remaining,16);
    assert.equal(result.nextDate,null);assert.equal(result.periodEnd,'2026-12-31');
  }
  assert.equal(Leave.summary(t,records,'2027-01-01').ended,true);
});
test('leaving before first anniversary never creates the fifteen-day grant',()=>{
  const t=teacher({start:'2026-01-01'});
  assert.equal(Leave.entitlement(t,'2027-01-01').quota,11);
  assert.equal(Leave.entitlement({...t,plannedExitDate:'2027-01-01'},'2027-01-02').quota,15);
  assert.equal(Leave.entitlement({...t,plannedExitDate:'2026-02-30'},'2026-12-11').quota,null);
});

const html=readFileSync(__dirname+'/index.html','utf8');
const helpers=html.slice(html.indexOf('function applyEmploymentPlans()'),html.indexOf('function renderExited()'));
function setup(date='2026-12-11'){
  const nodes=new Map(),node=id=>{if(!nodes.has(id))nodes.set(id,{innerHTML:'',textContent:'',value:'',disabled:false});return nodes.get(id);};
  const state={writes:[],fail:false,records:[teacher()],date};
  const query={update(values){state.pending=values;return this;},eq(key,value){state.writes.push(['eq',key,value]);return this;},is(key,value){state.writes.push(['is',key,value]);return this;},select(){return this;},async single(){
    if(state.fail)return {error:{message:'conflict'}};
    state.records[0]={...state.records[0],plannedExitDate:state.pending.planned_exit_date,plannedExitReason:state.pending.planned_exit_reason,plannedExitNote:state.pending.planned_exit_note};
    return {data:{id:71,planned_exit_date:state.pending.planned_exit_date}};
  }};
  const sandbox={data:{teacherRecords:state.records,archivedTeachers:[native],teachers:[],exited:[],employmentLoaded:true,leaves:[]},
    EmploymentCore:{...Employment,project:(r,a)=>Employment.project(r,a,state.date),isEnded:t=>Employment.isEnded(t,state.date)},
    LeaveCore:{...Leave,today:()=>state.date,summary:(t,r)=>Leave.summary(t,r,state.date)},candidateEscape:value=>String(value??'').replaceAll('<','&lt;'),
    document:{getElementById:node},sb:{from:table=>{assert.equal(table,'teachers');return query;}},render(){sandbox.applyEmploymentPlans();},
    async loadAll(){sandbox.data.teacherRecords=state.records;},openProfile(){}};
  vm.createContext(sandbox);vm.runInContext(helpers,sandbox);sandbox.applyEmploymentPlans();
  return {s:sandbox,node,state};
}
test('pending and completed plan UI distinguishes active staff and final balances',()=>{
  const t=setup();t.s.renderExitPlans();assert.match(t.node('exit-plan-list').innerHTML,/2026-12-31까지 재직/);
  assert.equal(t.s.data.teachers.length,1);
  t.state.date='2027-01-01';assert.equal(t.s.applyEmploymentPlans(),true);
  assert.equal(t.s.data.teachers.length,0);assert.equal(t.s.data.exited.length,2);
  const record=t.s.data.exited[1],out=t.s.plannedExitRecord(record);
  assert.match(out,/2027-01-01부터 퇴사/);assert.match(out,/최종 연차 잔여 18일/);
  assert.doesNotMatch(out,/deleteExited/);
  t.s.renderExitPlans();assert.match(t.node('exit-plan-list').innerHTML,/등록된 퇴사 예정이 없습니다/);
});
test('saving validates first and writes a plan without moving or deleting teacher/history rows',async()=>{
  const t=setup();t.node('xp-teacher').value='71';t.node('xp-date').value='2017-01-01';
  await t.s.saveExitPlan();assert.equal(t.state.writes.length,0);
  t.node('xp-date').value='2026-12-30';t.node('xp-reason').value='개인 사정';t.node('xp-note').value='Updated';
  await t.s.saveExitPlan();assert.equal(t.state.pending.planned_exit_date,'2026-12-30');
  assert.match(t.node('xp-message').textContent,/2026-12-31부터 퇴사/);
  assert.equal(t.s.data.teachers.length,1);assert.equal(t.node('xp-save').disabled,false);
  assert.ok(t.state.writes.some(row=>row[1]==='planned_exit_date'&&row[2]==='2026-12-31'));
});
test('write failures never report success or change local plan',async()=>{
  const t=setup();t.state.fail=true;t.node('xp-teacher').value='71';t.node('xp-date').value='2026-12-30';t.node('xp-reason').value='개인 사정';t.node('xp-note').value='';
  await t.s.saveExitPlan();assert.match(t.node('xp-message').textContent,/저장 실패/);
  assert.equal(t.state.records[0].plannedExitDate,'2026-12-31');assert.equal(t.node('xp-save').disabled,false);
});
test('new plan registration compares a null previous value and cancellation restores active classification',async()=>{
  const t=setup('2027-01-01');
  t.state.records[0]=teacher({plannedExitDate:null});t.s.applyEmploymentPlans();
  t.node('xp-teacher').value='71';t.node('xp-date').value='2026-12-31';t.node('xp-reason').value='계약 만료 후 미갱신';t.node('xp-note').value='';
  await t.s.saveExitPlan();assert.ok(t.state.writes.some(row=>row[0]==='is'&&row[1]==='planned_exit_date'&&row[2]===null));
  assert.equal(t.s.data.teachers.length,0);assert.equal(t.s.data.exited.length,2);
  assert.equal(t.s.data.exited[1].rehire,null);
  t.s.fillExitPlan=()=>{};
  await t.s.cancelExitPlan(71);
  assert.equal(t.s.data.teachers.length,1);assert.equal(t.s.data.exited.length,1);
  assert.equal(t.state.records[0].plannedExitDate,null);assert.match(t.node('xp-message').textContent,/취소했습니다/);
});
test('all changed browser scripts parse',()=>{
  for(const script of html.matchAll(/<script>([\s\S]*?)<\/script>/g))new vm.Script(script[1]);
  new vm.Script(readFileSync(__dirname+'/employment-core.js','utf8'));
  new vm.Script(readFileSync(__dirname+'/payroll.js','utf8'));
});
