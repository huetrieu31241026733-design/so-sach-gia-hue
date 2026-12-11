const url='https://ghvcrefssxdhpvhgwnza.supabase.co';
const key='sb_publishable_owtLnwntvRLV4j8tzMiYMQ_FdA8DV1x';
const keyName='gia-hue-supabase-session-v1';
const redirect=location.origin+location.pathname;
let session, refreshing;
function storageRead(){try{return JSON.parse(sessionStorage.getItem(keyName));}catch{return null;}}
function store(value){session=value; if(value)sessionStorage.setItem(keyName,JSON.stringify(value));else sessionStorage.removeItem(keyName);}
async function request(path,body,token,method='POST'){
  const r=await fetch(url+path,{method,headers:{apikey:key,'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const data=await r.json().catch(()=>null);
  if(!r.ok){
    const err=Error(data?.message||data?.error_description||data?.msg||data?.error||('Lỗi kết nối '+r.status));
    err.code=data?.code;err.status=r.status;throw err;
  }
  return data;
}
function setup(result){store({...result,expires_at:Math.floor(Date.now()/1000)+result.expires_in});}
export async function init(){
  const params=new URLSearchParams(location.search);
  if(params.has('error')||params.has('error_description')){
    history.replaceState(null,'',redirect);
    throw Error('Đăng nhập Google chưa hoàn tất. Kiểm tra cấu hình Google và URL chuyển hướng.');
  }
  if(params.has('code')){
    const verifier=sessionStorage.getItem(keyName+'-verifier');
    sessionStorage.removeItem(keyName+'-verifier');
    history.replaceState(null,'',redirect);
    if(!verifier)throw Error('Hãy mở lại nút đăng nhập trong tab đang dùng.');
    setup(await request('/auth/v1/token?grant_type=pkce',{auth_code:params.get('code'),code_verifier:verifier}));
  } else session=storageRead();
  return Boolean(session);
}
export async function login(){
  const encode=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
  const verifier=encode(crypto.getRandomValues(new Uint8Array(48)));
  const challenge=encode(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))));
  sessionStorage.setItem(keyName+'-verifier',verifier);
  location.assign(url+'/auth/v1/authorize?'+new URLSearchParams({provider:'google',redirect_to:redirect,code_challenge:challenge,code_challenge_method:'s256',prompt:'select_account'}));
}
async function access(){
  if(!session)throw Error('Hãy đăng nhập lại để mở sổ.');
  if(session.expires_at>Date.now()/1000+60)return session.access_token;
  if(!refreshing)refreshing=request('/auth/v1/token?grant_type=refresh_token',{refresh_token:session.refresh_token}).then(setup).catch(e=>{if(e.status===400||e.status===401)store(null);throw e;}).finally(()=>{refreshing=null;});
  await refreshing;
  return session.access_token;
}
export async function logout(){
  const original=session; store(null);
  if(original)try{await request('/auth/v1/logout?scope=local',undefined,original.access_token);}catch{}
  location.reload();
}
export function email(){return session?.user?.email||'';}
export async function rpc(name,args={}){return request('/rest/v1/rpc/'+name,args,await access());}
