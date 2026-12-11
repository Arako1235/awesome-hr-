// Synthetic fixtures only. Run with: node --test leave.test.cjs
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const Leave=require('./leave-core.js');
const teacher=(start='2026-02-09',branch='공릉')=>({name:'Synthetic teacher',start,branch});
const record=(date,days=1,teacherName='Synthetic teacher')=>({teacher:teacherName,date,days});

test('Korean date remains correct across UTC midnight boundaries',()=>{
  assert.equal(Leave.today(new Date('2026-12-10T14:59:59Z')),'2026-12-10');
  assert.equal(Leave.today(new Date('2026-12-10T15:00:00Z')),'2026-12-11');
});
test('first year accrues only after completed months and stops at eleven',()=>{
  const t=teacher();
  for(const [date,quota] of [['2026-02-09',0],['2026-03-08',0],['2026-03-09',1],['2026-12-08',9],['2026-12-09',10],['2027-01-09',11],['2027-02-08',11]]){
    assert.equal(Leave.entitlement(t,date).quota,quota,date);
  }
  const e=Leave.entitlement(t,'2026-12-11');
  assert.equal(e.nextDate,'2027-01-09');assert.equal(e.nextQuota,11);
  assert.equal(Leave.entitlement(t,'2027-01-09').nextQuota,15);
});
test('annual entitlement starts at anniversary, increases every two years, and caps at 25',()=>{
  const t=teacher('2000-06-01');
  for(const [date,quota] of [['2001-06-01',15],['2002-06-01',15],['2003-05-31',15],['2003-06-01',16],['2004-06-01',16],['2005-06-01',17],['2020-06-01',24],['2021-06-01',25],['2030-06-01',25]]){
    assert.equal(Leave.entitlement(t,date).quota,quota,date);
  }
});
test('branch policies have identical accrual with distinct statutory and welfare labels',()=>{
  const a=Leave.entitlement(teacher('2024-09-01','공릉'),'2026-12-11');
  const b=Leave.entitlement(teacher('2024-09-01','중계'),'2026-12-11');
  assert.equal(a.quota,15);assert.equal(b.quota,15);
  assert.equal(a.policy,'법정 연차');assert.equal(b.policy,'복지 휴가');
});
test('hire anniversaries reset balances rather than January first',()=>{
  const t=teacher('2025-06-01'),leaves=[record('2026-05-31',1),record('2026-06-01',0.5),record('2026-09-10',1)];
  assert.equal(Leave.summary(t,leaves,'2026-05-31').used,1);
  const e=Leave.summary(t,leaves,'2026-12-11');
  assert.equal(e.quota,15);assert.equal(e.used,1.5);assert.equal(e.remaining,13.5);
  assert.equal(e.periodStart,'2026-06-01');assert.equal(e.periodEnd,'2027-05-31');
  assert.equal(Leave.summary(t,leaves,'2027-01-01').used,1.5);
  assert.equal(Leave.summary(t,leaves,'2027-06-01').used,0);
});
test('first-year usage does not reduce the next annual grant',()=>{
  const t=teacher('2026-08-01'),leaves=[record('2026-08-20',0.5),record('2026-12-10',1),record('2027-07-31',1)];
  assert.equal(Leave.summary(t,leaves,'2026-12-11').quota,4);
  assert.equal(Leave.summary(t,leaves,'2026-12-11').used,2.5);
  assert.equal(Leave.summary(t,leaves,'2027-08-01').remaining,15);
});
test('future reservations, half days and overuse remain visible and isolated to teacher/period',()=>{
  const t=teacher('2026-08-01');
  const leaves=[record('2026-07-31',1),record('2026-12-10',2),record('2027-01-10',2.5),record('2027-08-01',4),record('2026-12-10',9,'Other teacher'),record('invalid',5)];
  const e=Leave.summary(t,leaves,'2026-12-11');
  assert.equal(e.used,4.5);assert.equal(e.remaining,-0.5);
  assert.equal(Leave.summary(t,leaves,'2027-01-10').quota,5);
});
test('month-end and leap-day accrual use calendar periods without overflow',()=>{
  const monthEnd=teacher('2026-01-31');
  assert.equal(Leave.entitlement(monthEnd,'2026-02-28').quota,0);
  assert.equal(Leave.entitlement(monthEnd,'2026-03-01').quota,1);
  assert.equal(Leave.entitlement(monthEnd,'2026-03-31').quota,2);
  const leap=teacher('2024-02-29');
  assert.equal(Leave.entitlement(leap,'2025-02-28').quota,11);
  assert.equal(Leave.entitlement(leap,'2025-03-01').quota,15);
  assert.equal(Leave.entitlement(leap,'2028-02-29').quota,16);
});
test('missing, impossible dates and unknown branches do not fall back to fifteen days',()=>{
  for(const start of ['',null,'bad','2026-02-30'])assert.equal(Leave.entitlement(teacher(start),'2026-12-11').quota,null);
  assert.equal(Leave.entitlement(teacher('2026-02-01','unknown'),'2026-12-11').quota,null);
  assert.equal(Leave.entitlement(undefined,'2026-12-11').quota,null);
  assert.equal(Leave.entitlement(teacher('2027-01-01'),'2026-12-11').quota,0);
});

