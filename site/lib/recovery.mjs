import {enrollment} from "./security.mjs";
// Only the Pages Function imports this module. Never include it in the static build.
const lifetime = 15 * 60;
const validToken = /^[a-f0-9]{64}$/;
export const emailPattern = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

export const recoverySchema = [
  "CREATE TABLE IF NOT EXISTS reset_links(digest TEXT PRIMARY KEY, owner_salt TEXT NOT NULL, expires INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS reset_limits(scope TEXT PRIMARY KEY, until_ts INTEGER NOT NULL, n INTEGER NOT NULL)"
];

export function recoveryOrigin(env) {
  if (!env.RESEND_API_KEY || !emailPattern.test(env.RESEND_FROM || "")) return null;
  try {
    const url = new URL(env.RESET_ORIGIN);
    if (url.origin !== env.RESET_ORIGIN || url.protocol !== "https:") return null;
    return url.origin;
  } catch {
    return null;
  }
}

export async function allow(sql, scope, now, seconds, max) {
  const row = await sql(`INSERT INTO reset_limits VALUES(?,?,1)
    ON CONFLICT(scope) DO UPDATE SET n=CASE WHEN until_ts<=? THEN 1 ELSE n+1 END,
    until_ts=CASE WHEN until_ts<=? THEN excluded.until_ts ELSE until_ts END
    RETURNING n`, scope, now + seconds, now, now).first();
  return row.n <= max;
}

export async function send(env, recipient, link, invite=false) {
  const subject = invite ? "Ative seu acesso ao escritório" : link ? "Redefina sua senha" : "Sua senha foi alterada";
  const message = invite ? "Você recebeu um convite para a equipe. Crie sua senha em até 24 horas. O link é de uso único." : link
    ? "Recebemos um pedido para trocar sua senha. O link vale por 15 minutos e só pode ser usado uma vez."
    : "A senha da área do escritório foi alterada. Encerramos as sessões anteriores.";
  const advice = invite ? "Se não esperava este convite, ignore a mensagem." : link
    ? "Se você não fez o pedido, ignore este e-mail. Sua senha continua a mesma."
    : "Se não foi você, acesse a área do escritório e solicite outra senha imediatamente.";
  const action = link ? '<p style="margin:32px 0"><a style="background:#582d39;color:white;padding:14px 22px;text-decoration:none" href="'+link+'">'+(invite?"Criar minha senha":"Redefinir senha")+'</a></p>' : "";
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(10000),
    headers: {Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type":"application/json"},
    body: JSON.stringify({
      from: "Nayara Leal Arquitetura <"+env.RESEND_FROM+">", to: [recipient],
      subject: subject+" · Nayara Leal Arquitetura",
      text: [subject, message, link, advice].filter(Boolean).join("\n\n"),
      html: '<div lang="pt-BR" style="max-width:540px;margin:auto;padding:32px;color:#35262b;background:#faf7f3;font:16px/1.6 Arial,sans-serif">'+
        '<p style="letter-spacing:2px">NAYARA LEAL · ARQUITETURA</p><h1 style="font:32px Georgia,serif">'+subject+
        '</h1><p>'+message+'</p>'+action+'<p>'+advice+'</p></div>'
    })
  });
  if (!response.ok) throw Error("Falha no envio");
}

export function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, b=>b.toString(16).padStart(2,"0")).join("");
}

async function issue({sql, env, now, hash, request}, email, origin) {
  await sql("DELETE FROM reset_limits WHERE until_ts<=?",now).run();
  await sql("DELETE FROM reset_links WHERE expires<=?",now).run();
  const ip = request.headers.get("CF-Connecting-IP") || "local";
  const scope = await hash("reset:"+ip+":"+env.ACTIVATION_CODE);
  if (!await allow(sql,scope,now,600,8)) return;
  if(typeof email!=="string" || email.length>254) return;
  const owner=await sql("SELECT * FROM accounts WHERE email=? AND disabled=0 AND (role='owner' OR verifier IS NOT NULL)",email.trim().toLowerCase()).first();
  if(!owner || !emailPattern.test(owner.email)) return;
  const key=await hash(owner.email);
  if (!await allow(sql,"cooldown:"+key,now,60,1) || !await allow(sql,"office:"+key,now,3600,3)) return;
  const token = randomToken();
  const digest = await hash(token);
  const saved = await sql("INSERT INTO reset_links SELECT ?,salt,? FROM accounts WHERE disabled=0 AND salt=?",
    digest,now+lifetime,owner.salt).run();
  if (!saved.meta.changes) return;
  try {
    await send(env,owner.email,origin+"/area#redefinir="+token);
  } catch (error) {
    await sql("DELETE FROM reset_links WHERE digest=?",digest).run();
    throw error;
  }
}

export async function recover(ctx) {
  const {request, env, sql, now, hash, derive, json, fail, cookie, route, waitUntil} = ctx;
  const origin = recoveryOrigin(env);
  if (!origin) return fail("Recuperação indisponível no momento.",503);
  if (request.method !== "POST") return fail("Método inválido",405);
  if (Number(request.headers.get("Content-Length")) > 4096) return fail("Pedido muito grande.",413);
  const body = await request.json().catch(()=>null);
  if (!body || typeof body !== "object") return fail("Pedido inválido.");
  if (route === "recuperar-senha") {
    // Return before lookup or delivery, with the same answer even on a rate limit.
    waitUntil(issue(ctx,body.email,origin).catch(()=>console.error("Falha ao processar recuperação de senha.")));
    return json(true,202);
  }
  const invalid = ()=>fail("Link inválido ou expirado. Solicite um novo link.");
  const {token,password} = body;
  if (typeof token !== "string" || !validToken.test(token)) return invalid();
  if (typeof password !== "string" || password.length < 14 || password.length > 128)
    return fail("Use de 14 a 128 caracteres na senha.");
  const digest = await hash(token);
  const active = "SELECT 1 FROM reset_links WHERE digest=? AND owner_salt=? AND expires>?";
  const owner=await sql("SELECT email,salt FROM accounts WHERE disabled=0 AND salt IN (SELECT owner_salt FROM reset_links WHERE digest=? AND expires>?)",digest,now).first();
  if(!owner) return invalid();
  const salt = crypto.randomUUID();
  const factors=await enrollment(ctx,owner.email,digest,body,salt);
  if(!factors) return fail("Confira o código do autenticador.");
  const verifier = await derive(password,salt,env.ACTIVATION_CODE);
  // D1 batch is transactional. Only the winning request can set this fresh salt.
  const changed = "EXISTS(SELECT 1 FROM accounts WHERE disabled=0 AND salt=?)";
  const [result] = await env.DB.batch([
    sql("UPDATE accounts SET salt=?, verifier=? WHERE disabled=0 AND salt=? AND EXISTS("+active+")",
      salt,verifier,owner.salt,digest,owner.salt,Math.floor(Date.now()/1000)),
    ...factors,
    sql("INSERT INTO access_events(at,actor,action,target) SELECT ?,email,'Troca de senha',email FROM accounts WHERE salt=?",now,salt),
    sql("DELETE FROM office_sessions WHERE account_salt=? AND "+changed,owner.salt,salt),
    sql("DELETE FROM reset_links WHERE owner_salt=? AND "+changed,owner.salt,salt)
  ]);
  if (!result.meta.changes) return invalid();
  waitUntil(send(env,owner.email).catch(()=>console.error("Falha ao enviar aviso de alteração de senha.")));
  return json(true,200,cookie("",0));
}
