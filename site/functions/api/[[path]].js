import {ensureOwner, normalize, teamAction, teamSchema} from "../../lib/team.mjs";
import {allow, recover, recoverySchema, recoveryOrigin} from "../../lib/recovery.mjs";

const ddl = [
  ...recoverySchema,
  "CREATE TABLE IF NOT EXISTS owner(id INTEGER PRIMARY KEY CHECK(id=1), email TEXT, salt TEXT, verifier TEXT)",
  "CREATE TABLE IF NOT EXISTS counts(day TEXT, kind TEXT, n INTEGER, PRIMARY KEY(day,kind))",
  ...teamSchema,
  "CREATE TABLE IF NOT EXISTS entries(id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT, title TEXT, detail TEXT, link TEXT, published INTEGER DEFAULT 0)",
  "CREATE TABLE IF NOT EXISTS photos(id INTEGER PRIMARY KEY AUTOINCREMENT, entry INTEGER, alt TEXT, data BLOB)",
  "CREATE INDEX IF NOT EXISTS gallery ON photos(entry)"
];
let initialized = false;
const headers = {"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
const json = (value,status=200,cookie) => Response.json(value,{status,headers:cookie?{...headers,"Set-Cookie":cookie}:headers});
const fail = (error,status=400)=>json({error},status);
async function hash(value) {
  const bytes = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
}
async function derive(password,salt,pepper) {
  const bytes=new TextEncoder();
  const k=await crypto.subtle.importKey("raw",bytes.encode(password),"PBKDF2",false,["deriveBits"]);
  const bits=await crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",salt:bytes.encode(salt),iterations:100000},k,256);
  return hash(Array.from(new Uint8Array(bits)).join(".")+pepper);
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
    const db=env.DB;
    if(!db) return fail("Banco ainda não conectado.",503);
    if(!initialized) {
      await db.batch(ddl.map(statement=>db.prepare(statement)));
      await ensureOwner((q,...args)=>db.prepare(q).bind(...args),env);
      initialized=true;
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
      const kind=url.searchParams.get("tipo");
      if(!["visita","pagina","whatsapp","instagram","mapa"].includes(kind)) return fail("Evento inválido");
      const day=new Date((now-10800)*1000).toISOString().slice(0,10);
      await sql("INSERT INTO counts VALUES(?,?,1) ON CONFLICT(day,kind) DO UPDATE SET n=n+1",day,kind).run();
      return json(true);
    }
    if(!post && route==="acervo") {
      const entries=await list("SELECT * FROM entries WHERE published=1 ORDER BY id DESC");
      const photos=await list("SELECT p.id,p.entry,p.alt FROM photos p JOIN entries e ON e.id=p.entry WHERE e.published=1 ORDER BY p.id");
      return json({entries,photos});
    }
    const secret=env.ACTIVATION_CODE;
    const ready=typeof secret==="string" && secret.length>=24;
    if(route==="estado" && !post) return json({ready,recovery:ready && !!recoveryOrigin(env)});
    if(route==="ativar") return fail("Cadastro público indisponível.",403);
    if(route==="recuperar-senha" || route==="redefinir-senha") {
      if(!ready) return fail("Acesso do escritório ainda não configurado.",503);
      return await recover({request,env,waitUntil,route,sql,now,hash,derive,json,fail,cookie});
    }
    const token=request.headers.get("Cookie")?.match(/(?:^|; *)__Host-nayara=([0-9a-f-]{72})(?:;|$)/)?.[1];
    const key=ready && token ? await hash(token+secret) : "";
    const actor=key ? await sql(`SELECT a.email,a.role,a.name FROM logins l JOIN accounts a ON a.salt=l.account_salt
      WHERE l.token=? AND l.expires>? AND a.disabled=0 AND a.verifier IS NOT NULL`,key,now).first() : null;
    const editor=actor?.role==="editor";
    if(!post && /^foto\/[1-9]\d*$/.test(route)) {
      const row=await sql("SELECT data FROM photos JOIN entries ON entries.id=photos.entry WHERE photos.id=? AND (published=1 OR ?=1)",Number(route.slice(5)),actor?1:0).first();
      return row?new Response(row.data,{headers:{...headers,"Content-Type":"image/webp"}}):fail("Foto indisponível",404);
    }
    if(!ready) return fail("Acesso do escritório ainda não configurado.",503);
    if(post && route==="login") {
      const ip=request.headers.get("CF-Connecting-IP") || "local";
      await sql("DELETE FROM reset_limits WHERE until_ts<=?",now).run();
      if(!await allow(sql,"login:"+await hash(ip+secret),now,600,12)) return fail("Aguarde dez minutos antes de tentar novamente.",429);
      const {email,password}=await request.json();
      if(typeof password!=="string" || password.length>128) return fail("Senha inválida.");
      const account=await sql("SELECT salt,verifier FROM accounts WHERE email=? AND disabled=0 AND verifier IS NOT NULL",normalize(email)).first();
      const candidate=await derive(password,account?.salt || crypto.randomUUID(),secret);
      const expected=account?.verifier || "0".repeat(64);
      let diff=0;
      for(let i=0;i<64;i++) diff|=candidate.charCodeAt(i)^expected.charCodeAt(i);
      if(diff || !account) return fail("Confira o e-mail e a senha.",401);
      const id=crypto.randomUUID()+crypto.randomUUID();
      const [,login]=await db.batch([sql("DELETE FROM logins WHERE expires<=?",now),
        sql("INSERT INTO logins SELECT ?,salt,? FROM accounts WHERE disabled=0 AND salt=?",await hash(id+secret),now+28800,account.salt)]);
      if(!login.meta.changes) return fail("Entre novamente.",401);
      return json(true,200,cookie(id,28800));
    }
    if(post && ["aceitar-convite","convidar","desativar"].includes(route))
      return await teamAction({route,request,actor,sql,env,now,derive,hash,json,fail,cookie});
    if(!actor) return fail("Entre para acessar o painel.",401);
    if(!post && route==="painel") return json({
      actor,
      team:actor.role==="owner" ? await list(`SELECT name,email,role,
        CASE WHEN disabled THEN 'Desativado' WHEN verifier IS NOT NULL THEN 'Ativo'
        WHEN expires<=? THEN 'Expirado' ELSE 'Pendente' END AS status
        FROM accounts WHERE role!='owner' ORDER BY name`,now) : [],
      events:actor.role==="owner" ? await list("SELECT at,action,target FROM access_events ORDER BY id DESC LIMIT 20") : [],
      entries:await list(editor ? "SELECT * FROM entries WHERE kind='projeto' AND published=0 ORDER BY id DESC" : "SELECT * FROM entries ORDER BY id DESC"),
      photos:await list("SELECT id,entry,alt FROM photos ORDER BY id"),
      stats:editor ? [] : await list("SELECT * FROM counts WHERE day>=date('now','-3 hours','-29 days') ORDER BY day DESC")
    });
    if(!post) return fail("Não encontrado",404);
    if(route==="sair") {
      await sql("DELETE FROM logins WHERE token=?",key).run();
      return json(true,200,cookie("",0));
    }
    if(editor && !["salvar","foto"].includes(route)) return fail("Seu perfil permite apenas preparar rascunhos de projetos.",403);
    if(route==="foto") {
      const entry=Number(url.searchParams.get("id"));
      const alt=clean(url.searchParams.get("alt"),180);
      if(!alt || !await sql("SELECT 1 FROM entries WHERE id=? AND kind='projeto' AND published=0",entry).first()) return fail("Selecione um rascunho e descreva a foto.");
      const data=await request.arrayBuffer();
      const bytes=new Uint8Array(data);
      const marker=i=>String.fromCharCode(...bytes.slice(i,i+4));
      if(bytes.length<30 || bytes.length>700000 || marker(0)!=="RIFF" || marker(8)!=="WEBP" || !["VP8 ","VP8L","VP8X"].includes(marker(12))) return fail("Foto inválida ou acima de 700 KB.");
      const saved=await sql("INSERT INTO photos(entry,alt,data) SELECT ?,?,? WHERE (SELECT count(*) FROM photos WHERE entry=?)<20 AND EXISTS(SELECT 1 FROM entries WHERE id=? AND published=0)",entry,alt,data,entry,entry).run();
      return saved.meta.changes?json(true):fail("Limite de 20 fotos por projeto ou rascunho indisponível.");
    }
    const input=await request.json();
    const id=Number(input.id)||0;
    if(route==="salvar") {
      const title=clean(input.title,110), detail=clean(input.detail,800), link=clean(input.link,300);
      if(editor && input.kind!=="projeto") return fail("Acesso restrito.",403);
      if(!title || !["projeto","parceiro"].includes(input.kind)) return fail("Confira o nome e o tipo.");
      if(link && !URL.canParse(link)) return fail("URL inválida.");
      if(link && new URL(link).protocol!=="https:") return fail("Use um link HTTPS.");
      if(id) {
        const updated=await sql("UPDATE entries SET title=?,detail=?,link=? WHERE id=? AND kind=? AND (?=0 OR published=0)",title,detail,link,id,input.kind,editor?1:0).run();
        if(!updated.meta.changes) return fail("Projeto indisponível para edição.",403);
      }
      else return json(await sql("INSERT INTO entries(kind,title,detail,link) VALUES(?,?,?,?) RETURNING id",input.kind,title,detail,link).first());
    } else if(route==="visibilidade") {
      const change=await sql("UPDATE entries SET published=? WHERE id=? AND (?=0 OR kind='parceiro' OR EXISTS(SELECT 1 FROM photos WHERE entry=?))",input.publicar?1:0,id,input.publicar?1:0,id).run();
      if(!change.meta.changes) return fail("Adicione uma foto antes de publicar.");
    } else if(route==="remover-foto") {
      await sql("DELETE FROM photos WHERE id=? AND entry IN (SELECT id FROM entries WHERE published=0)",id).run();
    } else return fail("Não encontrado",404);
    return json(true);
  } catch {
    return fail("Não foi possível concluir. Tente novamente.",503);
  }
}
