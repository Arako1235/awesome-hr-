const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const Access=require('./site-auth-core.js');
const user={id:'synthetic-admin',email:'admin@example.invalid'};
function setup(overrides={}){
  const events=[],state={user,member:true,queries:0,loadCount:0,clearCount:0,readyCount:0,...overrides};
  const client={auth:{
    async getUser(){events.push('verify-user');return {data:{user:state.user}};},
    async signInWithPassword(){return state.loginError?{error:{message:'invalid'}}:{data:{user:state.user}};},
    async signOut(){state.user=null;return {};}
  },from(table){events.push(table);assert.equal(table,'payroll_admins');return {select(){return this;},eq(){return this;},async maybeSingle(){return {data:state.member?{user_id:user.id}:null,error:state.memberError?{message:'offline'}:null};}};}};
  const access=Access.createController({client,onState:s=>events.push(s.phase),clear:()=>state.clearCount++,
    load:async()=>{assert.equal(access.snapshot().authorized,true);state.loadCount++;if(state.loadError)throw new Error('offline');},
    onReady:async()=>state.readyCount++});
  return {access,state,events,client};
}
test('signed-out visitors never query membership or load HR/payroll data',async()=>{
  const {access,state,events}=setup({user:null});await access.refresh();
  assert.equal(access.snapshot().phase,'signed-out');assert.equal(state.loadCount,0);assert.equal(events.includes('payroll_admins'),false);
  assert.throws(()=>access.assert(),/사이트 로그인/);
});
test('one verified site session loads data only after the membership check',async()=>{
  const {access,state,events}=setup();await access.refresh();
  assert.equal(access.snapshot().phase,'ready');assert.equal(state.loadCount,1);assert.equal(state.readyCount,1);
  assert.ok(events.indexOf('verify-user')<events.indexOf('payroll_admins'));assert.ok(events.indexOf('payroll_admins')<events.indexOf('loading'));
  assert.equal(access.assert().user.id,user.id);
});
test('ordinary authenticated users and failed membership checks fail closed',async()=>{
  for(const options of [{member:false},{memberError:true}]){
    const {access,state}=setup(options);await access.refresh();
    assert.equal(access.snapshot().authorized,false);assert.equal(state.loadCount,0);assert.equal(state.readyCount,0);assert.ok(state.clearCount>0);
  }
});
test('logout and permission revocation invalidate tickets and clear caches',async()=>{
  const {access,state}=setup();await access.refresh();const ticket=access.assert();
  await access.signOut();assert.equal(access.isCurrent(ticket),false);assert.equal(access.snapshot().user,null);
  state.user=user;await access.refresh();const before=state.clearCount;state.member=false;await access.authEvent('TOKEN_REFRESHED');
  assert.equal(access.snapshot().authorized,false);assert.ok(state.clearCount>before);
});
test('same-account refresh verifies authorization without discarding unsaved input',async()=>{
  const {access,state}=setup();await access.refresh();const before=state.clearCount;
  await access.authEvent('TOKEN_REFRESHED');assert.equal(access.snapshot().phase,'ready');assert.equal(state.clearCount,before);
});
test('data load failure never reveals the site shell',async()=>{
  const {access,state}=setup({loadError:true});await access.refresh();
  assert.equal(access.snapshot().phase,'error');assert.equal(access.snapshot().authorized,false);assert.equal(state.readyCount,0);
});

