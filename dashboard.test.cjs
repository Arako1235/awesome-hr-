const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const html=readFileSync(__dirname+'/index.html','utf8');
const logic=html.slice(html.indexOf('function dashEventList('),html.indexOf('function tCard('));
const escapeCode=html.slice(html.indexOf('function candidateEscape('),html.indexOf('function candidateNormalize('));

function render(teachers,openProfile=()=>{}){
  const nodes=new Map();
  function element(){
    return {children:[],style:{},textContent:'',setAttribute(k,v){this[k]=v;},
      replaceChildren(){this.children=[];},append(child){this.children.push(child);}};
  }
  for(const [,id] of html.matchAll(/\bid="([^"]+)"/g))nodes.set(id,element());
  const el=id=>nodes.get(id);
  const ctx={
    ContractCore:require('./contract-core.js'),
    document:{getElementById:el,createElement:element},
    data:{teachers,checkins:[]},salaryDateKST:()=> '2026-03-01',pendingPromises:()=>0,
    currentSalaryAt:t=>t.amount||0,sc:()=> 'safe',scL:()=> '안정',
    severanceEstimate:t=>t.amount?{status:'estimated',amount:100}:{status:'review'},
    isSeveranceActive:()=>false,dU:date=>date?Number(date.slice(-2))-1:999,bdD:()=>3,bdAge:()=>28,
    moIn:()=>3,ini:n=>n.slice(0,2),renderCandidateBoard:()=>{},openProfile
  };
  vm.runInNewContext(escapeCode+logic+'\nrenderDash();',ctx);
  return el;
}

test('dashboard counts only current employees and flags unavailable salary and severance',()=>{
  const el=render([
    {name:'A',branch:'공릉',amount:710},
    {name:'B',branch:'중계',amount:300.5},
    {name:'C',branch:'중계'},
    {name:'D',branch:'potential',amount:400},
    {name:'E',branch:'공릉',amount:200,start:'2026-03-02'}
  ]);
  for(const [id,value] of Object.entries({
    'm-total':3,'m-potential':1,'m-sal-total':'1,010.5만원','hd-pay-note':'급여 미확인 1명',
    'hd-staff-1':'1명','hd-staff-2':'2명','m-sal-1':'710만원','m-sal-2':'300.5만원',
    'm-sv-total':'200만원','m-sv-detail':'2명 · 1명 제외'
  }))assert.equal(el(id).textContent,value,id);
});

test('dashboard shows the next five contracts, keeps the full count and links to the right profile',()=>{
  let selected;
  const people=[9,7,4,6,2,1].map(n=>({name:n===1?"A&B's":'Test '+n,branch:'공릉',end:'2026-03-0'+n}));
  const el=render(people,n=>selected=n);
  const list=el('dash-contract-list').children;
  assert.equal(list.length,5);
  assert.equal(el('hd-expiring').textContent,'6건');
  assert.match(list[0].innerHTML,/오늘/);
  assert.match(list[0].innerHTML,/A&amp;B&#39;s/);
  assert.match(list[1].innerHTML,/D-1</);
  list[0].onclick();assert.equal(selected,"A&B's");
});

test('empty state does not retain old values and each disclosure has one collapsed target',()=>{
  const el=render([]);
  assert.equal(el('m-total').textContent,0);
  assert.equal(el('m-sal-total').textContent,'–');
  assert.equal(el('hd-expiring').textContent,'0건');
  assert.match(el('dash-birthday-list').children[0].textContent,/없습니다/);
  assert.match(el('dash-potential-list').textContent,/없습니다/);
  const controls=[...html.matchAll(/aria-controls="(.*?)" aria-expanded="false"/g)];
  assert.equal(controls.length,4);
  for(const [,id] of controls)assert.equal(html.match(new RegExp('<section[^>]*id="'+id+'"[^>]* hidden>','g'))?.length,1,id);
});