const html=readFileSync(__dirname+'/index.html','utf8');
test('leave screen renders calculated totals, period history and next grant without legacy quotas',()=>{
  const nodes=new Map(),get=id=>{if(!nodes.has(id))nodes.set(id,{innerHTML:'',textContent:''});return nodes.get(id);};
  const sandbox={LeaveCore:{...Leave,today:()=> '2026-12-11'},data:{teachers:[teacher('2025-06-01'),{...teacher('2026-04-13','중계'),name:'Other teacher'}],leaves:[record('2026-05-12'),record('2026-08-26')],leaveQuota:{'Synthetic teacher':12}},
    candidateEscape:value=>String(value??'').replaceAll('<','&lt;'),ini:()=> 'T',window:{setInterval(){}},document:{getElementById:get,querySelectorAll:()=>[],addEventListener(){}}};
  vm.createContext(sandbox);
  vm.runInContext(html.slice(html.indexOf('function leaveSummary('),html.indexOf('function pendingPromises')),sandbox);
  vm.runInContext(html.slice(html.indexOf('let leaveHistoryTeacher='),html.indexOf('function renderExited')),sandbox);
  sandbox.renderLeave();
  assert.match(get('lv-list').innerHTML,/발생 15일 · 사용·예정 1일/);
  assert.match(get('lv-list').innerHTML,/발생 7일/);
  assert.match(get('lv-list').innerHTML,/2026-06-01 ~ 2027-05-31/);
  assert.match(get('lv-list').innerHTML,/다음 발생 2027-06-01/);
  assert.match(sandbox.renderTeacherLeaveHistory('Synthetic teacher'),/총 1일 사용·예정/);
  assert.doesNotMatch(get('lv-quota-list').innerHTML,/<input/);
  assert.equal(get('lv-asof').textContent,'2026-12-11');
});
test('entry validation calculates allowance on the requested leave date',async()=>{
  const inputs={'lv-teacher':{value:'Synthetic teacher'},'lv-date':{value:'2027-06-01'},'lv-days':{value:'1'},'lv-reason':{value:'개인 사정'},'lv-deduct':{value:'no'},'lv-memo':{value:''}};
  let inserted;
  const sandbox={LeaveCore:Leave,data:{teachers:[teacher('2026-06-01')],leaves:Array.from({length:11},()=>record('2027-05-01'))},document:{getElementById:id=>inputs[id]},alert(){},confirm(){throw Error('Prior-period usage must not reduce the new grant');},sb:{from:()=>({insert:async value=>{inserted=value;return {};}})},loadAll:async()=>{},renderLeave(){}};
  vm.createContext(sandbox);
  vm.runInContext(html.slice(html.indexOf('function leaveSummary('),html.indexOf('function pendingPromises')),sandbox);
  vm.runInContext(html.slice(html.indexOf('async function saveLeave()'),html.indexOf('function renderRetention()',html.indexOf('async function saveLeave()'))),sandbox);
  await sandbox.saveLeave();assert.equal(inserted.leave_date,'2027-06-01');
});
test('an already-open screen recalculates on a Korean date change without editing inputs',()=>{
  let date='2026-12-12',tick,visible;
  const nodes=new Map(),get=id=>{if(!nodes.has(id))nodes.set(id,{innerHTML:'',textContent:'',value:'unsaved'});return nodes.get(id);};
  const sandbox={LeaveCore:{...Leave,today:()=>date},data:{teachers:[teacher('2026-04-13')],leaves:[]},candidateEscape:String,ini:()=> 'T',AppAuth:{isAuthorized:()=>true},
    window:{setInterval:callback=>{tick=callback;}},document:{hidden:false,getElementById:get,querySelectorAll:()=>[],addEventListener:(name,callback)=>{visible=callback;}}};
  vm.createContext(sandbox);
  vm.runInContext(html.slice(html.indexOf('function leaveSummary('),html.indexOf('function pendingPromises')),sandbox);
  vm.runInContext(html.slice(html.indexOf('let leaveHistoryTeacher='),html.indexOf('function renderExited')),sandbox);
  sandbox.renderLeave();assert.match(get('lv-list').innerHTML,/발생 7일/);
  date='2026-12-13';tick();assert.match(get('lv-list').innerHTML,/발생 8일/);
  date='2027-04-13';visible();assert.match(get('lv-list').innerHTML,/발생 15일/);
  assert.equal(get('lv-memo').value,'unsaved');
});
