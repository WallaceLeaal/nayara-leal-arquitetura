import {test, beforeEach, afterEach} from "node:test";
import assert from "node:assert/strict";
import {env, sqlite, code} from "../free/test-db.mjs";
import {onRequest} from "../functions/api/[[path]].js";

const origin="https://office.example.org";
const email="admin@example.org";
const password=crypto.randomUUID();
const replacement=crypto.randomUUID();
const mail=[];
const realFetch=globalThis.fetch;
const requestLink="recuperar-senha";
const change="redefinir-senha";

async function api(route, body, cookie="", source=origin) {
  const pending=[];
  const request=new Request(origin+"/api/"+route,{
    method:body?"POST":"GET",body:JSON.stringify(body),
    headers:{Origin:source,Cookie:cookie,"Content-Type":"application/json"}
  });
  const response=await onRequest({request,env,waitUntil:task=>pending.push(task)});
  await Promise.all(pending);
  return response;
}

beforeEach(async()=>{
  Object.assign(env,{RESET_ORIGIN:origin,RESEND_FROM:"onboarding@resend.dev",RESEND_API_KEY:"mock"});
  mail.length=0;
  globalThis.fetch=async (url,options)=>{
    mail.push({url,options,body:JSON.parse(options.body)});
    return Response.json({id:"mock"});
  };
  await api("estado");
  for (const table of ["owner","attempts","sessions","reset_links","reset_limits"])
    sqlite.exec("DELETE FROM "+table);
  assert.equal((await api("ativar",{email,password,code})).status,200);
});
afterEach(()=>{globalThis.fetch=realFetch});

async function link(){
  const result=await api(requestLink,{email});
  assert.equal(result.status,202);
  const {url,options,body}=mail.at(-1);
  assert.equal(url,"https://api.resend.com/emails");
  assert.equal(options.headers.Authorization,"Bearer mock");
  assert.deepEqual(body.to,[email]);
  const token=body.text.match(/#redefinir=([a-f0-9]{64})/)[1];
  assert.ok(body.html.includes(origin+"/area#redefinir="+token));
  assert.ok(!JSON.stringify(body).includes(password));
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM reset_links WHERE digest=?").get(token).n,0);
  return token;
}

test("troca única, aviso, revogação das sessões e login com a nova senha",async()=>{
  const login=await api("login",{email,password});
  const cookie=login.headers.get("set-cookie").split(";")[0];
  assert.equal((await api("painel",undefined,cookie)).status,200);
  const token=await link();
  assert.equal((await api(change,{token,password:"curta"})).status,400);
  assert.equal((await api(change,{token,password:replacement})).status,200);
  assert.equal((await api("painel",undefined,cookie)).status,401);
  assert.equal((await api("login",{email,password})).status,401);
  assert.equal((await api("login",{email,password:replacement})).status,200);
  assert.equal((await api(change,{token,password})).status,400);
  assert.equal(mail.length,2);
  assert.ok(!mail[1].body.text.includes(token));
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM reset_links").get().n,0);
});

test("envios simultâneos só podem alterar a senha uma vez",async()=>{
  const token=await link();
  const results=await Promise.all([replacement,crypto.randomUUID()].map(password=>api(change,{token,password})));
  assert.deepEqual(results.map(r=>r.status).sort(),[200,400]);
  assert.equal(mail.length,2);
});

test("resposta neutra, limitação de pedidos e ausência de dados sensíveis",async()=>{
  const unknown=await api(requestLink,{email:"other@example.org"});
  assert.equal(mail.length,0);
  const known=await api(requestLink,{email});
  const limited=await api(requestLink,{email});
  for (const response of [unknown,known,limited]){
    assert.equal(response.status,202);
    assert.equal(await response.text(),"true");
    assert.match(response.headers.get("cache-control"),/no-store/);
  }
  assert.equal(mail.length,1);
  for(let i=0;i<5;i++){
    sqlite.exec("DELETE FROM reset_limits WHERE scope='cooldown'");
    await api(requestLink,{email});
  }
  assert.equal(mail.length,3);
});

test("token expirado ou adulterado não altera a senha",async()=>{
  const token=await link();
  const expires=sqlite.prepare("SELECT expires FROM reset_links").get().expires;
  assert.ok(Math.abs(expires-Date.now()/1000-900)<5);
  assert.equal((await api(change,{token:"f".repeat(64),password:replacement})).status,400);
  sqlite.exec("UPDATE reset_links SET expires=0");
  assert.equal((await api(change,{token,password:replacement})).status,400);
  assert.equal((await api("login",{email,password})).status,200);
});

test("configuração ausente, origem insegura e origem cruzada",async()=>{
  assert.equal((await api(requestLink,{email},"","https://other.example.org")).status,403);
  assert.equal((await api(requestLink)).status,405);
  env.RESET_ORIGIN="http://invalid.example.org";
  assert.equal((await api(requestLink,{email})).status,503);
  env.RESET_ORIGIN=origin;
  delete env.RESEND_API_KEY;
  assert.equal((await (await api("estado")).json()).recovery,false);
  assert.equal((await api(requestLink,{email})).status,503);
  assert.equal(mail.length,0);
});

test("rejeição pelo provedor remove o link sem expor detalhes",async t=>{
  t.mock.method(console,"error",()=>{});
  globalThis.fetch=async()=>new Response(null,{status:403});
  assert.equal((await api(requestLink,{email})).status,202);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM reset_links").get().n,0);
});
