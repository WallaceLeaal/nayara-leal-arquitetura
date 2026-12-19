import {enrollment} from "./security.mjs";
import {allow, recoveryOrigin, send, randomToken, emailPattern} from "./recovery.mjs";

export const teamSchema = [
  `CREATE TABLE IF NOT EXISTS accounts(
    email TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('owner','architect','editor')),
    salt TEXT UNIQUE NOT NULL, verifier TEXT, disabled INTEGER NOT NULL DEFAULT 0,
    invitation TEXT UNIQUE, expires INTEGER)`,
  "CREATE UNIQUE INDEX IF NOT EXISTS sole_owner ON accounts(role) WHERE role='owner'",
  "CREATE TABLE IF NOT EXISTS logins(token TEXT PRIMARY KEY, account_salt TEXT NOT NULL, expires INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS access_events(id INTEGER PRIMARY KEY, at INTEGER NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL)",
  // Preserve the original login. The unique index prevents reimport after password changes.
  "INSERT OR IGNORE INTO accounts(email,name,role,salt,verifier) SELECT email,'Administrador','owner',salt,verifier FROM owner WHERE id=1"
];

export async function ensureOwner(sql,env) {
  const email=normalize(env.OFFICE_OWNER_EMAIL);
  if(email && !await sql("SELECT 1 FROM accounts WHERE role='owner'").first()) await sql(`INSERT OR IGNORE INTO accounts(email,name,role,salt)
    VALUES(?,'Administrador','owner',?)`,email,crypto.randomUUID()).run();
}

export function normalize(value) {
  if(typeof value!=="string") return "";
  const email=value.trim().toLowerCase();
  return email.length<=254 && emailPattern.test(email) ? email : "";
}

export async function teamAction({mfa,route,request,actor,sql,env,now,derive,hash,json,fail,cookie}) {
  const input=await request.json().catch(()=>null);
  if(!input) return fail("Pedido inválido.");
  const audit=(action,target)=>sql("INSERT INTO access_events(at,actor,action,target) VALUES(?,?,?,?)",now,actor.email,action,target);
  if(route==="aceitar-convite") {
    const {token,password}=input;
    const invalid=()=>fail("Convite inválido ou expirado. Peça um novo convite ao administrador.");
    if(typeof token!=="string" || !/^[a-f0-9]{64}$/.test(token)) return invalid();
    if(typeof password!=="string" || password.length<14 || password.length>128) return fail("Use de 14 a 128 caracteres.");
    const digest=await hash(token);
    const valid="invitation=? AND expires>? AND disabled=0 AND verifier IS NULL AND role!='owner'";
    const invited=await sql("SELECT email FROM accounts WHERE "+valid,digest,now).first();
    if(!invited) return invalid();
    const salt=crypto.randomUUID();
    const factors=await enrollment({env,sql,now,mfa},invited.email,digest,input,salt);
    if(!factors) return fail("Confira o código do autenticador.");
    const verifier=await derive(password,salt,env.ACTIVATION_CODE);
    const [result]=await env.DB.batch([
      sql("UPDATE accounts SET salt=?, verifier=?, invitation=NULL, expires=NULL WHERE "+valid,
        salt,verifier,digest,Math.floor(Date.now()/1000)),
      ...factors,
      sql("INSERT INTO access_events(at,actor,action,target) SELECT ?,email,'Ativação',email FROM accounts WHERE salt=?",now,salt)
    ]);
    return result.meta.changes ? json(true,200,cookie("",0)) : invalid();
  }
  if(actor?.role!=="owner") return fail("Apenas o administrador gerencia acessos.",403);
  const email=normalize(input.email);
  if(!email || email===actor.email) return fail("Confira o e-mail da equipe.");
  if(route==="desativar") {
    const [result]=await env.DB.batch([
      sql(`UPDATE accounts SET disabled=1, invitation=NULL, expires=NULL, verifier=NULL
        WHERE email=? AND role!='owner' AND disabled=0`,email),
      sql(`INSERT INTO access_events(at,actor,action,target) SELECT ?,?,'Desativação',? WHERE changes()=1`,now,actor.email,email),
      sql("DELETE FROM factors WHERE email=? AND EXISTS(SELECT 1 FROM accounts WHERE email=? AND disabled=1)",email,email),
      sql("DELETE FROM office_sessions WHERE account_salt IN (SELECT salt FROM accounts WHERE email=? AND disabled=1)",email),
      sql("DELETE FROM reset_links WHERE owner_salt IN (SELECT salt FROM accounts WHERE email=? AND disabled=1)",email)
    ]);
    return result.meta.changes ? json(true) : fail("Conta indisponível.",409);
  }
  const origin=recoveryOrigin(env);
  if(!origin) return fail("Configure o envio de e-mails antes de convidar.",503);
  const name=typeof input.name==="string" ? input.name.trim() : "";
  if(!name || name.length>80 || !["architect","editor"].includes(input.role)) return fail("Confira nome e perfil.");
  if(!await allow(sql,"invites",now,3600,20)) return fail("Limite de convites atingido.",429);
  const token=randomToken(), digest=await hash(token);
  const result=await sql(`INSERT INTO accounts(email,name,role,salt,invitation,expires) VALUES(?,?,?,?,?,?)
    ON CONFLICT(email) DO UPDATE SET name=excluded.name,role=excluded.role,salt=excluded.salt,
      invitation=excluded.invitation,expires=excluded.expires,disabled=0,verifier=NULL
    WHERE accounts.role!='owner' AND (accounts.disabled=1 OR accounts.expires<=?)`,
    email,name,input.role,crypto.randomUUID(),digest,now+86400,now).run();
  if(!result.meta.changes) return fail("Já existe um acesso ou convite válido para este e-mail.",409);
  try {
    await send(env,email,origin+"/area#convite="+token,true);
  } catch {
    await sql("UPDATE accounts SET disabled=1,invitation=NULL,expires=NULL WHERE invitation=?",digest).run();
    return fail("Falha ao enviar. Verifique o remetente e tente novamente.",502);
  }
  await audit("Convite",email).run();
  return json(true);
}
