import {recover, recoverySchema, recoveryOrigin} from "../../lib/recovery.mjs";

const ddl = [
  ...recoverySchema,
  "CREATE TABLE IF NOT EXISTS owner(id INTEGER PRIMARY KEY CHECK(id=1), email TEXT, salt TEXT, verifier TEXT)",
  "CREATE TABLE IF NOT EXISTS counts(day TEXT, kind TEXT, n INTEGER, PRIMARY KEY(day,kind))",
  "CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, expires INTEGER)",
  "CREATE TABLE IF NOT EXISTS attempts(bucket INTEGER PRIMARY KEY,n INTEGER)",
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
      for (const statement of ddl) await db.prepare(statement).run();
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
    const owner=ready && (!route.startsWith("foto/") || request.headers.has("Cookie")) ? await sql("SELECT * FROM owner WHERE id=1").first() : null;
    if(route==="estado" && !post) return json({active:!!owner,ready,recovery:!!owner && !!recoveryOrigin(env)});
    if(route==="recuperar-senha" || route==="redefinir-senha") {
      if(!ready) return fail("Acesso do escritório ainda não configurado.",503);
      return await recover({request,env,waitUntil,route,owner,sql,now,hash,derive,json,fail,cookie});
    }
    const token=request.headers.get("Cookie")?.match(/(?:^|; *)__Host-nayara=([0-9a-f-]{72})(?:;|$)/)?.[1];
    const key=owner && token ? await hash(token+secret+owner.email) : "";
    const admin=!!key && !!await sql("SELECT 1 FROM sessions WHERE token=? AND expires>?",key,now).first();
    if(!post && /^foto\/[1-9]\d*$/.test(route)) {
      const row=await sql("SELECT data FROM photos JOIN entries ON entries.id=photos.entry WHERE photos.id=? AND (published=1 OR ?=1)",Number(route.slice(5)),admin?1:0).first();
      return row?new Response(row.data,{headers:{...headers,"Content-Type":"image/webp"}}):fail("Foto indisponível",404);
    }
    if(!ready) return fail("Acesso do escritório ainda não configurado.",503);
    if(post && ["login","ativar"].includes(route)) {
      const bucket=Math.floor(now/600);
      const {n}=await sql("INSERT INTO attempts VALUES(?,1) ON CONFLICT(bucket) DO UPDATE SET n=n+1 RETURNING n",bucket).first();
      if(n>12) return fail("Aguarde dez minutos antes de tentar novamente.",429);
      const {email,password,code}=await request.json();
      if(typeof password!=="string" || password.length>128) return fail("Senha inválida.");
      if(route==="ativar") {
        if(owner || typeof code!=="string" || await hash(code)!==await hash(secret)) return fail("Código inválido ou cadastro encerrado.",403);
        const name=clean(email,254).toLowerCase();
        if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(name) || password.length<14) return fail("Confira o e-mail e use ao menos 14 caracteres na senha.");
        const salt=crypto.randomUUID();
        const saved=await sql("INSERT OR IGNORE INTO owner VALUES(1,?,?,?)",name,salt,await derive(password,salt,secret)).run();
        return saved.meta.changes?json(true):fail("Cadastro encerrado.",409);
      }
      if(!owner) return fail("Ative o painel primeiro.",403);
      const candidate=await derive(password,owner.salt,secret);
      const expected=owner.verifier;
      let diff=0;
      for(let i=0;i<64;i++) diff|=candidate.charCodeAt(i)^expected.charCodeAt(i);
      if(diff || clean(email,254).toLowerCase()!==owner.email) return fail("Confira o e-mail e a senha.",401);
      const id=crypto.randomUUID()+crypto.randomUUID();
      const login=await db.batch([sql("DELETE FROM attempts WHERE bucket<?",bucket),sql("DELETE FROM sessions WHERE expires<=?",now),
        sql("INSERT INTO sessions SELECT ?,? FROM owner WHERE id=1 AND salt=?",await hash(id+secret+owner.email),now+28800,owner.salt)]);
      if(!login[2].meta.changes) return fail("Entre novamente.",401);
      return json(true,200,cookie(id,28800));
    }
    if(!admin) return fail("Entre para acessar o painel.",401);
    if(!post && route==="painel") return json({
      entries:await list("SELECT * FROM entries ORDER BY id DESC"),
      photos:await list("SELECT id,entry,alt FROM photos ORDER BY id"),
      stats:await list("SELECT * FROM counts WHERE day>=date('now','-3 hours','-29 days') ORDER BY day DESC")
    });
    if(!post) return fail("Não encontrado",404);
    if(route==="sair") {
      await sql("DELETE FROM sessions WHERE token=?",key).run();
      return json(true,200,cookie("",0));
    }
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
      if(!title || !["projeto","parceiro"].includes(input.kind)) return fail("Confira o nome e o tipo.");
      if(link && !URL.canParse(link)) return fail("URL inválida.");
      if(link && new URL(link).protocol!=="https:") return fail("Use um link HTTPS.");
      if(id) await sql("UPDATE entries SET title=?,detail=?,link=? WHERE id=? AND kind=?",title,detail,link,id,input.kind).run();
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
