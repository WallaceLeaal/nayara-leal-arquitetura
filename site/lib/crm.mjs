import {emailPattern} from "./input-policy.mjs";

export const stages={novo:"Novo contato",atendimento:"Em atendimento",reuniao:"Reunião agendada",proposta:"Proposta enviada",negociacao:"Em negociação",fechado:"Contrato fechado",perdido:"Perdido"};
const sources=["instagram","whatsapp","indicacao","site","outro","nao-informado"];
const states="AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" ");
const ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const crmSchema=[
  `CREATE TABLE IF NOT EXISTS crm_contacts(
    id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT NOT NULL,
    city TEXT NOT NULL, state TEXT NOT NULL, project TEXT NOT NULL, source TEXT NOT NULL,
    stage TEXT NOT NULL CHECK(stage IN ('novo','atendimento','reuniao','proposta','negociacao','fechado','perdido')),
    value_cents INTEGER CHECK(value_cents IS NULL OR value_cents BETWEEN 0 AND 10000000000),
    next_contact TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS crm_history(
    id INTEGER PRIMARY KEY AUTOINCREMENT, contact TEXT NOT NULL, at INTEGER NOT NULL,
    actor TEXT NOT NULL, kind TEXT NOT NULL, detail TEXT NOT NULL
  )`,
  "CREATE INDEX IF NOT EXISTS crm_history_contact ON crm_history(contact,id)",
  "CREATE INDEX IF NOT EXISTS crm_contact_updated ON crm_contacts(updated_at)",
  "CREATE TRIGGER IF NOT EXISTS crm_remove_history AFTER DELETE ON crm_contacts BEGIN DELETE FROM crm_history WHERE contact=OLD.id; END"
];
function field(input,key,max){
  const raw=input[key]??"";
  if(typeof raw!=="string"||raw.length>max)throw Error("Confira os campos do cadastro.");
  return raw.trim();
}
function dateValid(value){
  return !value||(/^\d{4}-\d{2}-\d{2}$/.test(value)&&value>="1900-01-01"&&value<="2100-12-31"&&!Number.isNaN(Date.parse(value))&&new Date(value+"T00:00:00Z").toISOString().slice(0,10)===value);
}
export function contactFields(input){
  const name=field(input,"name",110),email=field(input,"email",254).toLowerCase(),phone=field(input,"phone",30);
  const city=field(input,"city",100),state=field(input,"state",2),project=field(input,"project",150);
  const source=field(input,"source",20),stage=field(input,"stage",20),next=field(input,"next_contact",10),value=input.value_cents??null;
  if(!name||!Object.hasOwn(stages,stage)||!sources.includes(source)||state&&!states.includes(state))throw Error("Confira o nome, etapa, origem e estado.");
  if(email&&!emailPattern.test(email))throw Error("Informe um e-mail válido.");
  if(phone&&(!/^[+0-9().\s-]+$/.test(phone)||!/^\d{7,15}$/.test(phone.replace(/\D/g,""))))throw Error("Informe um telefone válido.");
  if(!dateValid(next))throw Error("Informe uma data de retorno válida.");
  if(value!==null&&(!Number.isSafeInteger(value)||value<0||value>10000000000))throw Error("Informe um valor estimado válido.");
  return [name,email,phone,city,state,project,source,stage,value,next];
}
export async function crmAction({route,post,request,url,actor,sql,list,db,now,json,fail}){
  if(!["owner","architect"].includes(actor.role))return fail("Acesso restrito ao CRM.",403);
  if(!post){
    if(route==="crm-pendencias")return json({newSite:(await sql("SELECT COUNT(*) AS n FROM crm_contacts WHERE source=\'site\' AND stage=\'novo\'").first()).n});
    if(route==="crm")return json({contacts:await list("SELECT * FROM crm_contacts ORDER BY updated_at DESC,id LIMIT 1000")});
    if(route==="crm-historico"){
      const id=url.searchParams.get("id")||"";
      if(!ID.test(id))return fail("Cadastro inválido.");
      if(!await sql("SELECT id FROM crm_contacts WHERE id=?",id).first())return fail("Cadastro não encontrado.",404);
      return json({history:await list("SELECT at,actor,kind,detail FROM crm_history WHERE contact=? ORDER BY id DESC LIMIT 100",id)});
    }
    return fail("Método inválido.",405);
  }
  const input=await request.json();
  if(route==="crm-salvar"){
    let fields;
    try{fields=contactFields(input)}catch(error){return fail(error.message)}
    if(input.id!==undefined&&input.id!==null&&input.id!==""&&(typeof input.id!=="string"||!ID.test(input.id)))return fail("Cadastro inválido.");
    const id=input.id||crypto.randomUUID();
    if(input.id){
      const [,,updated]=await db.batch([
        sql("INSERT INTO crm_history(contact,at,actor,kind,detail) SELECT id,?,?,'etapa',stage||'|'||? FROM crm_contacts WHERE id=? AND stage<>?",now,actor.email,fields[7],id,fields[7]),
        sql("INSERT INTO access_events(at,actor,action,target) SELECT ?,?,'Edição de contato CRM',id FROM crm_contacts WHERE id=?",now,actor.email,id),
        sql("UPDATE crm_contacts SET name=?,email=?,phone=?,city=?,state=?,project=?,source=?,stage=?,value_cents=?,next_contact=?,updated_at=? WHERE id=?",...fields,now,id)
      ]);
      if(!updated.meta.changes)return fail("Cadastro não encontrado.",404);
    }else{
      const [created]=await db.batch([
        sql("INSERT INTO crm_contacts(id,name,email,phone,city,state,project,source,stage,value_cents,next_contact,created_at,updated_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,? WHERE (SELECT count(*) FROM crm_contacts)<1000",id,...fields,now,now),
        sql("INSERT INTO crm_history(contact,at,actor,kind,detail) SELECT id,?,?,'criado',stage FROM crm_contacts WHERE id=?",now,actor.email,id),
        sql("INSERT INTO access_events(at,actor,action,target) SELECT ?,?,'Criação de contato CRM',id FROM crm_contacts WHERE id=?",now,actor.email,id)
      ]);
      if(!created.meta.changes)return fail("Limite de 1.000 contatos atingido.",409);
    }
    return json({id});
  }
  if(!["crm-anotar","crm-excluir"].includes(route))return fail("Não encontrado.",404);
  const id=input.id;
  if(typeof id!=="string"||!ID.test(id))return fail("Cadastro inválido.");
  if(route==="crm-anotar"){
    let note;
    try{note=field(input,"note",1000)}catch(error){return fail(error.message)}
    if(!note)return fail("Escreva uma anotação.");
    const [added]=await db.batch([
      sql("INSERT INTO crm_history(contact,at,actor,kind,detail) SELECT id,?,?,'nota',? FROM crm_contacts WHERE id=? AND (SELECT count(*) FROM crm_history WHERE contact=? AND kind='nota')<200",now,actor.email,note,id,id),
      sql("UPDATE crm_contacts SET updated_at=? WHERE id=? AND changes()=1",now,id),
      sql("INSERT INTO access_events(at,actor,action,target) SELECT ?,?,'Anotação de CRM',? WHERE changes()=1",now,actor.email,id)
    ]);
    if(!added.meta.changes)return fail("Cadastro indisponível ou limite de 200 anotações atingido.");
    return json(true);
  }
  const [,removed]=await db.batch([
    sql("INSERT INTO access_events(at,actor,action,target) SELECT ?,?,'Exclusão de contato CRM',id FROM crm_contacts WHERE id=?",now,actor.email,id),
    sql("DELETE FROM crm_contacts WHERE id=?",id)
  ]);
  return removed.meta.changes?json(true):fail("Cadastro não encontrado.",404);
}
