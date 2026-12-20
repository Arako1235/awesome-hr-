const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const P=require('./payroll-core.js'),H=require('./staff-history.js'),W=require('./staff-work.js');
const t={id:41,name:'Sample 가상인',start:'2024-12-25',branch:'공릉'};
const entry=(name='가상인',id='teacher:41')=>({...P.blankEntry(name,id),rate:2000,items:[{label:'수당',amount:250,taxRate:0}],deduction:50});
const run=(month,status='draft',branch='공릉')=>({month:month+'-01',status,branch,entries:[entry()],payments:[]});
const payment={employee_key:'teacher:41',date:'2025-01-05',amount:1200};
test('one teacher ID joins months across campuses and a rename, keeping every gap and ignoring future months',()=>{
  const a=run('2024-12','confirmed','중계');a.payments=[payment,{...payment,voided:true},{...payment,employee_key:'teacher:9'}];
  const [p]=H.catalog([t],[run('2025-05'),run('2025-02'),a]);
  const timeline=H.timeline(p,'2025-03-07');
  assert.deepEqual(timeline.map(v=>v.month),['2025-03','2025-02','2025-01','2024-12']);
  assert.deepEqual(H.totals(timeline),{months:2,missing:2,drafts:1,net:2200,paid:1200});
  assert.equal(timeline[3].rows[0].state,'일부 지급');
  assert.equal(timeline[1].rows[0].state,'작성 중');
  assert.equal(timeline[1].rows[0].paid,null);
  const [,payments]=H.sheets(timeline,t.name)[1];
  assert.equal(payments[1][4],1200);
  assert.equal(payments[2][5],'취소');
});
test('unlinked names and archived IDs never attach by coincidence',()=>{
  const a=run('2024-12'),b=run('2024-12','draft','중계');
  for(const r of [a,b])r.entries=[entry(t.name,'name:가상인')];
  const original=H.catalog([t],[a,b]);
  assert.equal(original.length,3);
  assert.equal(original[0].rows.length,0);
  assert.equal(original[1].key,H.rowKey('공릉',a.entries[0]));
  assert.ok(original[1].unlinked);
  assert.notEqual(H.identity({...t,exitDate:'2025-02-01'}),H.identity(t));
  assert.equal(H.identity({...t,id:123,historyTeacherId:41,exitDate:'2025-02-01'}),H.identity(t));
  assert.equal(H.identity({...t,id:'planned-41',sourceTeacherId:41,exitDate:'2025-02-01'}),H.identity(t));
});
test('last working month caps expected periods, extra records stay visible',()=>{
  const [p]=H.catalog([{...t,plannedExitDate:'2025-01-31'}],[run('2025-03')]);
  const a=H.timeline(p,'2026-01-02');assert.equal(a.length,3);assert.ok(a[0].outside);
  assert.equal(H.totals(a).net,null);assert.equal(H.totals(a).paid,null);
});
test('explicit link options respect the earning month, branch and separate archival ID',()=>{
  const former={...t,exitDate:'2025-02-19'},current={...t,start:'2025-04-01'};
  const list=[former,current,{...t,id:42,branch:'중계'}];
  assert.deepEqual(H.eligible(list,'공릉','2025-02-01'),[former]);
  assert.deepEqual(H.eligible(list,'공릉','2025-03'),[]);
  assert.deepEqual(H.eligible(list,'공릉','2025-04'),[current]);
  const a=run('2025-02');a.entries[0].employee_key=H.identity(former);
  const [old,active]=H.catalog(list,[a]);
  assert.equal(old.rows.length,1);assert.equal(active.rows.length,0);
});
test('confirmed payment and duplicate month with different campuses',()=>{
  const a=run('2024-12','confirmed');a.payments=[payment,{...payment,amount:1000}];
  const [p]=H.catalog([t],[a,run('2024-12','draft','중계')]);
  const x=H.timeline(p,'2024-12-31');
  assert.equal(x[0].rows[0].state,'지급 완료');
  assert.deepEqual(H.totals(x),{months:1,missing:0,drafts:1,net:2200,paid:2200});
});
const opts={teachers:[t],records:[],month:'2025-01',asOf:'2025-01-12',kind:'external',source:'기기'};
const parse=(text,overrides)=>W.prepare({...opts,text,...overrides});
const line='가상인,2025-01-01,13:00,21:00,30';
const record=parse(line).preview[0].row;
const plan={...record,kind:'plan'};
const compare=(records,leaves=[])=>W.compare(t,records,leaves,opts.month,opts.asOf);
test('recognize reordered device columns, seconds and optional rest, ignore unused data',()=>{
  const a=parse('근무일자\t사원명\t사번\t출근시간\t퇴근시간\t휴게시간(분)\n2025.1.1\tSample\t12\t13:00:43\t21:00:01\t30');
  assert.deepEqual(a.warnings,[]);assert.deepEqual(a.preview[0].row,record);
  const b=parse('성명,날짜,출근,퇴근\n가상인,2025/1/1,13:00,21:00');
  assert.equal(b.preview[0].row.break_min,null);
});
test('a repeated import is idempotent and corrected versions preserve originals',()=>{
  const records=[record];
  assert.equal(parse(line,{records}).preview[0].action,'동일');
  const change=parse(line.replace('21:00','20:00'),{records}).preview[0];
  assert.equal(change.action,'정정');assert.equal(change.row.revision,2);assert.equal(record.end_min,1260);
  assert.equal(compare([record,change.row,plan]).minutes,390);
  assert.equal(parse(line,{records:[{...record,withdrawn:true}]}).preview[0].row.revision,2);
});
test('invalid rows, wrong months, future actuals, duplicate days, employee ambiguity are flagged by line',()=>{
  const list=[line,line,line.replace('01-01','01-32'),line.replace('13:00','22:00'),line.replace('01-01','01-20'),line.replace('01-01','02-01'),line.replace('21:00','21:77')];
  const a=parse(list.join('\n'));assert.equal(a.warnings.length,6);assert.match(a.warnings[0],/^2행/);
  assert.equal(parse(line,{teachers:[t,{...t,id:42}]}).preview.length,0);
  assert.equal(parse(line,{teachers:[{...t,branch:'potential'}]}).preview.length,0);
  assert.equal(parse(line,{teachers:[{...t,start:'2025-01-02'}]}).preview.length,0);
  assert.equal(parse(list[4],{kind:'plan'}).preview.length,1);
});
test('missing punches and missing rest do not create zero work hours',()=>{
  const a=compare([plan,{...record,break_min:null}]);assert.equal(a.minutes,null);assert.match(a.list[0].status,/휴게/);
  const b=compare([{...record,end_min:null}]);assert.match(b.list[0].status,/퇴근 누락/);assert.equal(b.known,0);
  assert.equal(compare([record,plan]).minutes,450);assert.equal(compare([record,plan]).issues,0);
  assert.equal(compare([{...record,teacher_id:42}]).days,0);
  assert.equal(compare([{...record,withdrawn:true},plan]).issues,1);
  assert.equal(W.length(null),'—');assert.equal(W.time(1440),'24:00');
});
test('distinguish missing schedule, missing punches and full versus partial leave',()=>{
  const leave=[{teacher:t.name,date:record.work_day,days:1}];
  assert.equal(compare([plan],leave).issues,0);assert.equal(compare([plan]).issues,1);
  assert.match(compare([record,plan],leave).list[0].status,/연차일/);
  assert.equal(compare([plan],[{...leave[0],days:0.5}]).issues,1);
  assert.equal(compare([record]).issues,1);
  assert.equal(compare([{...plan,work_day:'2025-01-13'}]).issues,0);
});
test('staff pages are registered with logout resets, no import UI or local persistence',()=>{
  const html=fs.readFileSync(__dirname+'/index.html','utf8');
  for(const file of ['staff-pay','staff-hub','staff-history','staff-work','payroll']){
    const script=fs.readFileSync(__dirname+'/'+file+'.js','utf8');
    new vm.Script(script);assert.ok(html.includes(file+'.js'));
    assert.doesNotMatch(script,/localStorage|sessionStorage|pr-files|importFiles/);
  }
  for(const s of ['page-team','page-payhistory','StaffHub.reset()','StaffPay.reset()'])assert.ok(html.includes(s));
});
