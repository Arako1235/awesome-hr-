(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;else root.HRAccess=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  function createController({client,load,clear=()=>{},onState=()=>{},onReady=async()=>{}}){
    let user=null,authorized=false,phase='checking',error='',generation=0;
    const snapshot=()=>({user,authorized,phase,error,generation});
    const emit=()=>onState(snapshot());
    const isCurrent=ticket=>authorized&&ticket.generation===generation&&ticket.user?.id===user?.id;
    function assert(){if(!authorized||!user)throw new Error('사이트 로그인이 필요합니다.');return snapshot();}
    function lock(message='',nextPhase='signed-out'){
      generation++;authorized=false;user=null;phase=nextPhase;error=message;
      // Hide first, then discard every in-memory/DOM cache, even if a callback fails.
      emit();clear();
    }
    async function refresh(){
      const ticket=++generation,previousId=user?.id;
      authorized=false;phase='checking';error='';emit();
      try{
        const result=await client.auth.getUser();if(ticket!==generation)return;
        const nextUser=result.data?.user;
        if(result.error||!nextUser){lock();return;}
        const membership=await client.from('payroll_admins').select('user_id').eq('user_id',nextUser.id).maybeSingle();
        if(ticket!==generation)return;
        if(membership.error)throw new Error('사이트 접근 권한을 확인하지 못했습니다. 다시 시도해주세요.');
        if(!membership.data){lock('등록된 계정만 이 사이트를 사용할 수 있습니다.','denied');return;}
        if(previousId!==nextUser.id)clear();
        user=nextUser;authorized=true;phase='loading';emit();
        await load();if(ticket!==generation)return;
        await onReady(user);if(ticket!==generation)return;
        phase='ready';emit();
      }catch(cause){if(ticket===generation)lock(cause.message||'사이트를 불러오지 못했습니다.','error');}
    }
    async function signIn(email,password){
      if(!String(email||'').trim()||!password)throw new Error('이메일과 비밀번호를 입력해주세요.');
      const result=await client.auth.signInWithPassword({email:String(email).trim(),password});
      if(result.error)throw new Error('이메일 또는 비밀번호를 확인해주세요.');
      await refresh();
    }
    async function sendLoginLink(email,emailRedirectTo){
      const address=String(email||'').trim().toLowerCase();
      if(!address)throw new Error('이메일을 입력해주세요.');
      const {error}=await client.auth.signInWithOtp({
        email:address,
        options:{shouldCreateUser:false,emailRedirectTo},
      });
      if(error?.status===429)throw new Error('잠시 후 로그인 링크를 다시 요청해주세요.');
      if(error)throw new Error('로그인 링크를 보내지 못했습니다. 등록된 이메일인지 확인하고 다시 시도해주세요.');
    }
    async function signOut(){
      lock();
      const result=await client.auth.signOut({scope:'local'});
      if(result.error){error='로그아웃 연결을 확인하지 못했습니다. 다시 로그아웃해주세요.';phase='error';emit();}
    }
    function authEvent(event){
      if(event==='SIGNED_OUT'){lock();return;}
      if(['INITIAL_SESSION','SIGNED_IN','TOKEN_REFRESHED','USER_UPDATED','PASSWORD_RECOVERY'].includes(event))return refresh();
    }
    return {snapshot,isCurrent,assert,refresh,signIn,sendLoginLink,signOut,authEvent,lock};
  }
  function guardedClient(client,getAccess){
    function wrap(builder,ticket){
      const execute=()=>{
        if(!getAccess().isCurrent(ticket))return Promise.reject(new Error('로그인 상태가 변경되었습니다. 다시 확인해주세요.'));
        return Promise.resolve(builder).then(result=>{
        if(!getAccess().isCurrent(ticket))throw new Error('로그인 상태가 변경되었습니다. 다시 확인해주세요.');
        return result;
        });
      };
      return new Proxy(builder,{get(target,property){
        if(property==='then')return (resolve,reject)=>execute().then(resolve,reject);
        if(property==='catch')return reject=>execute().catch(reject);
        if(property==='finally')return fn=>execute().finally(fn);
        const value=Reflect.get(target,property,target);
        if(typeof value!=='function')return value;
        return (...args)=>{const next=value.apply(target,args);return next&&typeof next.then==='function'?wrap(next,ticket):next;};
      }});
    }
    return new Proxy(client,{get(target,property){
      if(property==='from')return table=>{
        // Membership is the sole pre-login database read, protected by its own RLS.
        if(table==='payroll_admins')return target.from(table);
        const ticket=getAccess().assert();return wrap(target.from(table),ticket);
      };
      const value=Reflect.get(target,property,target);
      return typeof value==='function'?value.bind(target):value;
    }});
  }
  return {createController,guardedClient};
});
