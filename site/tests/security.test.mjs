import {test,afterEach,beforeEach} from "node:test";
import assert from "node:assert/strict";
import {TOTP,Secret} from "otpauth";
import {env,sqlite} from "../free/test-db.mjs";
import {onRequest} from "../functions/api/[[path]].js";
import {randomToken} from "../lib/recovery.mjs";
import {DatabaseSync,backup} from "node:sqlite";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";

const origin="https://office.example.org";
const email=env.OFFICE_OWNER_EMAIL,password=crypto.randomUUID();
const original=globalThis.fetch;
const mail=[];
let action,hostname;
async function api(route,body,cookie="",ticket="test"){
  const pending=[];
  const request=new Request(origin+"/api/"+route,{
    headers:{Origin:origin,Cookie:cookie,"X-Turnstile":ticket},
    method:body?"POST":"GET",body:JSON.stringify(body)
  });
  const result=await onRequest({request,env,waitUntil:p=>pending.push(p)});
  await Promise.all(pending);
  return result;
}
beforeEach(async()=>{
  Object.assign(env,{MFA_KEY:randomToken(),RESET_ORIGIN:origin,RESEND_FROM:"sender@example.org",
    RESEND_API_KEY:"mock",TURNSTILE_SECRET:"mock",TURNSTILE_SITE_KEY:"public-test"});
  hostname="office.example.org";
  action="login";
  mail.length=0;
  globalThis.fetch=async(url,options)=>{
    if(url==="https://challenges.cloudflare.com/turnstile/v0/siteverify")
      return Response.json({success:options.body.get("response")==="test",action,hostname});
    assert.equal(url,"https://api.resend.com/emails");
    mail.push(JSON.parse(options.body));
    return Response.json({id:"mock"});
  };
  await api("estado");
  for(const table of ["factors","reset_limits","office_sessions","access_events","reset_links"])
    sqlite.exec("DELETE FROM "+table);
  sqlite.exec("UPDATE accounts SET verifier=NULL");
});
afterEach(()=>{globalThis.fetch=original});

async function requestReset(){
  action="recuperar-senha";
  assert.equal((await api(action,{email})).status,202);
  action="login";
  return mail.at(-1).text.match(/#redefinir=([a-f0-9]{64})/)[1];
}
async function register(){
  const token=await requestReset();
  const {secret,sealed}=await (await api("autenticador",{token})).json();
  const totp=new TOTP({secret:Secret.fromBase32(secret)});
  const previous=totp.generate({timestamp:Date.now()-30000});
  assert.equal((await api("redefinir-senha",{token,password})).status,400);
  assert.equal((await api("redefinir-senha",{token,password,sealed,otp:previous})).status,200);
  assert.ok(!sqlite.prepare("SELECT sealed FROM factors").get().sealed.includes(secret));
  return totp;
}
test("sem chaves, origem correta ou desafio válido, painel externo permanece fechado",async()=>{
  delete env.MFA_KEY;
  assert.equal((await api("login",{email,password})).status,503);
  env.MFA_KEY=randomToken();
  assert.equal((await api("login",{email,password},"","")).status,403);
  hostname="other.example.org";
  assert.equal((await api("login",{email,password})).status,403);
  hostname="office.example.org";
  assert.equal((await api("recuperar-senha",{email})).status,403);
  assert.equal(mail.length,0);
  assert.equal((await api("login",{email,password:"a".repeat(8200)})).status,413);
});
test("segundo fator obrigatório, uso único e inatividade de 30 minutos",async()=>{
  const totp=await register();
  assert.equal((await api("login",{email,password})).status,401);
  const credentials={email,password,otp:totp.generate()};
  const login=await api("login",credentials);
  assert.equal(login.status,200);
  const cookie=login.headers.get("set-cookie").split(";")[0];
  assert.equal((await api("login",credentials)).status,401);
  assert.equal((await api("painel",undefined,cookie)).status,200);
  assert.equal((await api("salvar",{title:"Teste",kind:"projeto"},cookie)).status,200);
  const view=await (await api("painel",undefined,cookie)).json();
  assert.ok(view.events.some(e=>e.actor===email && e.action==="Criação de projeto"));
  sqlite.exec("UPDATE office_sessions SET touched=touched-1801");
  assert.equal((await api("painel",undefined,cookie)).status,401);
});
test("trocar senha não revela nem substitui o autenticador",async()=>{
  const totp=await register();
  sqlite.exec("DELETE FROM reset_limits");
  const token=await requestReset();
  assert.deepEqual(await (await api("autenticador",{token})).json(),{registered:true});
  const next=crypto.randomUUID();
  assert.equal((await api("redefinir-senha",{token,password:next})).status,200);
  assert.equal((await api("login",{email,password:next})).status,401);
  assert.equal((await api("login",{email,password:next,otp:totp.generate()})).status,200);
});
test("alerta limitado e sem credenciais em sequência de falhas",async()=>{
  for(let n=0;n<6;n++) assert.equal((await api("login",{email,password})).status,401);
  assert.equal(mail.length,1);
  assert.deepEqual(mail[0].to,[email]);
  assert.ok(!JSON.stringify(mail).includes(password));
});
test("restauração local isolada preserva dados sem reabrir sessões",async()=>{
  await register();
  const dir=await mkdtemp(join(tmpdir(),"office-"));
  const path=join(dir,"copy.sqlite");
  try{
    await backup(sqlite,path);
    const restored=new DatabaseSync(path);
    try{
      restored.exec("DELETE FROM office_sessions; DELETE FROM reset_links; UPDATE accounts SET invitation=NULL, expires=0 WHERE verifier IS NULL;");
      assert.equal(restored.prepare("PRAGMA integrity_check").get().integrity_check,"ok");
      assert.equal(restored.prepare("SELECT email FROM factors").get().email,email);
      assert.equal(restored.prepare("SELECT count(*) n FROM office_sessions").get().n,0);
    }finally{restored.close()}
  }finally{await rm(dir,{recursive:true,force:true})}
});
