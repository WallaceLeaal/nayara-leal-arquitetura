import {test, beforeEach, afterEach} from "node:test";
import assert from "node:assert/strict";
import {env, sqlite, code} from "../free/test-db.mjs";
import {onRequest} from "../functions/api/[[path]].js";

const origin="https://localhost";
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
  Object.assign(env,{OFFICE_OWNER_EMAIL:email,RESET_ORIGIN:origin,RESEND_FROM:"onboarding@resend.dev",RESEND_API_KEY:"mock"});
  mail.length=0;
  globalThis.fetch=async (url,options)=>{
    mail.push({url,options,body:JSON.parse(options.body)});
    return Response.json({id:"mock"});
  };
  await api("estado");
  for (const table of ["office_sessions","reset_links","reset_limits","access_events"])
    sqlite.exec("DELETE FROM "+table);
  sqlite.exec("DELETE FROM accounts WHERE role!='owner'; UPDATE accounts SET verifier=NULL WHERE role='owner'");
  const token=await link();
  assert.equal((await api(change,{token,password})).status,200);
  sqlite.exec("DELETE FROM reset_limits");
  mail.length=0;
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
    sqlite.exec("DELETE FROM reset_limits WHERE scope LIKE 'cooldown:%'");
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

const member={name:"Equipe",email:"team@example.org",role:"editor"};
async function signIn(address=email,secret=password){
  const response=await api("login",{email:address,password:secret});
  assert.equal(response.status,200);
  return response.headers.get("set-cookie").split(";")[0];
}
async function invite(cookie,role="editor"){
  assert.equal((await api("convidar",{...member,role},cookie)).status,200);
  const message=mail.at(-1).body;
  assert.deepEqual(message.to,[member.email]);
  const token=message.text.match(/#convite=([a-f0-9]{64})/)[1];
  const row=sqlite.prepare("SELECT invitation,expires FROM accounts WHERE email=?").get(member.email);
  assert.notEqual(row.invitation,token);
  assert.ok(Math.abs(row.expires-Date.now()/1000-86400)<5);
  return token;
}
test("cadastro fechado mesmo com o antigo código e sem promoção por convite",async()=>{
  assert.equal((await api("ativar",{...member,code,password})).status,403);
  assert.equal((await api("convidar",member)).status,403);
  const admin=await signIn();
  assert.equal((await api("convidar",{...member,role:"owner"},admin)).status,400);
  assert.equal((await api("desativar",{email},admin)).status,400);
  const token=await invite(admin);
  await api(requestLink,{email:member.email});
  assert.equal(mail.length,1);
  assert.equal((await api(change,{token,password})).status,400);
  const results=await Promise.all([1,2].map(()=>api("aceitar-convite",{token,password,role:"owner",email})));
  assert.deepEqual(results.map(x=>x.status).sort(),[200,400]);
  const editor=await signIn(member.email);
  const view=await (await api("painel",undefined,editor)).json();
  assert.equal(view.actor.role,"editor");
  assert.deepEqual([view.stats,view.team,view.events],[[],[],[]]);
  for(const route of ["convidar","desativar","visibilidade","remover-foto"])
    assert.equal((await api(route,member,editor)).status,403);
  const draft={title:"Casa",kind:"projeto"};
  assert.equal((await api("salvar",{...draft,kind:"parceiro"},editor)).status,403);
  const {id}=await (await api("salvar",draft,editor)).json();
  assert.ok(id);
  assert.equal((await api("excluir-cadastro",{id},editor)).status,403);
  assert.ok(sqlite.prepare("SELECT id FROM entries WHERE id=?").get(id));
  sqlite.prepare("UPDATE entries SET published=1 WHERE id=?").run(id);
  assert.equal((await api("salvar",{...draft,id},editor)).status,403);
});
test("convite expirado, revogação, reenvio e desativação imediata",async()=>{
  const admin=await signIn();
  const expired=await invite(admin);
  sqlite.exec("UPDATE accounts SET expires=0 WHERE invitation IS NOT NULL");
  assert.equal((await api("aceitar-convite",{token:expired,password})).status,400);
  const canceled=await invite(admin);
  assert.equal((await api("desativar",member,admin)).status,200);
  const token=await invite(admin,"architect");
  assert.equal((await api("aceitar-convite",{token:canceled,password})).status,400);
  assert.equal((await api("aceitar-convite",{token,password})).status,200);
  const architect=await signIn(member.email);
  assert.equal((await api("convidar",member,architect)).status,403);
  const {id}=await (await api("salvar",{title:"Marca",kind:"parceiro"},architect)).json();
  assert.equal((await api("visibilidade",{id,publicar:true},architect)).status,200);
  await api(requestLink,member);
  const reset=mail.at(-1).body.text.split("#redefinir=")[1].slice(0,64);
  await api("desativar",member,admin);
  assert.equal((await api("painel",undefined,architect)).status,401);
  assert.equal((await api(change,{token:reset,password})).status,400);
  assert.equal((await api("login",{email:member.email,password})).status,401);
  assert.equal((await api("painel",undefined,admin)).status,200);
});
test("recuperação de um membro preserva a sessão do administrador",async()=>{
  const admin=await signIn();
  const token=await invite(admin);
  await api("aceitar-convite",{token,password});
  const editor=await signIn(member.email);
  await api(requestLink,member);
  const reset=mail.at(-1).body.text.split("#redefinir=")[1].slice(0,64);
  assert.equal((await api(change,{token:reset,password:replacement})).status,200);
  assert.equal((await api("painel",undefined,editor)).status,401);
  assert.equal((await api("painel",undefined,admin)).status,200);
  await signIn(member.email,replacement);
});
test("falha de envio invalida o convite e permite tentar novamente",async()=>{
  const admin=await signIn();
  const mock=globalThis.fetch;
  globalThis.fetch=async()=>new Response(null,{status:403});
  assert.equal((await api("convidar",member,admin)).status,502);
  assert.equal(sqlite.prepare("SELECT invitation FROM accounts WHERE email=?").get(member.email).invitation,null);
  globalThis.fetch=mock;
  await invite(admin);
});

test("a conta antiga prevalece e o primeiro e-mail configurado não pode substituir o titular",async()=>{
  const {teamSchema,ensureOwner}=await import("../lib/team.mjs");
  sqlite.exec("INSERT INTO owner SELECT 1,email,salt,verifier FROM accounts WHERE role='owner'; DELETE FROM accounts");
  try {
    for(const query of teamSchema) sqlite.exec(query);
    await ensureOwner((query,...args)=>args.length ? env.DB.prepare(query).bind(...args) : env.DB.prepare(query),{OFFICE_OWNER_EMAIL:member.email});
    await signIn();
    assert.equal(sqlite.prepare("SELECT count(*) n FROM accounts").get().n,1);
    const token=await link();
    await api(change,{token,password:replacement});
    for(const query of teamSchema) sqlite.exec(query);
    await signIn(email,replacement);
    assert.equal((await api("login",{email,password})).status,401);
  } finally { sqlite.exec("DELETE FROM owner") }
});

test("exclusão restrita a administrador e arquiteta, com fotos, acervo e auditoria",async()=>{
  const admin=await signIn();
  const token=await invite(admin,"architect");
  assert.equal((await api("aceitar-convite",{token,password})).status,200);
  const architect=await signIn(member.email);
  const create=async(kind,title)=>(await (await api("salvar",{kind,title},admin)).json()).id;
  const project=await create("projeto","Casa para excluir");
  const other=await create("projeto","Casa preservada");
  const partner=await create("parceiro","Parceiro para excluir");
  const photo=sqlite.prepare("INSERT INTO photos(entry,alt,data) VALUES(?,?,?) RETURNING id");
  const pic1=photo.get(project,"Fachada",new Uint8Array([1])).id;
  const pic2=photo.get(project,"Sala",new Uint8Array([2])).id;
  const picOther=photo.get(other,"Outro imóvel",new Uint8Array([3])).id;
  for(const id of [project,partner]) assert.equal((await api("visibilidade",{id,publicar:true},architect)).status,200);
  assert.equal((await api("foto/"+pic1)).status,200);
  assert.equal((await api("excluir-cadastro",{id:project})).status,401);
  assert.equal((await api("excluir-cadastro",{id:project},architect,"https://other.example.org")).status,403);
  for(const id of [null,0,-1,"1",1.5,Number.MAX_SAFE_INTEGER+1])
    assert.equal((await api("excluir-cadastro",{id},architect)).status,400);
  // Failure in the last statement must roll back photos and audit as well.
  sqlite.exec("CREATE TRIGGER block_delete BEFORE DELETE ON entries WHEN OLD.id="+project+" BEGIN SELECT RAISE(ABORT,'test'); END;");
  try{
    assert.equal((await api("excluir-cadastro",{id:project},architect)).status,503);
    assert.equal(sqlite.prepare("SELECT count(*) n FROM photos WHERE entry=?").get(project).n,2);
    assert.equal(sqlite.prepare("SELECT count(*) n FROM access_events WHERE action='Exclusão de projeto' AND target=?").get(String(project)).n,0);
  }finally{sqlite.exec("DROP TRIGGER block_delete")}
  assert.equal((await api("excluir-cadastro",{id:project},architect)).status,200);
  assert.equal((await api("excluir-cadastro",{id:partner},admin)).status,200);
  assert.equal((await api("excluir-cadastro",{id:project},admin)).status,404);
  for(const id of [pic1,pic2]) assert.equal((await api("foto/"+id)).status,404);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM photos WHERE entry=?").get(project).n,0);
  assert.ok(sqlite.prepare("SELECT id FROM photos WHERE id=?").get(picOther));
  const acervo=await (await api("acervo")).json();
  assert.ok(!acervo.entries.some(e=>[project,partner].includes(e.id)));
  const painel=await (await api("painel",undefined,admin)).json();
  assert.ok(!painel.entries.some(e=>[project,partner].includes(e.id)));
  assert.ok(painel.entries.some(e=>e.id===other));
  assert.ok(painel.events.some(e=>e.actor===member.email&&e.action==="Exclusão de projeto"&&e.target===String(project)));
  assert.ok(painel.events.some(e=>e.actor===email&&e.action==="Exclusão de parceiro"&&e.target===String(partner)));
});

test("fotos em duas resoluções, fallback legado e proteção das miniaturas",async()=>{
  const admin=await signIn();
  const {id}=await (await api("salvar",{title:"Galeria adaptativa",kind:"projeto"},admin)).json();
  const full=Buffer.from("UklGRkwAAABXRUJQVlA4IEAAAACwAwCdASpAACgAPjEYi0QiIaERVAAgAwSzgDsAfgAAFRpjHD4MwAD+9L7v//rgPzgPzgP4sf//ylXgsbm+AAAA","base64");
  const thumb=Buffer.from("UklGRjwAAABXRUJQVlA4IDAAAADwAQCdASoQAAoAAMASJaACdLoB+AAETAAA/vgEP/92T/cZ/tk/94z/5+ZfKKvbYAA=","base64");
  const prefix=Buffer.alloc(4);prefix.writeUInt32LE(full.length);
  const upload=async(body,variants=true)=>onRequest({request:new Request(origin+"/api/foto?id="+id+"&alt=Render"+(variants?"&variantes=1":""),{
    method:"POST",headers:{Origin:origin,Cookie:admin},body}),env,waitUntil:()=>{}});
  assert.equal((await upload(Buffer.concat([prefix,full,Buffer.from("inválida")]))).status,400);
  assert.equal((await upload(Buffer.concat([prefix,full,thumb]))).status,200);
  assert.equal((await upload(full,false)).status,200);
  const images=sqlite.prepare("SELECT id FROM photos WHERE entry=? ORDER BY id").all(id);
  const [modern,legacy]=images.map(f=>f.id);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM photo_previews WHERE photo=?").get(modern).n,1);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM photo_previews WHERE photo=?").get(legacy).n,0);
  for(const variant of ["","?mini=1"])assert.equal((await api("foto/"+modern+variant)).status,404);
  const read=async(route)=>Buffer.from(await (await api(route)).arrayBuffer());
  assert.equal((await api("visibilidade",{id,publicar:true},admin)).status,200);
  assert.deepEqual(await read("foto/"+modern),full);
  assert.deepEqual(await read("foto/"+modern+"?mini=1"),thumb);
  assert.deepEqual(await read("foto/"+legacy+"?mini=1"),full);
  assert.equal((await api("visibilidade",{id,publicar:false},admin)).status,200);
  assert.equal((await api("foto/"+modern+"?mini=1")).status,404);
  assert.equal((await api("remover-foto",{id:modern},admin)).status,200);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM photo_previews WHERE photo=?").get(modern).n,0);
  assert.equal((await upload(Buffer.concat([prefix,full,thumb]))).status,200);
  const newPhoto=sqlite.prepare("SELECT max(id) AS id FROM photos WHERE entry=?").get(id).id;
  assert.equal((await api("excluir-cadastro",{id},admin)).status,200);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM photo_previews WHERE photo=?").get(newPhoto).n,0);
});

