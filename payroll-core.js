(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.HRPayroll=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const clone=value=>JSON.parse(JSON.stringify(value));
  // Exact rational arithmetic keeps won rounding consistent with Postgres numeric.
  const gcd=(a,b)=>{a=a<0n?-a:a;while(b){const t=a%b;a=b;b=t;}return a||1n;};
  const fraction=(n,d=1n)=>{if(d<0n){n=-n;d=-d;}const g=gcd(n,d);return {n:n/g,d:d/g};};
  function q(value){
    const [mantissa,exp='0']=String(value).toLowerCase().split('e'),negative=mantissa.startsWith('-');
    const parts=mantissa.replace(/^[+-]/,'').split('.'),digits=parts.join(''),scale=(parts[1]?.length||0)-Number(exp);
    return scale>=0?fraction(BigInt((negative?'-':'')+digits),10n**BigInt(scale)):fraction(BigInt((negative?'-':'')+digits)*10n**BigInt(-scale));
  }
  const plus=(a,b)=>fraction(a.n*b.d+b.n*a.d,a.d*b.d);
  const times=(a,b)=>fraction(a.n*b.n,a.d*b.d);
  const minus=(a,b)=>plus(a,fraction(-b.n,b.d));
  function rounded(value,mode){
    const scale=mode==='none'?1000000n:1n,n=value.n*scale,d=value.d,sign=n<0n?-1n:1n,abs=n<0n?-n:n;
    let whole=abs/d,remainder=abs%d;
    if(mode==='ceil'){if(sign>0n&&remainder)whole++;}
    else if(mode==='floor'){if(sign<0n&&remainder)whole++;}
    else if(remainder*2n>=d)whole++;
    return Number(sign*whole)/Number(scale);
  }
  const number=(value,label='금액')=>{
    if(value===''||value===null||value===undefined)throw new Error(label+'을 입력해주세요.');
    const n=Number(value);
    if(!Number.isFinite(n)||Math.abs(n)>1e10)throw new Error(label+'을 확인해주세요.');
    return n;
  };
  function month(value){
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(value))throw new Error('귀속월을 확인해주세요.');
    return value;
  }
  function date(value){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
    const d=new Date(value+'T00:00:00Z');
    return !Number.isNaN(+d)&&d.toISOString().slice(0,10)===value;
  }
  function won(value,mode='round'){
    const n=number(value);
    if(!['round','floor','ceil','none'].includes(mode))throw new Error('원 단위 처리 방식을 선택해주세요.');
    return rounded(q(n),mode);
  }
  const key=value=>String(value||'').normalize('NFKC').toLowerCase().replace(/[\s().·_-]/g,'');
  function aliases(value){
    const text=String(value||'').normalize('NFKC');
    return [...new Set([key(text),...text.match(/[가-힣]{2,}/g)||[],...(text.match(/[a-zA-Z]+/g)||[]).map(key)])].filter(Boolean);
  }
  function employeeKey(name,teachers=[],branch){
    const names=aliases(name);
    const matches=teachers.filter(t=>t.branch===branch&&aliases(t.name).some(a=>names.includes(a)));
    return matches.length===1?'teacher:'+matches[0].id:'name:'+key(name);
  }
  function blankEntry(name,employee_key,position=''){
    return {employee_key,name,position,payType:'monthly',rate:0,hours:0,days:0,daysInMonth:30,
      baseTaxRate:0,attendance:0,deduction:0,refund:0,adjustment:0,rounding:'round',
      items:[],note:'',reviewed:true,plannedFirst:null,plannedSecond:null};
  }
  function calculate(entry){
    const rate=number(entry.rate,'급여·시급');
    if(rate<0)throw new Error('급여·시급은 0 이상이어야 합니다.');
    let base=rate,exactBase=q(rate);
    if(entry.payType==='hourly'){
      const h=number(entry.hours,'근무시간');
      if(h<0||h>1000)throw new Error('근무시간은 0~1000 사이로 입력해주세요.');
      base=rate*h;exactBase=times(exactBase,q(h));
    }else if(entry.payType==='prorated'){
      const d=number(entry.days,'지급일수'),total=number(entry.daysInMonth,'월 기준일수');
      if(total<=0||total>31||d<0||d>total)throw new Error('일할계산 일수를 확인해주세요.');
      base=rate*d/total;exactBase=times(exactBase,fraction(q(d).n*q(total).d,q(d).d*q(total).n));
    }else if(entry.payType!=='monthly')throw new Error('급여 방식을 확인해주세요.');
    const tax=rateOf(entry.baseTaxRate);
    let extra=0,extraTax=0,exactExtra=q(0),exactExtraTax=q(0);
    if(!Array.isArray(entry.items)||entry.items.length>40)throw new Error('수당 항목을 확인해주세요.');
    for(const item of entry.items){
      if(!String(item.label||'').trim())throw new Error('수당 이름을 입력해주세요.');
      const amount=number(item.amount,'수당 금액');
      if(amount<0)throw new Error('수당은 0 이상이어야 합니다.');
      extra+=amount;extraTax+=amount*rateOf(item.taxRate)/100;
      exactExtra=plus(exactExtra,q(amount));exactExtraTax=plus(exactExtraTax,times(q(amount),fraction(q(item.taxRate).n,q(item.taxRate).d*100n)));
    }
    const attendance=number(entry.attendance,'근태차감'),deduction=number(entry.deduction,'공제액');
    if(attendance<0||deduction<0)throw new Error('차감·공제액은 양수로 입력해주세요.');
    const refund=number(entry.refund,'환급·추가정산'),adjustment=number(entry.adjustment,'계산 조정');
    const exactWithheld=plus(times(exactBase,fraction(q(tax).n,q(tax).d*100n)),plus(exactExtraTax,q(deduction)));
    const exact=plus(minus(minus(plus(exactBase,exactExtra),exactWithheld),q(attendance)),plus(q(refund),q(adjustment)));
    const raw=Number(exact.n)/Number(exact.d);
    if(!['round','floor','ceil','none'].includes(entry.rounding))throw new Error('원 단위 처리 방식을 선택해주세요.');
    const net=rounded(exact,entry.rounding);
    if(net<0)throw new Error('실지급액이 음수입니다. 지급·공제 항목을 확인해주세요.');
    return {base,extra,withheld:base*tax/100+extraTax+deduction,attendance,refund,adjustment,raw,net};
  }
  function rateOf(value){const n=number(value,'공제율');if(n<0||n>100)throw new Error('공제율은 0~100 사이로 입력해주세요.');return n;}
  function validateRun(run,confirm=false){
    month(run.month.slice(0,7));
    if(!['공릉','중계'].includes(run.branch))throw new Error('지점을 선택해주세요.');
    if(!Array.isArray(run.entries)||run.entries.length>100)throw new Error('직원 목록을 확인해주세요.');
    if(confirm&&!run.entries.length)throw new Error('직원을 추가해주세요.');
    const keys=new Set();
    for(const entry of run.entries){
      if(!entry.employee_key||!String(entry.name||'').trim())throw new Error('직원 이름을 입력해주세요.');
      if(keys.has(entry.employee_key))throw new Error('같은 직원이 두 번 등록되어 있습니다.');
      keys.add(entry.employee_key);
      const result=calculate(entry);
      if(confirm){
        if(!entry.reviewed)throw new Error(entry.name+': 가져온 계산 내역을 검토해주세요.');
        if(!Number.isInteger(result.net))throw new Error(entry.name+': 원 단위 처리 방식을 선택해주세요.');
      }
    }
    validatePayments(run);
    return run;
  }
  function validatePayments(run){
    const ids=new Set(),sums=new Map();
    for(const p of run.payments||[]){
      if(!p.id||ids.has(p.id))throw new Error('지급 기록이 중복되었습니다.');
      ids.add(p.id);
      if(!run.entries.some(e=>e.employee_key===p.employee_key))throw new Error('지급 대상 직원을 확인해주세요.');
      if(!Number.isSafeInteger(p.amount)||p.amount<=0||!date(p.date))throw new Error('지급액과 지급일을 확인해주세요.');
      if(!p.voided)sums.set(p.employee_key,(sums.get(p.employee_key)||0)+p.amount);
    }
    for(const entry of run.entries){if((sums.get(entry.employee_key)||0)>calculate(entry).net)throw new Error(entry.name+': 지급액이 실지급액보다 큽니다.');}
  }
  function copyRun(run,targetMonth){
    month(targetMonth);
    const entries=run.entries.map(original=>{
      const e=clone(original);
      // Only the agreed fixed salary and its recurring deduction settings carry forward.
      e.items=[];e.attendance=0;e.refund=0;e.adjustment=0;e.note='';e.hours=0;e.days=0;
      e.source=null;e.reviewed=false;e.rounding='round';e.plannedFirst=null;e.plannedSecond=null;
      if(e.payType==='prorated')e.payType='monthly';
      return e;
    });
    return {branch:run.branch,month:targetMonth+'-01',status:'draft',entries,payments:[],revision:0};
  }
  // Parse only affine arithmetic and SUM. Never execute formula text from a workbook.
  function affine(formula){
    const src=String(formula||'').replace(/^=/,'').replace(/\$/g,'').replace(/\s/g,'').toUpperCase();
    if(src.length>5000)throw new Error('수식이 너무 깁니다.');
    let i=0;
    const scalar=c=>({c,t:{}}),variable=name=>({c:0,t:{[name]:1}});
    const add=(a,b,k=1)=>{const out={c:a.c+k*b.c,t:{...a.t}};for(const [v,n]of Object.entries(b.t))out.t[v]=(out.t[v]||0)+k*n;return out;};
    const scale=(a,n)=>({c:a.c*n,t:Object.fromEntries(Object.entries(a.t).map(([k,v])=>[k,v*n]))});
    function factor(){
      if(src[i]==='+'){i++;return factor();}if(src[i]==='-'){i++;return scale(factor(),-1);}
      if(src.startsWith('SUM(',i)){
        i+=4;let out=scalar(0);
        while(src[i]!==')'){
          const range=src.slice(i).match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)/);
          if(range){
            if(range[1].length!==1||range[3].length!==1)throw new Error('지원하지 않는 범위');
            if((range[3].charCodeAt(0)-range[1].charCodeAt(0)+1)*(+range[4]-+range[2]+1)>10000)throw new Error('수식 범위가 너무 큽니다.');
            for(let c=range[1].charCodeAt(0);c<=range[3].charCodeAt(0);c++)for(let r=+range[2];r<=+range[4];r++)out=add(out,variable(String.fromCharCode(c)+r));
            i+=range[0].length;
          }else out=add(out,expression());
          if(src[i]===','){i++;continue;}if(src[i]!==')')throw new Error('SUM 구문');
        }i++;return out;
      }
      if(src[i]==='('){i++;const result=expression();if(src[i++]!==')')throw new Error('괄호');return result;}
      const cell=src.slice(i).match(/^[A-Z]+\d+/);if(cell){i+=cell[0].length;return variable(cell[0]);}
      const n=src.slice(i).match(/^(?:\d+(?:\.\d*)?|\.\d+)/);if(n){i+=n[0].length;return scalar(+n[0]);}
      throw new Error('지원하지 않는 수식');
    }
    function term(){let a=factor();while(src[i]==='*'||src[i]==='/'){const op=src[i++],b=factor();if(op==='/'){if(Object.keys(b.t).length||!b.c)throw new Error('나누기');a=scale(a,1/b.c);}else if(!Object.keys(b.t).length)a=scale(a,b.c);else if(!Object.keys(a.t).length)a=scale(b,a.c);else throw new Error('비선형 수식');}return a;}
    function expression(){let a=term();while(src[i]==='+'||src[i]==='-'){const op=src[i++];a=add(a,term(),op==='+'?1:-1);}return a;}
    const result=expression();if(i!==src.length)throw new Error('지원하지 않는 수식');return result;
  }
  function importWorkbook(workbook,filename,teachers=[]){
    const branch=/공릉/.test(filename)?'공릉':/중계/.test(filename)?'중계':null;
    if(!branch)throw new Error('파일명에 공릉 또는 중계 지점을 표시해주세요.');
    const runs=[],warnings=[];
    for(const sheetName of workbook.SheetNames){
      const match=sheetName.match(/^(\d{2}|\d{4})-(\d{1,2})월$/);if(!match)continue;
      const year=match[1].length===2?'20'+match[1]:match[1],mo=String(+match[2]).padStart(2,'0');
      const period=month(year+'-'+mo),sheet=workbook.Sheets[sheetName];
      const addresses=Object.keys(sheet).filter(a=>/^[A-Z]+\d+$/.test(a));
      const cells=addresses.map(a=>[a,sheet[a]]);
      const nameHeader=cells.find(([,c])=>String(c.v||'').trim()==='성명');
      if(!nameHeader){warnings.push(sheetName+': 성명 열이 없어 건너뜀');continue;}
      const headerRow=+nameHeader[0].match(/\d+/)[0],nameCol=nameHeader[0].replace(/\d+/,''),headers={};
      for(const [a,c]of cells)if(+a.match(/\d+/)[0]===headerRow)headers[a.replace(/\d+/,'')]=String(c.v||'').trim();
      const colOf=label=>Object.keys(headers).find(c=>headers[c]===label);
      const netCol=colOf('실지급액'),baseCol=colOf('급여');
      if(!netCol||!baseCol)throw new Error(sheetName+': 급여·실지급액 열을 찾지 못했습니다.');
      const entries=[];
      const rows=[...new Set(addresses.map(a=>+a.match(/\d+/)[0]))].sort((a,b)=>a-b);
      for(const r of rows){
        if(r<=headerRow)continue;
        const name=String(sheet[nameCol+r]?.v||'').trim(),base=sheet[baseCol+r],net=sheet[netCol+r];
        if(!name||!base||typeof base.v!=='number'||!net||typeof net.v!=='number')continue;
        const entry=blankEntry(name,employeeKey(name,teachers,branch),String(sheet[(colOf('직분')||'C')+r]?.v||''));
        entry.rate=base.v;entry.reviewed=false;entry.rounding='none';
        // Recover the recurring unit rate instead of copying a partial-month amount.
        try{
          const baseModel=affine(base.f),terms=Object.entries(baseModel.t);
          if(baseModel.c===0&&terms.length===1&&/^E\d+$/.test(terms[0][0])&&terms[0][1]>0){
            entry.payType='hourly';entry.rate=terms[0][1];entry.hours=sheet[terms[0][0]]?.v||0;
          }
          const partial=String(base.f||'').replace(/\s|^=/g,'').match(/^(\d+(?:\.\d+)?)\/(\d{1,2})\*(\d{1,2})(?:[+-]1)?$/);
          if(partial){entry.payType='prorated';entry.rate=+partial[1];entry.daysInMonth=+partial[2];entry.days=+partial[3];}
        }catch{/* A cached base amount remains available for manual review. */}
        const issues=[],inputs=[];let model;
        try{model=affine(net.f);}catch{issues.push('실지급액 수식의 계산 방식을 직접 확인해주세요.');}
        const coefficient=column=>model?model.t[column+r]||0:1;
        const baseCoefficient=coefficient(baseCol);
        entry.baseTaxRate=baseCoefficient>0&&baseCoefficient<=1?+(100*(1-baseCoefficient)).toFixed(6):0;
        if(baseCoefficient<=0||baseCoefficient>1)issues.push('기본급 계산 비율 확인');
        for(const [column,label]of Object.entries(headers)){
          const cell=sheet[column+r],value=cell?.v;
          if(column===baseCol||column===netCol||['직분','성명','비고','hour','근무시간(h)'].includes(label))continue;
          if(label.startsWith('1차지급')){entry.plannedFirst=typeof value==='number'?value:null;continue;}
          if(label.startsWith('2차지급')){entry.plannedSecond=typeof value==='number'?value:null;continue;}
          if(value===null||value===undefined||value==='-'||value==='')continue;
          if(typeof value!=='number'){issues.push(label+': 숫자가 아닌 원본 값 확인');continue;}
          inputs.push({label,value});
          const c=coefficient(column);
          if(label==='근태차감'){
            if(value<=0)entry.attendance=-value;
            else entry.items.push({label:'근태 조정',amount:value,taxRate:0});
          }else if(/세금공제|원천세/.test(label)){
            if(c<0&&value>=0)entry.deduction+=-c*value;
            else if(c<0&&value<0){entry.refund+=c*value;issues.push('공제 항목의 음수 금액을 환급으로 반영');}
            if(c===0&&value)issues.push('공제 표기액과 실지급액 수식의 적용 방식 확인');
          }
          else if(/연말정산환급/.test(label))entry.refund+=c*value;
          else if(value>=0&&c===0){
            entry.items.push({label,amount:value,taxRate:0});entry.adjustment-=value;
            if(value)issues.push(label+': 원본 실지급액 수식에 포함되지 않은 금액 확인');
          }
          else if(value>=0&&c>0&&c<=1)entry.items.push({label,amount:value,taxRate:+(100*(1-c)).toFixed(6)});
          else{entry.adjustment+=c*value;issues.push(label+': 별도 조정 금액 확인');}
        }
        const noteCol=colOf('비고');entry.note=String(sheet[(noteCol||'I')+r]?.v||'');
        if(model)entry.adjustment+=model.c;
        const provisional=calculate(entry).net,difference=net.v-provisional;
        if(Math.abs(difference)>.0001){entry.adjustment+=difference;issues.push('원본 합계에 맞춘 계산 조정 확인');}
        if(!Number.isInteger(net.v))issues.push('원 미만 금액: 원 단위 처리 선택 필요');
        for(const [a,c]of cells){
          if(+a.match(/\d+/)[0]===r&&!headers[a.replace(/\d+/,'')]&&!/^[AB]\d+$/.test(a)&&c.v!==undefined){
            issues.push('표 밖 '+a+'의 별도 값 확인');inputs.push({label:'표 밖 '+a,value:c.v});
          }
        }
        entry.source={file:filename,sheet:sheetName,row:r,net:net.v,formula:String(net.f||''),baseFormula:String(base.f||''),inputs,issues};
        entries.push(entry);
      }
      if(entries.length){
        const run={branch,month:period+'-01',status:'draft',entries,payments:[],revision:0};
        validateRun(run);runs.push(run);
      }
    }
    if(!runs.length)throw new Error('가져올 월별 급여 내역이 없습니다.');
    return {runs,warnings};
  }
  return {clone,number,month,date,won,key,aliases,employeeKey,blankEntry,calculate,validateRun,validatePayments,copyRun,affine,importWorkbook};
});
