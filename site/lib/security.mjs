import {Secret,TOTP} from "otpauth";
import {allow, recoveryOrigin} from "./recovery.mjs";

export const securitySchema=[
  "CREATE TABLE IF NOT EXISTS factors(email TEXT PRIMARY KEY, sealed TEXT NOT NULL, counter INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS office_sessions(token TEXT PRIMARY KEY,account_salt TEXT NOT NULL,expires INTEGER NOT NULL,touched INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS session_expiry ON office_sessions(expires)",
  "CREATE INDEX IF NOT EXISTS limit_expiry ON reset_limits(until_ts)"
];

export function policy(env,url){
  const local=["127.0.0.1","localhost","[::1]"].includes(url.hostname);
  const mfa=!local || !!env.MFA_KEY;
  const challenge=!local || !!(env.TURNSTILE_SITE_KEY || env.TURNSTILE_SECRET);
  const ready=(!mfa || /^[0-9a-f]{64}$/.test(env.MFA_KEY||"")) &&
    (!challenge || !!(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET)) &&
    (local || url.origin===env.RESET_ORIGIN && url.protocol==="https:");
  return {ready,mfa,challenge};
}

export async function verifyChallenge(env,request,route){
  const token=request.headers.get("X-Turnstile");
  if(!token || token.length>2048) return false;
  const result=await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify",{
    method:"POST",redirect:"error",signal:AbortSignal.timeout(8000),
    body:new URLSearchParams({secret:env.TURNSTILE_SECRET,response:token})
  });
  if(!result.ok) return false;
  const data=await result.json();
  return data.success===true && data.hostname===new URL(request.url).hostname && data.action===route;
}

const utf8=new TextEncoder();
async function vault(env,email,envelope){
  const key=await crypto.subtle.importKey("raw",Uint8Array.from(env.MFA_KEY.match(/../g),x=>parseInt(x,16)),"AES-GCM",false,["encrypt","decrypt"]);
  const additionalData=utf8.encode(email);
  if(envelope){
    const bytes=Uint8Array.from(atob(envelope),x=>x.charCodeAt(0));
    const clear=await crypto.subtle.decrypt({name:"AES-GCM",iv:bytes.slice(0,12),additionalData},key,bytes.slice(12));
    return new TextDecoder().decode(clear);
  }
  const secret=new Secret({size:20}).base32;
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const encrypted=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData},key,utf8.encode(secret));
  return {secret,sealed:btoa(String.fromCharCode(...iv,...new Uint8Array(encrypted)))};
}

async function counter(env,email,sealed,code,now){
  if(typeof code!=="string" || !/^\d{6}$/.test(code)) return -1;
  const secret=Secret.fromBase32(await vault(env,email,sealed));
  const delta=new TOTP({secret}).validate({token:code,timestamp:now*1000,window:1});
  return delta===null ? -1 : Math.floor(now/30)+delta;
}

// Only possession of a live invite or recovery link can start first enrollment.
export async function setup({request,sql,env,hash,now,fail,json}){
  const body=await request.json();
  if(typeof body.token!=="string" || !/^[a-f0-9]{64}$/.test(body.token)) return fail("Link inválido.");
  const digest=await hash(body.token);
  const account=await sql(body.invite===true ?
    "SELECT email FROM accounts WHERE disabled=0 AND invitation=? AND expires>?" :
    "SELECT email FROM accounts WHERE disabled=0 AND salt IN (SELECT owner_salt FROM reset_links WHERE digest=? AND expires>?)",
    digest,now).first();
  if(!account) return fail("Link inválido ou expirado.");
  if(await sql("SELECT 1 FROM factors WHERE email=?",account.email).first()) return json({registered:true});
  return json(await vault(env,account.email+"|"+digest));
}

export async function enrollment({env,sql,now,mfa},email,digest,body,salt){
  if(!mfa) return [];
  const existing=await sql("SELECT 1 FROM factors WHERE email=?",email).first();
  if(existing) return []; // Password recovery never replaces an enrolled factor.
  const {sealed,otp}=body;
  if(typeof sealed!=="string" || sealed.length!==80) return null;
  if(!await allow(sql,"setup:"+digest,now,600,8)) return null;
  try {
    const bound=email+"|"+digest;
    const step=await counter(env,bound,sealed,otp,now);
    if(step<0) return null;
    return [sql(`INSERT INTO factors(email,sealed,counter) SELECT email,?,? FROM accounts WHERE salt=?`,
      digest+"."+sealed,step,salt)];
  } catch {return null}
}

export async function verifyFactor({env,sql,now},email,code){
  const factor=await sql("SELECT sealed FROM factors WHERE email=?",email).first();
  if(!factor) return false;
  const [digest,sealed]=factor.sealed.split(".");
  const step=await counter(env,email+"|"+digest,sealed,code,now);
  if(step<0) return false;
  return !!(await sql("UPDATE factors SET counter=? WHERE email=? AND sealed=? AND counter<?",step,email,factor.sealed,step).run()).meta.changes;
}

export async function alertOwner(env,sql,now){
  if(!recoveryOrigin(env) || !await allow(sql,"alarm",now,1800,1)) return;
  const owner=await sql("SELECT email FROM accounts WHERE role='owner' AND disabled=0").first();
  if(!owner) return;
  const response=await fetch("https://api.resend.com/emails",{
    method:"POST",redirect:"error",signal:AbortSignal.timeout(8000),
    headers:{Authorization:"Bearer "+env.RESEND_API_KEY,"Content-Type":"application/json"},
    body:JSON.stringify({from:env.RESEND_FROM,to:[owner.email],subject:"Nayara Leal · Tentativas de acesso",
      text:"Várias tentativas de login falharam em dez minutos. Confira o histórico do painel pelo endereço habitual. Este aviso não confirma uma invasão."})
  });
  if(!response.ok) throw Error("Falha no alerta");
}

export async function readLimited(request,max){
  if(Number(request.headers.get("Content-Length"))>max) return null;
  const reader=request.body?.getReader();
  if(!reader) return new Uint8Array();
  const chunks=[];
  let total=0;
  for(;;){
    const {done,value}=await reader.read();
    if(done) break;
    total+=value.length;
    if(total>max){await reader.cancel();return null}
    chunks.push(value);
  }
  const bytes=new Uint8Array(total);
  let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length}
  return bytes;
}