test("CRM privado: cadastro, edição, filtros de dados, histórico e exclusão",async()=>{
  const admin=await signIn();
  const token=await invite(admin,"architect");
  assert.equal((await api("aceitar-convite",{token,password})).status,200);
  const architect=await signIn(member.email);
  const contact={name:"Contato teste",email:"cliente@example.test",phone:"(19) 99999-0000",city:"Porto Ferreira",state:"SP",project:"Residência",source:"indicacao",stage:"novo",value_cents:125000,next_contact:"2026-12-30"};
  assert.equal((await api("crm")).status,401);
  assert.equal((await api("crm-salvar",contact)).status,401);
  assert.equal((await api("crm-salvar",contact,architect,"https://other.example.org")).status,403);
  assert.equal((await api("crm-salvar",undefined,architect)).status,405);
  for(const invalid of [{stage:"owner"},{source:"x"},{name:""},{value_cents:-1},{value_cents:1.5},{next_contact:"2026-02-30"},{email:"invalido"},{state:"XX"},{phone:"abc"},{id:"0"}])
    assert.equal((await api("crm-salvar",{...contact,...invalid},architect)).status,400);
  const created=await api("crm-salvar",contact,architect);
  assert.equal(created.status,200);const {id}=await created.json();
  assert.ok(id);
  let list=(await (await api("crm",undefined,admin)).json()).contacts;
  assert.deepEqual(Object.fromEntries(Object.keys(contact).map(k=>[k,list.find(c=>c.id===id)[k]])),contact);
  assert.equal((await api("crm-salvar",{...contact,id,stage:"proposta",value_cents:150000},architect)).status,200);
  assert.equal((await api("crm-anotar",{id,note:"Reunião marcada."},architect)).status,200);
  assert.equal((await api("crm-anotar",{id,note:""},architect)).status,400);
  list=(await (await api("crm",undefined,admin)).json()).contacts;
  assert.equal(list.find(c=>c.id===id).stage,"proposta");
  assert.equal(list.find(c=>c.id===id).value_cents,150000);
  const history=(await (await api("crm-historico?id="+id,undefined,admin)).json()).history;
  assert.deepEqual(history.map(h=>h.kind),["nota","etapa","criado"]);
  assert.equal(history[1].detail,"novo|proposta");
  assert.equal(history[0].detail,"Reunião marcada.");
  const publicData=await (await api("acervo")).text();
  assert.ok(!publicData.includes(contact.email)&&!publicData.includes(contact.phone)&&!publicData.includes(id));
  assert.equal((await api("crm-historico?id="+id)).status,401);
  assert.equal((await api("crm-excluir",{id},architect)).status,200);
  assert.equal((await api("crm-historico?id="+id,undefined,admin)).status,404);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM crm_history WHERE contact=?").get(id).n,0);
  assert.equal((await api("crm-excluir",{id},admin)).status,404);
});

test("colaborador não pode consultar nem alterar CRM diretamente pela API",async()=>{
  const admin=await signIn();
  const token=await invite(admin,"editor");
  assert.equal((await api("aceitar-convite",{token,password})).status,200);
  const editor=await signIn(member.email);
  for(const route of ["crm","crm-historico?id="+crypto.randomUUID()])
    assert.equal((await api(route,undefined,editor)).status,403);
  for(const route of ["crm-salvar","crm-anotar","crm-excluir"])
    assert.equal((await api(route,{id:crypto.randomUUID()},editor)).status,403);
});
