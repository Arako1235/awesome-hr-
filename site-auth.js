/* One site session protects HR and payroll together. No private query starts before membership verification. */
const AppAuth=(()=>{
  'use strict';
  const templates=new Map();let initialized=false,busy=false,bootedUser=null,needsPasswordSetup=siteAuthNeedsPassword;
  const el=id=>document.getElementById(id);
  function hideApp(){el('hr-app').hidden=true;el('hr-app').setAttribute('inert','');document.body.classList.add('hr-locked');el('site-auth').hidden=false;}
  function clear(){
    bootedUser=null;
    if(typeof PayrollApp!=='undefined')PayrollApp.clearSession();
    clearHRData();
    for(const [node,html]of templates){node.innerHTML=html;if(node.id==='profile-overlay')node.classList.remove('open');if(node.id==='edit-modal')node.style.display='none';}
    el('site-session-email').textContent='';
    if(el('site-password'))el('site-password').value='';
    for(const id of ['site-new-password','site-password-confirm'])if(el(id))el(id).value='';
  }
  function showState(state){
    if(!initialized)return;
    const passwordSetup=state.phase==='ready'&&needsPasswordSetup;
    const ready=state.phase==='ready'&&!needsPasswordSetup;
    if(ready){
      el('site-auth').hidden=true;el('hr-app').hidden=false;el('hr-app').removeAttribute('inert');document.body.classList.remove('hr-locked');
      el('site-session-email').textContent=state.user.email||'';
    }else hideApp();
    const pending=['checking','loading'].includes(state.phase);
    el('site-auth-title').textContent=passwordSetup?'비밀번호 설정':'어썸HR 로그인';
    el('site-link-form').hidden=pending||passwordSetup;
    el('site-password-login').hidden=pending||passwordSetup;
    el('site-link-submit').disabled=busy||pending;
    el('site-password-form').hidden=!passwordSetup;
    el('site-auth-retry').hidden=!['error','denied'].includes(state.phase);
    el('site-auth-signout').hidden=!passwordSetup&&!['error','denied'].includes(state.phase);
    const status=el('site-auth-status');status.classList.toggle('error',!!state.error);status.setAttribute('role',state.error?'alert':'status');
    status.textContent=state.error||(pending?(state.phase==='loading'?'직원 자료를 불러오는 중...':'로그인 상태를 확인하는 중...'):passwordSetup?'이 계정에서 사용할 비밀번호를 8자 이상 입력해주세요.':'');
    el('site-login-submit').disabled=busy||pending;
    el('site-password-submit').disabled=busy||pending;
  }
  const access=HRAccess.createController({
    client:sb,clear,onState:showState,load:()=>loadAll(),
    onReady:async user=>{
      if(bootedUser!==user.id){
        const date=salaryDateKST();
        for(const id of ['t-start','iv-date','lv-date','ex-date','gr-date','sal-date'])if(el(id))el(id).value=date;
        const end=new Date(date+'T00:00:00Z');end.setUTCFullYear(end.getUTCFullYear()+1);if(el('t-end'))el('t-end').value=end.toISOString().slice(0,10);
        go('dashboard');bootedUser=user.id;
      }else render();
      await PayrollApp.setSession(user);
    }
  });
  async function signOut(){needsPasswordSetup=false;busy=true;try{await access.signOut();}finally{busy=false;showState(access.snapshot());}}
  function init(){
    for(const node of document.querySelectorAll('.page:not(#page-payroll),#profile-overlay,#edit-modal'))templates.set(node,node.innerHTML);
    initialized=true;showState(access.snapshot());
    el('site-link-form').addEventListener('submit',async event=>{
      event.preventDefault();
      if(busy)return;
      const email=el('site-link-email').value;
      const status=el('site-auth-status');
      busy=true;
      showState(access.snapshot());
      try{
        await access.sendLoginLink(email,new URL('/',window.location.origin).href);
        status.textContent='받은편지함에서 로그인 링크를 열어주세요.';
        status.classList.remove('error');
        status.setAttribute('role','status');
      }catch(error){
        status.textContent=error.message||'로그인 링크를 요청하지 못했습니다. 다시 시도해주세요.';
        status.classList.add('error');
        status.setAttribute('role','alert');
      }finally{
        busy=false;
        const pending=['checking','loading'].includes(access.snapshot().phase);
        el('site-link-submit').disabled=pending;
        el('site-login-submit').disabled=pending;
      }
    });
    el('site-login-form').addEventListener('submit',async event=>{
      event.preventDefault();if(busy)return;
      const email=el('site-email').value.trim(),password=el('site-password').value;el('site-password').value='';busy=true;el('site-login-submit').disabled=true;
      try{needsPasswordSetup=false;await access.signIn(email,password);}catch(error){const status=el('site-auth-status');status.textContent=error.message;status.classList.add('error');status.setAttribute('role','alert');}
      finally{busy=false;el('site-login-submit').disabled=false;}
    });
    el('site-password-form').addEventListener('submit',async event=>{
      event.preventDefault();if(busy||!needsPasswordSetup)return;
      const password=el('site-new-password').value,confirmation=el('site-password-confirm').value;
      el('site-new-password').value='';el('site-password-confirm').value='';
      const status=el('site-auth-status');
      try{
        const userId=access.assert().user.id;
        if(password.length<8||password!==confirmation)throw new Error('8자 이상의 같은 비밀번호를 두 번 입력해주세요.');
        busy=true;el('site-password-submit').disabled=true;
        const result=await sb.auth.updateUser({password});
        if(result.error)throw new Error('비밀번호를 저장하지 못했습니다. 보안 조건이나 링크 만료 여부를 확인하고 다시 시도해주세요.');
        if(access.snapshot().user?.id!==userId)return;
        needsPasswordSetup=false;await access.refresh();
      }catch(error){status.textContent=error.message;status.classList.add('error');status.setAttribute('role','alert');}
      finally{busy=false;el('site-password-submit').disabled=false;}
    });
    el('site-auth-retry').addEventListener('click',()=>{if(!busy)void access.refresh();});
    el('site-auth-signout').addEventListener('click',()=>void signOut());
    el('site-logout').addEventListener('click',()=>void signOut());
    sb.auth.onAuthStateChange(event=>{
      if(event==='SIGNED_OUT'){needsPasswordSetup=false;access.authEvent(event);}
      else if(event==='PASSWORD_RECOVERY'){needsPasswordSetup=true;setTimeout(()=>void access.authEvent(event),0);}
      else setTimeout(()=>void access.authEvent(event),0);
    });
    window.addEventListener('pagehide',()=>access.lock());
    window.addEventListener('pageshow',event=>{if(event.persisted)void access.refresh();});
    void access.refresh();
  }
  document.addEventListener('DOMContentLoaded',init);
  return {snapshot:access.snapshot,isCurrent:access.isCurrent,assert:access.assert,isAuthorized:()=>access.snapshot().authorized,signOut};
})();
