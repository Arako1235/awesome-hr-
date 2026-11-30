// Synthetic payroll only. node --test *.test.cjs
const {test}=require('node:test');
const assert=require('node:assert/strict');
const P=require('./payroll-core.js');
const entry=(extra={})=>({...P.blankEntry('테스트 직원','test:1'),rate:3000000,...extra});
const run=(extra={})=>({branch:'공릉',month:'2026-11-01',status:'draft',entries:[entry()],payments:[],revision:0,...extra});
function workbook(headers,rows,name='26-11월'){
  const sheet={};headers.forEach((v,i)=>sheet[String.fromCharCode(67+i)+'3']={v});
  for(const [row,cells]of Object.entries(rows))for(const [col,value]of Object.entries(cells))sheet[col+row]=typeof value==='object'?value:{v:value};
  return {SheetNames:[name],Sheets:{[name]:sheet}};
}
const headers=['직분','성명','근무시간(h)','급여','근태차감','1대1수업/기타등록수당/트레이닝','비고','원천세or 4대보험','실지급액','1차지급','2차지급'];
test('salary and extra items keep separate deductions without double subtraction',()=>{
  const e=entry({items:[{label:'별도 수당',amount:100000,taxRate:3.3}],deduction:250000,attendance:10000,refund:5000});
  assert.equal(P.calculate(e).net,2841700);
  assert.equal(P.calculate(e).withheld,253300);
});
test('hourly, prorated and all rounding modes handle fractions and zero',()=>{
  assert.equal(P.calculate(entry({payType:'hourly',rate:10320,hours:27,rounding:'none',baseTaxRate:3.3})).net,269444.88);
  const e=entry({payType:'prorated',rate:1000000,days:1,daysInMonth:30});
  assert.equal(P.calculate(e).net,33333);
  assert.equal(P.calculate({...e,rounding:'ceil'}).net,33334);
  assert.equal(P.calculate(entry({rate:0})).net,0);
  assert.equal(P.won(100.5),101);assert.equal(P.won(100,'floor'),100);
  assert.equal(P.calculate(entry({rate:100.000001,baseTaxRate:.000001,rounding:'floor'})).net,99);
  assert.throws(()=>P.calculate({...e,days:31}),/일수/);
  assert.throws(()=>P.calculate(entry({rate:''})),/입력/);
  assert.throws(()=>P.calculate(entry({attendance:-1})),/양수/);
});
test('confirmation requires reviewed and integer results and unique employees',()=>{
  assert.throws(()=>P.validateRun(run({entries:[entry({reviewed:false})]}),true),/검토/);
  assert.throws(()=>P.validateRun(run({entries:[entry({rate:10.1,rounding:'none'})]}),true),/원 단위/);
  assert.throws(()=>P.validateRun(run({entries:[entry(),entry()]})),/두 번/);
  assert.throws(()=>P.validateRun(run({entries:[]}),true),/직원/);
  assert.equal(P.validateRun(run(),true).entries.length,1);
});
test('prior month copy clears exceptional amounts, review, source and all payments',()=>{
  const original=run({id:'old',status:'confirmed',payments:[{id:'p',amount:10000,employee_key:'test:1',date:'2026-11-01'}],entries:[entry({payType:'prorated',days:5,items:[{label:'상여',amount:50000,taxRate:0}],attendance:1000,refund:1,adjustment:1,note:'one-off',source:{net:1},plannedFirst:1,plannedSecond:2})]});
  const copied=P.copyRun(original,'2026-12');
  assert.equal(copied.entries[0].rate,3000000);assert.equal(copied.entries[0].payType,'monthly');
  for(const prop of ['attendance','refund','adjustment','hours','days'])assert.equal(copied.entries[0][prop],0);
  assert.equal(copied.entries[0].reviewed,false);assert.equal(copied.entries[0].source,null);
  assert.deepEqual(copied.entries[0].items,[]);assert.deepEqual(copied.payments,[]);
  assert.equal(copied.entries[0].plannedFirst,null);assert.equal(original.payments.length,1);
});
test('payments validate splits, overpayment, duplicate IDs, voids and impossible dates',()=>{
  const r=run({entries:[entry({rate:100})],payments:[{id:'p1',employee_key:'test:1',amount:60,date:'2026-11-01'},{id:'p2',employee_key:'test:1',amount:40,date:'2026-11-02'}]});
  assert.doesNotThrow(()=>P.validatePayments(r));
  r.payments[1].amount=41;assert.throws(()=>P.validatePayments(r),/보다 큽니다/);
  r.payments[1].voided=true;assert.doesNotThrow(()=>P.validatePayments(r));
  r.payments[1].id='p1';assert.throws(()=>P.validatePayments(r),/중복/);
  assert.equal(P.date('2026-02-30'),false);assert.equal(P.date('2024-02-29'),true);
});
test('affine parser supports workbook SUM ranges and rejects executable formulas',()=>{
  const m=P.affine('=SUM(F6:G6,I6)-K6+H6*0.967+1');
  assert.deepEqual(m,{c:1,t:{F6:1,G6:1,I6:1,K6:-1,H6:0.967}});
  assert.deepEqual(P.affine('SUM(H5:I5)*0.967').t,{H5:0.967,I5:0.967});
  for(const f of ['fetch("https://example.test")','HYPERLINK("file")','F6*G6','F6/0','(()=>1)()','SUM(F6:G6);alert(1)'])assert.throws(()=>P.affine(f));
});
test('import preserves original net and planned splits without creating paid records',()=>{
  const wb=workbook(headers,{4:{C:'강사',D:'테스트 직원',F:3000000,G:'-',H:100000,I:'메모',J:250000,K:{v:2846700,f:'SUM(F4:G4)-J4+H4*0.967'},L:2750000,M:96700}});
  const imported=P.importWorkbook(wb,'공릉 급여.xlsx').runs[0],e=imported.entries[0];
  assert.equal(P.calculate(e).net,2846700);assert.equal(e.items[0].taxRate,3.3);assert.equal(e.deduction,250000);
  assert.equal(e.plannedFirst,2750000);assert.equal(e.plannedSecond,96700);
  assert.deepEqual(imported.payments,[]);assert.equal(imported.status,'draft');assert.equal(e.reviewed,false);
});
test('import uses labels when special month columns shift and preserves refunds and bonuses',()=>{
  const hd=['직분','성명','근무시간(h)','급여','트레이닝/미팅','등록보너스','1월training fee','비고','원천세or 4대보험','연말정산환급','실지급액','1차지급','2차지급'];
  const wb=workbook(hd,{4:{D:'테스트 직원',F:2000000,G:'-',H:30000,I:100000,K:100000,L:20000,M:{v:2045710,f:'F4-K4+L4+SUM(H4:I4)*0.967'},N:1920000,O:125710}},'26-2월');
  const e=P.importWorkbook(wb,'중계 급여.xlsx').runs[0].entries[0];
  assert.equal(P.calculate(e).net,2045710);assert.equal(e.refund,20000);assert.equal(e.items.length,2);assert.equal(e.adjustment,0);
});
test('import recovers hourly and full-month rates and preserves original fractional results',()=>{
  let wb=workbook(headers,{4:{D:'테스트 직원',E:27,F:{v:278640,f:'10320*E4'},J:9195.12,K:{v:269444.88,f:'F4*0.967'}}});
  let e=P.importWorkbook(wb,'공릉.xlsx').runs[0].entries[0];
  assert.equal(e.payType,'hourly');assert.equal(e.rate,10320);assert.equal(e.hours,27);assert.equal(P.calculate(e).net,269444.88);assert.equal(e.deduction,0);
  wb=workbook(headers,{4:{D:'테스트 직원',F:{v:100000,f:'3000000/30*1'},J:0,K:{v:100000,f:'F4-J4'}}});
  const r=P.importWorkbook(wb,'공릉.xlsx').runs[0];e=r.entries[0];
  assert.equal(e.payType,'prorated');assert.equal(e.rate,3000000);assert.equal(P.calculate(e).net,100000);
  assert.equal(P.calculate(P.copyRun(r,'2026-12').entries[0]).net,3000000);
});
test('unlabelled amounts and unsupported formulas become visible review items',()=>{
  const wb=workbook(headers,{4:{D:'테스트 직원',F:3000000,J:100000,K:{v:2900000,f:'IF(F4>0,F4-J4,0)'},N:12345}});
  const e=P.importWorkbook(wb,'중계.xlsx').runs[0].entries[0];
  assert.equal(P.calculate(e).net,2900000);assert.ok(e.source.issues.some(v=>v.includes('표 밖 N4')));assert.ok(e.source.issues.some(v=>v.includes('직접 확인')));
  assert.throws(()=>P.importWorkbook(wb,'모르는지점.xlsx'),/파일명/);
});
test('negative source deduction is a refund instead of an invalid negative deduction',()=>{
  const wb=workbook(headers,{4:{D:'테스트 직원',F:2000000,J:-10000,K:{v:2010000,f:'F4-J4'}}});
  const e=P.importWorkbook(wb,'공릉.xlsx').runs[0].entries[0];
  assert.equal(e.deduction,0);assert.equal(e.refund,10000);assert.equal(P.calculate(e).net,2010000);
});
test('an unused source allowance is flagged as an adjustment instead of a fabricated tax',()=>{
  const wb=workbook(headers,{4:{D:'테스트 직원',F:2000000,H:100000,J:100000,K:{v:1900000,f:'F4-J4'}}});
  const e=P.importWorkbook(wb,'중계.xlsx').runs[0].entries[0];
  assert.equal(e.items[0].taxRate,0);assert.equal(e.adjustment,-100000);assert.equal(P.calculate(e).net,1900000);
  assert.ok(e.source.issues.some(v=>v.includes('포함되지 않은')));
});
test('current and historical names can match one employee without conflating ambiguous names',()=>{
  const teachers=[{id:1,name:'Test 테스트',branch:'공릉'}];
  assert.equal(P.employeeKey('테스트 (Test)',teachers,'공릉'),'teacher:1');
  assert.equal(P.employeeKey('테스트 (Test)',teachers,'중계'),'name:테스트test');
});
