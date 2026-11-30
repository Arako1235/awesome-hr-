/* One site session protects HR and payroll together. No private query starts before membership verification. */
const AppAuth=(()=>{
  'use strict';
  const templates=new Map();let initialized=false,busy=false,bootedUser=null;
  const el=id=>document.getElementById(id);
  function hideApp(){el('hr-app').hidden=true;el('hr-app').setAttribute('inert','');document.body.classList.add('hr-locked');el('site-auth').hidden=false;}
  function clear(){
    bootedUser=null;
    if(typeof PayrollApp!=='undefined')PayrollApp.clearSession();
    clearHRData();
    for(const [node,html]of templates){node.innerHTML=html;if(node.id==='profile-overlay')node.classList.remove('open');if(node.id==='edit-modal')node.style.display='none';}
    el('site-session-email').textContent='';
    if(el('site-password'))el('site-password').value='';
  }
  function showState(state){
    if(!initialized)return;
    const ready=state.phase==='ready';
    if(ready){
      el('site-auth').hidden=true;el('hr-app').hidden=false;el('hr-app').removeAttribute('inert');document.body.classList.remove('hr-locked');
      el('site-session-email').textContent=state.user.email||'';
    }else hideApp();
    const pending=['checking','loading'].includes(state.phase);
    el('site-login-form').hidden=pending;
    el('site-auth-retry').hidden=!['error','denied'].includes(state.phase);
    el('site-auth-signout').hidden=!['error','denied'].includes(state.phase);
    const status=el('site-auth-status');status.classList.toggle('error',!!state.error);status.setAttribute('role',state.error?'alert':'status');
    status.textContent=state.error||(pending?(state.phase==='loading'?'직원 자료를 불러오는 중...':'로그인 상태를 확인하는 중...'):'등록된 계정으로 로그인해주세요.');
    el('site-login-submit').disabled=busy||pending;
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
  async function signOut(){busy=true;try{await access.signOut();}finally{busy=false;showState(access.snapshot());}}
  function init(){
    for(const node of document.querySelectorAll('.page:not(#page-payroll),#profile-overlay,#edit-modal'))templates.set(node,node.innerHTML);
    initialized=true;showState(access.snapshot());
    el('site-login-form').addEventListener('submit',async event=>{
      event.preventDefault();if(busy)return;
      const email=el('site-email').value.trim(),password=el('site-password').value;el('site-password').value='';busy=true;el('site-login-submit').disabled=true;
      try{await access.signIn(email,password);}catch(error){const status=el('site-auth-status');status.textContent=error.message;status.classList.add('error');status.setAttribute('role','alert');}
      finally{busy=false;el('site-login-submit').disabled=false;}
    });
    el('site-auth-retry').addEventListener('click',()=>{if(!busy)void access.refresh();});
    el('site-auth-signout').addEventListener('click',()=>void signOut());
    el('site-logout').addEventListener('click',()=>void signOut());
    sb.auth.onAuthStateChange(event=>{
      if(event==='SIGNED_OUT')access.authEvent(event);
      else setTimeout(()=>void access.authEvent(event),0);
    });
    window.addEventListener('pagehide',()=>access.lock());
    window.addEventListener('pageshow',event=>{if(event.persisted)void access.refresh();});
    void access.refresh();
  }
  document.addEventListener('DOMContentLoaded',init);
  return {snapshot:access.snapshot,isCurrent:access.isCurrent,assert:access.assert,isAuthorized:()=>access.snapshot().authorized,signOut};
})();
