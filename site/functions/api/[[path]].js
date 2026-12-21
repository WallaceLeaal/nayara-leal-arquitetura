import {managementSchema,managementAction} from "../../lib/management.mjs";
import {operationsSchema,operationsAction} from "../../lib/operations.mjs";
import {submitLead} from "../../lib/lead.mjs";
import {categoryFor,ensureProjectCategory} from "../../lib/catalogue.mjs";
import {crmSchema,crmAction} from "../../lib/crm.mjs";
import {unpackPhoto,PACKED_MAX,LEGACY_MAX} from "../../lib/photo.mjs";
import {policy,alertOwner,verifyChallenge,readLimited,securitySchema,setup,verifyFactor} from "../../lib/security.mjs";
import {ensureOwner, normalize, teamAction, teamSchema} from "../../lib/team.mjs";
import {allow, recover, recoverySchema, recoveryOrigin} from "../../lib/recovery.mjs";

const ddl = [
  "CREATE TABLE IF NOT EXISTS office_proposals(id TEXT PRIMARY KEY,client TEXT NOT NULL,client_name TEXT NOT NULL,title TEXT NOT NULL,services TEXT NOT NULL,total_cents INTEGER NOT NULL,conditions TEXT NOT NULL,delivery TEXT NOT NULL,valid_until TEXT NOT NULL,status TEXT NOT NULL,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS office_proposals_updated ON office_proposals(updated_at)",
  "CREATE TABLE IF NOT EXISTS office_appointments(id TEXT PRIMARY KEY,title TEXT NOT NULL,day TEXT NOT NULL,time TEXT NOT NULL,notes TEXT NOT NULL,done INTEGER NOT NULL CHECK(done IN (0,1)))",
  "CREATE INDEX IF NOT EXISTS office_appointments_day ON office_appointments(day)",
  "CREATE TABLE IF NOT EXISTS site_content(id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS site_media(slot TEXT PRIMARY KEY CHECK(slot IN ('banner','portrait','logo')), alt TEXT NOT NULL, data BLOB NOT NULL)",
  ...recoverySchema,
  ...securitySchema,
  "CREATE TABLE IF NOT EXISTS owner(id INTEGER PRIMARY KEY CHECK(id=1), email TEXT, salt TEXT, verifier TEXT)",
  "CREATE TABLE IF NOT EXISTS counts(day TEXT, kind TEXT, n INTEGER, PRIMARY KEY(day,kind))",
  ...teamSchema,
  ...crmSchema,
  "CREATE TRIGGER IF NOT EXISTS proposal_unlink_client AFTER DELETE ON crm_contacts BEGIN UPDATE office_proposals SET client='' WHERE client=OLD.id; END",
  ...operationsSchema,
  ...managementSchema,
  "CREATE TABLE IF NOT EXISTS entries(id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT, title TEXT, detail TEXT, link TEXT, published INTEGER DEFAULT 0, category TEXT NOT NULL DEFAULT 'outros')",
  "CREATE TABLE IF NOT EXISTS photos(id INTEGER PRIMARY KEY AUTOINCREMENT, entry INTEGER, alt TEXT, data BLOB)",
  "CREATE INDEX IF NOT EXISTS gallery ON photos(entry)",
  "CREATE TABLE IF NOT EXISTS photo_previews(photo INTEGER PRIMARY KEY, data BLOB NOT NULL)",
  "CREATE TRIGGER IF NOT EXISTS delete_photo_preview AFTER DELETE ON photos BEGIN DELETE FROM photo_previews WHERE photo=OLD.id; END",
  "CREATE TABLE IF NOT EXISTS project_presentation(entry INTEGER PRIMARY KEY, cover INTEGER, featured INTEGER NOT NULL DEFAULT 1 CHECK(featured IN (0,1)), home_order INTEGER NOT NULL DEFAULT 0 CHECK(home_order BETWEEN 0 AND 5))",
  "CREATE UNIQUE INDEX IF NOT EXISTS project_home_order ON project_presentation(home_order) WHERE home_order>0",
  "CREATE TRIGGER IF NOT EXISTS presentation_delete_entry AFTER DELETE ON entries BEGIN DELETE FROM project_presentation WHERE entry=OLD.id; END",
  "CREATE TRIGGER IF NOT EXISTS presentation_delete_photo AFTER DELETE ON photos BEGIN UPDATE project_presentation SET cover=NULL WHERE cover=OLD.id; UPDATE project_presentation SET home_order=0 WHERE entry=OLD.entry AND NOT EXISTS(SELECT 1 FROM photos WHERE entry=OLD.entry); END"
];
const initialized = new WeakSet();
const headers = {"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
const json = (value,status=200,cookie) => Response.json(value,{status,headers:cookie?{...headers,"Set-Cookie":cookie}:headers});
const fail = (error,status=400)=>json({error},status);
async function hash(value) {
  const bytes = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
}
async function derive(password,salt,pepper,legacy=false) {
  const bytes=new TextEncoder();
  const k=await crypto.subtle.importKey("raw",bytes.encode(password),"PBKDF2",false,["deriveBits"]);
  const bits=await crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",salt:bytes.encode(salt),iterations:legacy?100000:600000},k,256);
  return (legacy?"":"v2:")+await hash(Array.from(new Uint8Array(bits)).join(".")+pepper);
}
const clean = (s,n)=>typeof s==="string"?s.trim().slice(0,n):"";
const cookie = (token,age)=>"__Host-nayara="+token+"; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age="+age;
export async function onRequest({request,env,waitUntil}) {
  try {
    const url=new URL(request.url);
    const route=url.pathname.slice(5);
    const post=request.method==="POST";
    if(post && request.headers.get("Origin")!==url.origin) return fail("Origem inválida",403);
    if(!post && request.method!=="GET") return fail("Método inválido",405);
    const {ready:configured,challenge,mfa}=policy(env,url);
    const db=env.DB;
    if(!db) return fail("Banco ainda não conectado.",503);
    if(!initialized.has(db)) {
      await db.batch(ddl.map(statement=>db.prepare(statement)));
      await ensureProjectCategory(db);
      initialized.add(db);
    }
    const sql=(s,...args)=>args.length?db.prepare(s).bind(...args):db.prepare(s);
    const list=async(s,...args)=>(await sql(s,...args).all()).results;
    const now=Math.floor(Date.now()/1000);
    if(!post && route==="sombra"){
      const angle=Number(url.searchParams.get("angulo"));
      if(!Number.isInteger(angle)||angle<10||angle>80) return fail("Ângulo inválido");
      return json({metros: Number((2.7/Math.tan(angle*Math.PI/180)).toFixed(2))});
    }
    if(post && route==="evento") {
      if(Number(request.headers.get("Content-Length"))>1024) return fail("Pedido muito grande.",413);
      const kind=url.searchParams.get("tipo");
      if(!["visita","pagina","whatsapp","instagram","mapa"].includes(kind)) return fail("Evento inválido");
      const day=new Date((now-10800)*1000).toISOString().slice(0,10);
      await sql("INSERT INTO counts VALUES(?,?,1) ON CONFLICT(day,kind) DO UPDATE SET n=n+1",day,kind).run();
      return json(true);
    }
    if(!post && route==="site-conteudo") {
      const row=await sql("SELECT value FROM site_content WHERE id=1").first();
      return json({content:row?JSON.parse(row.value):{},media:await list("SELECT slot,alt FROM site_media ORDER BY slot")});
    }
    if(!post && /^site-imagem\/(banner|portrait|logo)$/.test(route)){
      const photo=await sql("SELECT data FROM site_media WHERE slot=?",route.split("/")[1]).first();
      if(!photo)return fail("Imagem indisponível.",404);
      return new Response(new Uint8Array(photo.data),{headers:{"Content-Type":"image/webp","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
    }
    if(!post && route==="acervo") {
      const entries=await list("SELECT e.*,COALESCE(v.featured,1) AS featured FROM entries e LEFT JOIN project_presentation v ON v.entry=e.id WHERE e.published=1 ORDER BY e.id DESC");
      const photos=await list("SELECT p.id,p.entry,p.alt FROM photos p JOIN entries e ON e.id=p.entry LEFT JOIN project_presentation v ON v.entry=e.id WHERE e.published=1 ORDER BY CASE WHEN p.id=v.cover THEN 0 ELSE 1 END,p.id");
      const hero=await list("SELECT e.id AS entry,e.title,p.id AS photo,p.alt,v.home_order FROM project_presentation v JOIN entries e ON e.id=v.entry JOIN photos p ON p.id=COALESCE(v.cover,(SELECT MIN(id) FROM photos WHERE entry=e.id)) AND p.entry=e.id WHERE e.published=1 AND e.kind='projeto' AND v.home_order>0 ORDER BY v.home_order LIMIT 5");
      return json({entries,photos,hero});
    }
    if(!post && /^projeto\/[1-9]\d*$/.test(route)) {
      const id=Number(route.slice(8));
      if(!Number.isSafeInteger(id))return fail("Projeto indisponível.",404);
      const project=await sql("SELECT id,title,detail,category,link FROM entries WHERE id=? AND kind='projeto' AND published=1",id).first();
      if(!project)return fail("Projeto indisponível.",404);
      return json({project,photos:await list("SELECT p.id,p.alt FROM photos p LEFT JOIN project_presentation v ON v.entry=p.entry WHERE p.entry=? ORDER BY CASE WHEN p.id=v.cover THEN 0 ELSE 1 END,p.id",id)});
    }
    const secret=env.ACTIVATION_CODE;
    const ready=configured && typeof secret==="string" && secret.length>=24;
    if(route==="orcamento" && !post) return json({ready,siteKey:ready&&challenge?env.TURNSTILE_SITE_KEY:null});
    if(route==="estado" && !post) {
      if(ready && env.OFFICE_OWNER_EMAIL) await ensureOwner(sql,env);
      return json({ready,mfa,siteKey:challenge?env.TURNSTILE_SITE_KEY:null,recovery:ready && !!recoveryOrigin(env)});
    }
    if(route==="ativar") return fail("Cadastro público indisponível.",403);
    if(!ready && (post || !route.startsWith("foto/"))) return fail("Acesso do escritório ainda não configurado.",503);
    if(post && !["foto","site-imagem"].includes(route)){
      const bytes=await readLimited(request,8192);
      if(!bytes) return fail("Pedido muito grande.",413);
      let body;
      try{body=JSON.parse(new TextDecoder().decode(bytes))}catch{return fail("Pedido inválido.")}
      if(!body || typeof body!=="object" || Array.isArray(body)) return fail("Pedido inválido.");
      request=new Request(request.url,{method:"POST",headers:request.headers,body:bytes});
    }
    if(post && route==="orcamento"){
      if(!ready)return fail("Formulário indisponível. Use o WhatsApp.",503);
      return await submitLead({request,env,sql,db,now,hash,json,fail,challenge,verifyChallenge,waitUntil});
    }
    if(post && challenge && ["login","recuperar-senha"].includes(route) && !await verifyChallenge(env,request,route))
      return fail("Repita a verificação de segurança.",403);
    if(mfa && post && route==="autenticador") return await setup({request,sql,env,hash,now,fail,json});
    if(route==="recuperar-senha" || route==="redefinir-senha") {
      if(!ready) return fail("Acesso do escritório ainda não configurado.",503);
      return await recover({mfa,request,env,waitUntil,route,sql,now,hash,derive,json,fail,cookie});
    }
    const token=request.headers.get("Cookie")?.match(/(?:^|; *)__Host-nayara=([0-9a-f-]{72})(?:;|$)/)?.[1];
    const key=ready && token ? await hash(token+secret) : "";
    const actor=key ? await sql(`SELECT a.email,a.role,a.name FROM office_sessions l JOIN accounts a ON a.salt=l.account_salt
      WHERE l.token=? AND l.expires>? AND l.touched>? AND a.disabled=0 AND a.verifier IS NOT NULL`,key,now,now-1800).first() : null;
    if(actor && route!=="sair") await sql("UPDATE office_sessions SET touched=? WHERE token=? AND touched<?",now,key,now-30).run();
    const audit=(action,target,person=actor?.email || "Visitante")=>sql("INSERT INTO access_events(at,actor,action,target) VALUES(?,?,?,?)",now,person,action,String(target));
    const editor=actor?.role==="editor";
    if(!post && /^foto\/[1-9]\d*$/.test(route)) {
      const row=await sql("SELECT CASE WHEN ?=1 THEN COALESCE(photo_previews.data,photos.data) ELSE photos.data END AS data FROM photos JOIN entries ON entries.id=photos.entry LEFT JOIN photo_previews ON photo_previews.photo=photos.id WHERE photos.id=? AND (published=1 OR ?=1)",url.searchParams.get("mini")==="1"?1:0,Number(route.slice(5)),actor?1:0).first();
      if(!row)return fail("Foto indisponível",404);
      // D1 returns BLOB values as number[]. Passing that array directly to Response
      // serializes it as comma-separated text instead of returning the WebP bytes.
      return new Response(new Uint8Array(row.data),{headers:{...headers,"Content-Type":"image/webp"}});
    }
    if(!ready) return fail("Acesso do escritório ainda não configurado.",503);
    if(post && route==="login") {
      const ip=request.headers.get("CF-Connecting-IP") || "local";
      await sql("DELETE FROM reset_limits WHERE until_ts<=?",now).run();
      if(!await allow(sql,"login:"+await hash(ip+secret),now,600,12)) return fail("Aguarde dez minutos antes de tentar novamente.",429);
      const {email,password,otp}=await request.json();
      if(typeof password!=="string" || password.length>128) return fail("Senha inválida.");
      const address=normalize(email);
      const scope="account:"+await hash(address+secret);
      if(!await allow(sql,scope,now,600,10)) return fail("Aguarde dez minutos antes de tentar novamente.",429);
      const account=await sql("SELECT salt,verifier FROM accounts WHERE email=? AND disabled=0 AND verifier IS NOT NULL",address).first();
      const legacy=!!account && !account.verifier.startsWith("v2:");
      const candidate=await derive(password,account?.salt || crypto.randomUUID(),secret,legacy);
      const expected=account?.verifier || "0".repeat(67);
      let diff=candidate.length^expected.length;
      for(let i=0;i<candidate.length;i++) diff|=candidate.charCodeAt(i)^expected.charCodeAt(i);
      if(diff || !account || (mfa && !await verifyFactor({env,sql,now},address,otp))){
        await audit("Login recusado",scope.slice(8,20)).run();
        if(!await allow(sql,"fail:"+scope,now,600,4))
          waitUntil(alertOwner(env,sql,now).catch(()=>console.error("Falha ao entregar alerta de login.")));
        return fail("Confira e-mail, senha e código. Para configurar o autenticador, use Esqueci minha senha.",401);
      }
      const id=crypto.randomUUID()+crypto.randomUUID();
      const sessionKey=await hash(id+secret);
      const [,login]=await db.batch([
        sql("DELETE FROM office_sessions WHERE expires<=? OR touched<=?",now,now-1800),
        sql("INSERT INTO office_sessions SELECT ?,salt,?,? FROM accounts WHERE disabled=0 AND salt=?",sessionKey,now+28800,now,account.salt),
        sql("INSERT INTO access_events(at,actor,action,target) SELECT ?,?,'Entrada',? FROM office_sessions WHERE token=?",now,address,address,sessionKey),
        sql("DELETE FROM reset_limits WHERE scope=?",scope),
        sql("DELETE FROM access_events WHERE at<?",now-90*86400),
        ...(legacy?[sql("UPDATE accounts SET verifier=? WHERE salt=? AND disabled=0",await derive(password,account.salt,secret),account.salt)]:[])
      ]);
      if(!login.meta.changes) return fail("Entre novamente.",401);
      return json(true,200,cookie(id,28800));
    }
    if(post && ["aceitar-convite","convidar","desativar"].includes(route))
      return await teamAction({mfa,route,request,actor,sql,env,now,derive,hash,json,fail,cookie});
    if(!actor) return fail("Entre para acessar o painel.",401);
    if(!post && route==="relatorios"){
      if(!["owner","architect"].includes(actor.role))return fail("Acesso restrito aos relatórios.",403);
      const month=url.searchParams.get("mes")||"";
      if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||month<"1900-01"||month>"2100-12")return fail("Mês inválido.");
      const from=month+"-01",to=month+"-31";
      const start=Date.parse(from+"T00:00:00-03:00")/1000;
      const next=new Date(from+"T12:00:00Z");next.setUTCMonth(next.getUTCMonth()+1);
      const end=Date.parse(next.toISOString().slice(0,10)+"T00:00:00-03:00")/1000;
      const [contacts,proposals,works,tasks,appointments,audience,finance]=await Promise.all([
        list("SELECT source,COUNT(*) AS n FROM crm_contacts WHERE created_at>=? AND created_at<? GROUP BY source ORDER BY source",start,end),
        list("SELECT status,COUNT(*) AS n,SUM(total_cents) AS cents FROM office_proposals WHERE created_at>=? AND created_at<? GROUP BY status ORDER BY status",start,end),
        list("SELECT status,COUNT(*) AS n FROM work_projects WHERE due_date BETWEEN ? AND ? AND status<>'arquivada' GROUP BY status",from,to),
        list("SELECT t.done,COUNT(*) AS n FROM work_tasks t JOIN work_projects w ON w.id=t.work WHERE t.due_date BETWEEN ? AND ? AND w.status<>'arquivada' GROUP BY t.done",from,to),
        list("SELECT done,COUNT(*) AS n FROM office_appointments WHERE day BETWEEN ? AND ? GROUP BY done",from,to),
        list("SELECT kind,SUM(n) AS n FROM counts WHERE day BETWEEN ? AND ? GROUP BY kind",from,to),
        list("SELECT kind,description,category,amount_cents,due_date,paid_date FROM finance_entries WHERE due_date BETWEEN ? AND ? OR paid_date BETWEEN ? AND ? ORDER BY due_date,id",from,to,from,to)
      ]);
      const paid=finance.filter(e=>e.paid_date.startsWith(month)),open=finance.filter(e=>!e.paid_date&&e.due_date.startsWith(month));
      const sum=(rows,kind)=>rows.filter(e=>e.kind===kind).reduce((n,e)=>n+e.amount_cents,0);
      const received=sum(paid,"receita"),spent=sum(paid,"despesa");
      return json({month,contacts,proposals,works,tasks,appointments,audience,finance,metrics:{
        received,spent,balance:received-spent,receivable:sum(open,"receita"),payable:sum(open,"despesa"),
        contacts:contacts.reduce((n,e)=>n+e.n,0),proposals:proposals.reduce((n,e)=>n+e.n,0),
        accepted:proposals.filter(e=>e.status==="aceita").reduce((n,e)=>n+e.cents,0),
        works:works.reduce((n,e)=>n+e.n,0),tasks:tasks.reduce((n,e)=>n+e.n,0),completedTasks:tasks.filter(e=>e.done).reduce((n,e)=>n+e.n,0)
      }});
    }
    if(!post && route==="notificacoes"){
      if(!["owner","architect"].includes(actor.role))return fail("Acesso restrito.",403);
      const today=new Date((now-10800)*1000).toISOString().slice(0,10);
      const until=new Date((now-10800+7*86400)*1000).toISOString().slice(0,10);
      const rows=await list(`WITH pending AS (
        SELECT 'lead' AS kind,id,name AS title,'' AS due,'' AS target,0 AS priority FROM crm_contacts WHERE source='site' AND stage='novo'
        UNION ALL
        SELECT 'return',id,name,next_contact,'',1 FROM crm_contacts WHERE stage NOT IN ('fechado','perdido') AND next_contact<>'' AND next_contact<=? AND NOT(source='site' AND stage='novo')
        UNION ALL
        SELECT 'work',id,title,due_date,'',2 FROM work_projects WHERE status NOT IN ('concluida','arquivada') AND due_date<>'' AND due_date<=?
        UNION ALL
        SELECT 'task',t.id,t.title,t.due_date,t.work,2 FROM work_tasks t JOIN work_projects w ON w.id=t.work WHERE t.done=0 AND w.status NOT IN ('concluida','arquivada') AND t.due_date<>'' AND t.due_date<=?
        UNION ALL
        SELECT CASE WHEN kind='receita' THEN 'receive' ELSE 'pay' END,id,description,due_date,'',3 FROM finance_entries WHERE paid_date='' AND due_date<=?
        UNION ALL
        SELECT 'appointment',id,title,day,'',1 FROM office_appointments WHERE done=0 AND day<=?
      ) SELECT kind,id,title,due,target,COUNT(*) OVER() AS total FROM pending ORDER BY CASE WHEN due<>'' AND due<? THEN 0 WHEN kind='lead' THEN 1 ELSE 2 END,due,priority,id LIMIT 50`,until,until,until,until,until,today);
      return json({total:rows[0]?.total||0,items:rows.map(({kind,id,title,due,target})=>({kind,id,title,due,target}))});
    }
    if(["propostas","propostas-salvar","propostas-excluir"].includes(route)){
      if(!["owner","architect"].includes(actor.role))return fail("Acesso restrito às propostas.",403);
      if(!post&&route==="propostas"){
        const rows=await list("SELECT p.*,EXISTS(SELECT 1 FROM management_contracts c WHERE c.proposal=p.id) AS converted FROM office_proposals p ORDER BY updated_at DESC,id LIMIT 500");
        return json({proposals:rows.map(p=>({...p,services:JSON.parse(p.services)}))});
      }
      if(!post||route==="propostas")return fail("Método inválido.",405);
      const input=await request.json(),id=input.id||crypto.randomUUID();
      const idValid=value=>typeof value==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
      if(!idValid(id))return fail("Proposta inválida.");
      if(input.id&&await sql("SELECT id FROM management_contracts WHERE proposal=?",id).first())return fail("Proposta convertida: preserve o registro original do contrato.",409);
      if(route==="propostas-excluir"){
        const [removed]=await db.batch([sql("DELETE FROM office_proposals WHERE id=?",id),sql("INSERT INTO access_events(at,actor,action,target) SELECT ?,?,?,? WHERE changes()=1",now,actor.email,"Exclusão de proposta",id)]);
        return removed.meta.changes?json(true):fail("Proposta não encontrada.",404);
      }
      const {client,client_name,title,services,conditions,delivery,valid_until,status}=input;
      const valid=(v,max,required=false)=>typeof v==="string"&&v.length<=max&&(!required||!!v.trim());
      const validDate=v=>valid(v,10,true)&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&v>="1900-01-01"&&v<="2100-12-31"&&!Number.isNaN(Date.parse(v+"T00:00:00Z"))&&new Date(v+"T00:00:00Z").toISOString().slice(0,10)===v;
      if(!valid(client,36)||client&&!idValid(client)||!valid(client_name,110,true)||!valid(title,110,true)||!valid(conditions,700,true)||!valid(delivery,180,true)||!validDate(valid_until)||!["rascunho","enviada","aceita","recusada"].includes(status)||!Array.isArray(services)||!services.length||services.length>20)return fail("Confira todos os campos da proposta.");
      if(services.some(s=>!s||!valid(s.description,150,true)||!Number.isSafeInteger(s.amount_cents)||s.amount_cents<0||s.amount_cents>10000000000))return fail("Confira descrição e valor dos serviços.");
      const linked=client?await sql("SELECT name FROM crm_contacts WHERE id=?",client).first():null;
      if(client&&!linked)return fail("Cliente não encontrado no CRM.",404);
      const items=services.map(s=>({description:s.description.trim(),amount_cents:s.amount_cents})),sum=items.reduce((n,s)=>n+s.amount_cents,0);
      if(sum<=0||sum>10000000000)return fail("Informe um total de proposta válido.");
      const values=[client,linked?.name||client_name.trim(),title.trim(),JSON.stringify(items),sum,conditions.trim(),delivery.trim(),valid_until,status];
      const q=input.id?sql("UPDATE office_proposals SET client=?,client_name=?,title=?,services=?,total_cents=?,conditions=?,delivery=?,valid_until=?,status=?,updated_at=? WHERE id=?",...values,now,id):sql("INSERT INTO office_proposals SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM office_proposals)<500",id,...values,now,now);
      const [saved]=await db.batch([q,sql("INSERT INTO access_events(at,actor,action,target) SELECT ?,?,?,? WHERE changes()=1",now,actor.email,input.id?"Edição de proposta":"Criação de proposta",id)]);
      return saved.meta.changes?json({id}):fail("Proposta indisponível ou limite atingido.",409);
    }
    if(route==="agenda"||route==="agenda-salvar"||route==="agenda-excluir"){
      if(!["owner","architect"].includes(actor.role))return fail("Acesso restrito.",403);
      const validDate=day=>typeof day==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(day)&&day>="1900-01-01"&&day<="2100-12-31"&&!Number.isNaN(Date.parse(day+"T00:00:00Z"))&&new Date(day+"T00:00:00Z").toISOString().slice(0,10)===day;
      if(!post&&route==="agenda"){
        const month=url.searchParams.get("mes")||"";
        if(!validDate(month+"-01"))return fail("Mês inválido.");
        const from=month+"-01",to=month+"-31";
        const rows=await list(`WITH events AS (
          SELECT 'appointment' AS kind,id,title,day AS due,'' AS target,time,notes,done FROM office_appointments
          UNION ALL SELECT 'return',id,name,next_contact,'','','',0 FROM crm_contacts WHERE stage NOT IN ('fechado','perdido')
          UNION ALL SELECT 'work',id,title,due_date,'','','',CASE WHEN status='concluida' THEN 1 ELSE 0 END FROM work_projects WHERE status<>'arquivada'
          UNION ALL SELECT 'task',t.id,t.title,t.due_date,t.work,'','',t.done FROM work_tasks t JOIN work_projects w ON w.id=t.work WHERE w.status<>'arquivada'
          UNION ALL SELECT CASE WHEN kind='receita' THEN 'receive' ELSE 'pay' END,id,description,due_date,'','','',CASE WHEN paid_date<>'' THEN 1 ELSE 0 END FROM finance_entries
        ) SELECT * FROM events WHERE due BETWEEN ? AND ? ORDER BY due,time,kind,id LIMIT 1001`,from,to);
        return json({items:rows.slice(0,1000),truncated:rows.length>1000});
      }
      if(!post||route==="agenda")return fail("Método inválido.",405);
      const input=await request.json();
      const id=input.id||crypto.randomUUID();
      if(typeof id!=="string"||! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id))return fail("Compromisso inválido.");
      if(route==="agenda-excluir"){
        const [removed]=await db.batch([sql("DELETE FROM office_appointments WHERE id=?",id),sql("INSERT INTO access_events(at,actor,action,target) SELECT ?,?,?,? WHERE changes()=1",now,actor.email,"Exclusão de compromisso",id)]);
        return removed.meta.changes?json(true):fail("Compromisso não encontrado.",404);
      }
      const {title,day,time,notes,done}=input;
      if(typeof title!=="string"||!title.trim()||title.length>110||!validDate(day)||typeof time!=="string"||! /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)&&time!==""||typeof notes!=="string"||notes.length>800||typeof done!=="boolean")return fail("Confira os campos do compromisso.");
      const q=input.id?sql("UPDATE office_appointments SET title=?,day=?,time=?,notes=?,done=? WHERE id=?",title.trim(),day,time,notes.trim(),done?1:0,id):sql("INSERT INTO office_appointments SELECT ?,?,?,?,?,? WHERE (SELECT count(*) FROM office_appointments)<1000",id,title.trim(),day,time,notes.trim(),done?1:0);
      const [saved]=await db.batch([q,sql("INSERT INTO access_events(at,actor,action,target) SELECT ?,?,?,? WHERE changes()=1",now,actor.email,input.id?"Edição de compromisso":"Criação de compromisso",id)]);
      return saved.meta.changes?json({id}):fail("Compromisso indisponível ou limite atingido.",409);
    }
    if(route==="gestao"||route.startsWith("gestao-"))return await managementAction({route,post,request,actor,sql,list,db,now,json,fail});
    if(route==="obras"||route.startsWith("obras-")||route==="financeiro"||route.startsWith("financeiro-"))return await operationsAction({route,post,request,actor,sql,list,db,now,json,fail});
    if(route==="crm"||route.startsWith("crm-"))return await crmAction({route,post,request,url,actor,sql,list,db,now,json,fail});
    if(!post && route==="painel") return json({
      actor,
      team:actor.role==="owner" ? await list(`SELECT name,email,role,
        CASE WHEN disabled THEN 'Desativado' WHEN verifier IS NOT NULL THEN 'Ativo'
        WHEN expires<=? THEN 'Expirado' ELSE 'Pendente' END AS status
        FROM accounts WHERE role!='owner' ORDER BY name`,now) : [],
      events:actor.role==="owner" ? await list("SELECT at,actor,action,target FROM access_events ORDER BY id DESC LIMIT 20") : [],
      entries:await list(editor ? "SELECT * FROM entries WHERE kind='projeto' AND published=0 ORDER BY id DESC" : "SELECT * FROM entries ORDER BY id DESC"),
      photos:await list(editor ? "SELECT p.id,p.entry,p.alt FROM photos p JOIN entries e ON e.id=p.entry WHERE e.kind='projeto' AND e.published=0 ORDER BY p.id" : "SELECT id,entry,alt FROM photos ORDER BY id"),
      presentation:editor ? [] : await list("SELECT entry,cover,featured,home_order FROM project_presentation ORDER BY home_order,entry"),
      stats:editor ? [] : await list("SELECT * FROM counts WHERE day>=date('now','-3 hours','-29 days') ORDER BY day DESC")
    });
    if(!post) return fail("Não encontrado",404);
    if(route==="sair") {
      await db.batch([sql("DELETE FROM office_sessions WHERE token=?",key),audit("Saída",actor.email)]);
      return json(true,200,cookie("",0));
    }
    if(editor && !["salvar","foto"].includes(route)) return fail("Seu perfil permite apenas preparar rascunhos de projetos.",403);
    if(route==="site-imagem"){
      if(!["owner","architect"].includes(actor.role))return fail("Acesso restrito.",403);
      const slot=url.searchParams.get("slot"),alt=clean(url.searchParams.get("alt"),180);
      if(!["banner","portrait","logo"].includes(slot)||!alt)return fail("Escolha a imagem e descreva seu conteúdo.");
      const bytes=await readLimited(request,LEGACY_MAX);
      const image=bytes&&unpackPhoto(bytes,false);
      if(!image)return fail("Imagem WebP inválida ou acima do limite.");
      await db.batch([sql("INSERT INTO site_media(slot,alt,data) VALUES(?,?,?) ON CONFLICT(slot) DO UPDATE SET alt=excluded.alt,data=excluded.data",slot,alt,image.full.buffer),audit("Imagem do site",slot)]);
      return json(true);
    }
    if(route==="site-restaurar-imagem"){
      if(!["owner","architect"].includes(actor.role))return fail("Acesso restrito.",403);
      const {slot}=await request.json();
      if(!["banner","portrait","logo"].includes(slot))return fail("Imagem inválida.");
      await db.batch([sql("DELETE FROM site_media WHERE slot=?",slot),audit("Restauração de imagem",slot)]);
      return json(true);
    }
    if(route==="site-conteudo"){
      if(!["owner","architect"].includes(actor.role))return fail("Acesso restrito.",403);
      const input=await request.json(),content={};
      const limits={"headline":120,"intro":300,"about1":650,"about2":650,"quote":220,"service1title":60,"service1text":230,"service2title":60,"service2text":230,"service3title":60,"service3text":230,"service4title":60,"service4text":230,"whatsapp":13,"instagram":30,"email":254};
      for(const [key,max] of Object.entries(limits)){
        if(typeof input[key]!=="string"||input[key].length>max)return fail("Confira o tamanho dos campos.");
        const value=input[key].trim();if(value)content[key]=value;
      }
      if(content.whatsapp&&!/^55[1-9]\d9\d{8}$/.test(content.whatsapp))return fail("WhatsApp: use 55 + DDD + celular, somente números.");
      if(content.instagram&&!/^[a-zA-Z0-9._]{1,30}$/.test(content.instagram))return fail("Instagram: informe apenas o usuário.");
      if(content.email&&!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(content.email))return fail("E-mail inválido.");
      await db.batch([sql("INSERT INTO site_content(id,value) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value",JSON.stringify(content)),audit("Personalização do site","conteúdo")]);
      return json(true);
    }
    if(route==="foto") {
      const entry=Number(url.searchParams.get("id"));
      const alt=clean(url.searchParams.get("alt"),180);
      if(!alt || !await sql("SELECT 1 FROM entries WHERE id=? AND kind='projeto' AND published=0",entry).first()) return fail("Selecione um rascunho e descreva a foto.");
      const variants=url.searchParams.get("variantes")==="1";
      const bytes=await readLimited(request,variants?PACKED_MAX:LEGACY_MAX);
      if(!bytes) return fail("Imagem acima do limite de envio.",413);
      const images=unpackPhoto(bytes,variants);
      if(!images) return fail("Imagem WebP inválida ou acima do limite.");
      const insert=sql("INSERT INTO photos(entry,alt,data) SELECT ?,?,? WHERE (SELECT count(*) FROM photos WHERE entry=?)<20 AND EXISTS(SELECT 1 FROM entries WHERE id=? AND published=0)",entry,alt,images.full.buffer,entry,entry);
      const saved=images.thumb?(await db.batch([
        insert,
        sql("INSERT INTO photo_previews(photo,data) SELECT last_insert_rowid(),? WHERE changes()=1",images.thumb.buffer)
      ]))[0]:await insert.run();
      if(saved.meta.changes) await audit("Envio de foto",entry).run();
      return saved.meta.changes?json(true):fail("Limite de 20 fotos por projeto ou rascunho indisponível.");
    }
    const input=await request.json();
    const id=Number(input.id)||0;
    if(route==="salvar") {
      const title=clean(input.title,110), detail=clean(input.detail,800), link=clean(input.link,300);
      if(editor && input.kind!=="projeto") return fail("Acesso restrito.",403);
      if(!title || !["projeto","parceiro"].includes(input.kind)) return fail("Confira o nome e o tipo.");
      let category;
      try {category=categoryFor(input.kind,input.category)}catch(error){return fail(error.message)}
      if(link && !URL.canParse(link)) return fail("URL inválida.");
      if(link && new URL(link).protocol!=="https:") return fail("Use um link HTTPS.");
      if(id) {
        const updated=await sql("UPDATE entries SET title=?,detail=?,link=?,category=COALESCE(?,category) WHERE id=? AND kind=? AND (?=0 OR published=0)",title,detail,link,category,id,input.kind,editor?1:0).run();
        if(!updated.meta.changes) return fail("Projeto indisponível para edição.",403);
      }
      else {
        const row=await sql("INSERT INTO entries(kind,title,detail,link,category) VALUES(?,?,?,?,?) RETURNING id",input.kind,title,detail,link,category??"outros").first();
        await audit("Criação de "+input.kind,row.id).run();
        return json(row);
      }
      await audit("Edição de "+input.kind,id).run();
    } else if(route==="apresentacao") {
      if(!["owner","architect"].includes(actor.role))return fail("Acesso restrito.",403);
      const {cover,featured,home_order:order}=input;
      if(!Number.isSafeInteger(input.id)||input.id<=0||!Number.isSafeInteger(cover)||cover<0||typeof featured!=="boolean"||!Number.isInteger(order)||order<0||order>5)return fail("Confira a capa e a posição do destaque.");
      if(!await sql("SELECT id FROM entries WHERE id=? AND kind='projeto'",id).first())return fail("Projeto não encontrado.",404);
      if(cover&&!await sql("SELECT id FROM photos WHERE entry=? AND id=?",id,cover).first())return fail("Escolha uma foto deste projeto.");
      if(order&&!await sql("SELECT id FROM photos WHERE entry=? LIMIT 1",id).first())return fail("Adicione uma foto antes de destacar.");
      if(order&&await sql("SELECT entry FROM project_presentation WHERE home_order=? AND entry<>?",order,id).first())return fail("Posição utilizada por outro projeto. Escolha uma posição livre.",409);
      const updated=await sql("INSERT INTO project_presentation(entry,cover,featured,home_order) SELECT e.id,?,?,? FROM entries e WHERE e.id=? AND e.kind='projeto' AND (?=0 OR EXISTS(SELECT 1 FROM photos WHERE id=? AND entry=e.id)) AND (?=0 OR EXISTS(SELECT 1 FROM photos WHERE entry=e.id)) ON CONFLICT(entry) DO UPDATE SET cover=excluded.cover,featured=excluded.featured,home_order=excluded.home_order",cover||null,featured?1:0,order,id,cover,cover,order).run();
      if(!updated.meta.changes)return fail("Projeto ou foto indisponível.");
      await audit("Apresentação do projeto",id).run();
    } else if(route==="visibilidade") {
      const change=await sql("UPDATE entries SET published=? WHERE id=? AND (?=0 OR kind='parceiro' OR EXISTS(SELECT 1 FROM photos WHERE entry=?))",input.publicar?1:0,id,input.publicar?1:0,id).run();
      if(change.meta.changes) await audit(input.publicar?"Publicação":"Retorno a rascunho",id).run();
      if(!change.meta.changes) return fail("Adicione uma foto antes de publicar.");
    } else if(route==="excluir-cadastro") {
      if(!["owner","architect"].includes(actor.role)) return fail("Acesso restrito.",403);
      if(!Number.isSafeInteger(input.id)||input.id<=0) return fail("Cadastro inválido.");
      // Keep the deletion, associated photos and audit entry in a single database transaction.
      const [,,removed]=await db.batch([
        sql("DELETE FROM photos WHERE entry=? AND EXISTS(SELECT 1 FROM entries WHERE id=? AND kind IN ('projeto','parceiro'))",id,id),
        sql("INSERT INTO access_events(at,actor,action,target) SELECT ?,?,'Exclusão de '||kind,CAST(id AS TEXT) FROM entries WHERE id=? AND kind IN ('projeto','parceiro')",now,actor.email,id),
        sql("DELETE FROM entries WHERE id=? AND kind IN ('projeto','parceiro')",id)
      ]);
      if(!removed.meta.changes) return fail("Cadastro não encontrado.",404);
    } else if(route==="remover-foto") {
      const removed=await sql("DELETE FROM photos WHERE id=? AND entry IN (SELECT id FROM entries WHERE published=0)",id).run();
      if(removed.meta.changes) await audit("Remoção de foto",id).run();
    } else return fail("Não encontrado",404);
    return json(true);
  } catch {
    return fail("Não foi possível concluir. Tente novamente.",503);
  }
}
