const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const core=require('./contract-core.js');
const hiring=require('./hiring-core.js');
const page=readFileSync(__dirname+'/index.html','utf8');
const date='2027-05-02';
function worker(overrides={}){
  const contract=core.fromRow({contract_type:'fixed',end_date:'2027-05-31',...overrides});
  return {id:11,branch:'공릉',name:'Example',start:'2020-02-01',status:'safe',end:contract.end_date,contract};
}
const year={salary_period_start:'2026-06-01',salary_period_end:'2027-05-31'};

test('open-ended employment creates only a salary review and never a departure warning',()=>{
  const employee=worker({contract_type:'indefinite',...year});
  const schedule=core.schedule([employee],date);
  assert.equal(schedule.all.length,1);
  assert.equal(schedule.soon[0].kind,'pay');assert.equal(schedule.soon[0].days,29);
  const ctx={dU:()=>1};
  vm.runInNewContext(page.slice(page.indexOf('function sc(t)'),page.indexOf('function workDays(')),ctx);
  assert.equal(ctx.sc(employee),'safe');assert.equal(ctx.sc(worker()),'safe');
  for(const status of ['warn','danger'])assert.equal(ctx.sc({...employee,status}),status);
  assert.doesNotMatch(page,/계약 만료 임박|30일 내 계약 만료|계약 만료 일정/);
});
test('two separate documents respect planned dates, status, independent completion and past reminders',()=>{
  const person=worker({...year,pay_document_stage:'agreed',pay_document_due:'2027-04-28'});
  const current=core.schedule([person],date);
  assert.deepEqual(current.pending.map(d=>[d.kind,d.days,d.planned]),[['pay',-4,true],['work',29,false]]);
  assert.equal(current.past[0].status,'협의 완료');
  assert.equal(current.soon.length,1);
  person.contract.pay_document_stage='signed';
  const later=core.schedule([person],date);
  assert.equal(later.past.length,0);assert.equal(later.signed.length,1);assert.equal(later.pending[0].kind,'work');
});
test('30-day boundary is inclusive and ignores candidates, future hires and exits',()=>{
  const t=worker();
  assert.equal(core.schedule([t],'2027-04-30').soon.length,0);
  assert.equal(core.schedule([t],'2027-05-01').soon.length,1);
  assert.equal(core.schedule([t],'2027-05-31').soon.length,1);
  assert.equal(core.schedule([t],'2027-06-01').past.length,1);
  assert.equal(core.schedule([{...t,branch:'potential'},{...t,start:'2027-05-15'},{...t,exitDate:'2027-04-15'}],date).all.length,0);
  assert.equal(core.documents(worker({contract_type:'indefinite',end_date:null}),date).length,0);
});
test('periods validate independently and open-ended conversion only clears employment deadlines',()=>{
  const source=worker({...year,work_document_due:date,work_document_stage:'drafted',pay_document_stage:'agreed'}).contract;
  const c=core.validate({...source,contract_type:'indefinite'});
  assert.equal(c.end_date,null);assert.equal(c.work_document_stage,null);assert.equal(c.work_document_due,null);
  assert.equal(c.pay_document_stage,'agreed');assert.equal(c.salary_period_end,year.salary_period_end);
  for(const change of [{end_date:null},{contract_start:'2027-06-01'},{salary_period_start:null},
    {salary_period_end:'2026-05-31'},{salary_period_end:'2027-02-29'},{pay_document_stage:'other'},{contract_type:'wrong'}]){
    assert.throws(()=>core.validate({...source,...change}));
  }
});
test('only schedule fields are written, with the original values checked for concurrent changes',async()=>{
  const employee=worker();
  let change,filters={},stale=false;
  const db={from(table){assert.equal(table,'teachers');return {
    update(patch){change=patch;return this;},eq(key,v){filters[key]=v;return this;},is(key,v){filters[key]=v;return this;},
    select(){return this;},async maybeSingle(){return {data:stale?null:{id:employee.id,...change}};}
  };}};
  const next={...employee.contract,...year,contract_type:'indefinite',start_date:'2000-01-01',salary:100,status:'warn'};
  const saved=await core.update(db,employee,next);
  assert.equal(saved.end_date,null);
  assert.deepEqual(filters,{id:employee.id,branch:employee.branch,...employee.contract});
  assert.deepEqual(Object.keys(change),core.columns);assert.equal(employee.start,'2020-02-01');
  stale=true;await assert.rejects(core.update(db,employee,next),/새로고침/);
});
test('a new hire can use either employment type and always remains linked to the same teacher',()=>{
  for(const openEnded of [true,false]){
    const patch=hiring.prepare({id:12,branch:'potential',name:'Example'},
      {branch:'중계',start:date,end:'2028-05-01',openEnded,salary:'',position:'Test'},['Test']);
    assert.equal(patch.contract_type,openEnded?'indefinite':'fixed');
    assert.equal(patch.contract_start,date);assert.equal(patch.end_date,openEnded?null:'2028-05-01');
  }
});
test('the profile shows the contract start separately from hire date, and the timeline omits signed items from the queue',()=>{
  const t=worker({...year,contract_type:'indefinite',end_date:null,contract_start:'2024-07-01',pay_document_stage:'signed'});
  const dom={};const ctx={ContractCore:core,candidateEscape:v=>String(v??''),data:{teachers:[t]},LeaveCore:require('./leave-core.js'),
    document:{getElementById:k=>dom[k]??={}}};
  vm.runInNewContext(readFileSync(__dirname+'/contract-ui.js','utf8'),ctx);
  const markup=ctx.contractInfo(t);
  assert.match(markup,/무기계약/);assert.match(markup,/2024-07-01/);assert.doesNotMatch(markup,/2020-02-01/);
  ctx.renderContract();assert.equal(dom['ct-signed'].textContent,'1건');
  assert.match(dom['contract-timeline'].innerHTML,/남은 작성·갱신 일정이 없습니다/);
});