test('email links use existing accounts and verify membership before opening HR',async()=>{
  const {access,client,state}=setup({user:null,member:false});
  let request;
  client.auth.signInWithOtp=async options=>{request=options;return {data:{session:null}};};
  const redirect='https://hr.example.invalid/';
  await access.sendLoginLink(' ADMIN@example.invalid ',redirect);
  assert.deepEqual(request,{email:'admin@example.invalid',options:{shouldCreateUser:false,emailRedirectTo:redirect}});
  assert.equal(state.loadCount,0);
  state.user=user;
  await access.authEvent('SIGNED_IN');
  assert.equal(access.snapshot().phase,'denied');
  assert.equal(state.loadCount,0);
  state.member=true;
  await access.authEvent('SIGNED_IN');
  assert.equal(access.snapshot().phase,'ready');
  assert.equal(state.loadCount,1);
});
test('recovery callbacks verify membership before loading private data',async()=>{
  for(const member of [false,true]){
    const {access,state}=setup({member});await access.authEvent('PASSWORD_RECOVERY');
    assert.equal(access.snapshot().authorized,member);assert.equal(state.loadCount,member?1:0);
  }
});
test('failed login does not query or load private tables',async()=>{
  const {access,state,events}=setup({loginError:true});await assert.rejects(access.signIn('a@example.invalid','fake'),/비밀번호/);
  assert.equal(state.loadCount,0);assert.equal(events.length,0);
});
test('a delayed response cannot reopen the site after logout',async()=>{
  const {access,client,state}=setup();let resolveUser;
  client.auth.getUser=()=>new Promise(resolve=>{resolveUser=resolve;});
  const pending=access.refresh();access.authEvent('SIGNED_OUT');resolveUser({data:{user}});await pending;
  assert.equal(access.snapshot().phase,'signed-out');assert.equal(state.loadCount,0);
});
test('database wrapper blocks pre-login queries and discards in-flight old-user results',async()=>{
  const {access}=setup();let networkReads=0,resolveQuery;
  const raw={auth:{},from:()=>({select(){return this;},eq(){return this;},then(resolve,reject){networkReads++;return new Promise(done=>{resolveQuery=done;}).then(resolve,reject);}})};
  const secured=Access.guardedClient(raw,()=>access);
  assert.throws(()=>secured.from('teachers'),/사이트 로그인/);assert.equal(networkReads,0);
  await access.refresh();const pending=Promise.resolve(secured.from('teachers').select('*').eq('id',1));
  await new Promise(resolve=>setImmediate(resolve));assert.equal(networkReads,1);
  access.lock();resolveQuery({data:[{name:'confidential synthetic fixture'}]});
  await assert.rejects(pending,/로그인 상태/);
});
test('unexecuted queries are canceled before a network request after logout',async()=>{
  const {access}=setup();await access.refresh();let reads=0;
  const raw={from:()=>({select(){return this;},then(resolve){reads++;resolve({data:[]});}})};
  const secured=Access.guardedClient(raw,()=>access),query=secured.from('salary_history').select('*');access.lock();
  await assert.rejects(Promise.resolve(query),/로그인 상태/);assert.equal(reads,0);
});
test('site entry is hidden by default and payroll has no independent login flow',()=>{
  const html=readFileSync(__dirname+'/index.html','utf8'),payroll=readFileSync(__dirname+'/payroll.js','utf8');
  assert.match(html,/<body class="hr-locked">/);assert.match(html,/<div id="hr-app" hidden inert>/);
  assert.equal((html.match(/id="site-login-form"/g)||[]).length,1);
  assert.doesNotMatch(payroll,/signInWithPassword|onAuthStateChange|급여 관리자 로그인|data-pr-form="login"/);
  assert.doesNotMatch(html,/id='loading-msg'|id="loading-msg"/);
  for(const script of html.matchAll(/<script>([\s\S]*?)<\/script>/g))new vm.Script(script[1]);
  for(const path of ['site-auth.js','site-auth-core.js','payroll.js'])new vm.Script(readFileSync(__dirname+'/'+path,'utf8'));
});
test('database security covers every existing HR data table and removes bypass privileges',()=>{
  const sql=readFileSync(__dirname+'/database/site-access.sql','utf8');
  for(const table of ['teachers','exited_teachers','interviews','checkins','salary_history','growth_history','leaves','leave_quotas','birthday_memos','settings','retention_rates'])assert.ok(sql.includes("'"+table+"'"));
  assert.match(sql,/as restrictive for all to public/);assert.match(sql,/revoke all on table/);
  assert.match(sql,/grant select,insert,update,delete/);assert.doesNotMatch(sql,/grant all|grant.*to anon/i);
});
