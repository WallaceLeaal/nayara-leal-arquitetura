// Private office planning data. No assumed fiscal rate; all currency amounts are cents.
export const managementSchema=[
  "CREATE TABLE IF NOT EXISTS management_settings(id INTEGER PRIMARY KEY CHECK(id=1),value TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS management_budget(month TEXT PRIMARY KEY,income_cents INTEGER NOT NULL,expense_cents INTEGER NOT NULL,reserve_cents INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS management_contracts(proposal TEXT PRIMARY KEY,id TEXT NOT NULL UNIQUE,work TEXT NOT NULL,title TEXT NOT NULL,client_name TEXT NOT NULL,total_cents INTEGER NOT NULL,installments INTEGER NOT NULL,first_due TEXT NOT NULL,created_at INTEGER NOT NULL)"
];
const settingsDefault={office_name:"Nayara Leal Arquitetura",tax_regime:"",tax_note:"",opening_date:"",opening_cents:0,hour_cents:null,margin_bps:null,tax_bps:null};
class ValidationError extends Error {}
const check=(condition,message)=>{if(!condition)throw new ValidationError(message)};
const string=(value,max)=>{check(typeof value==="string"&&value.length<=max,"Campo de texto inválido.");return value.trim()};
const integer=(value,min,max)=>{check(Number.isSafeInteger(value)&&value>=min&&value<=max,"Valor numérico inválido.");return value};
const optional=(value,max)=>value===null?null:integer(value,0,max);
const date=(value)=>{check(typeof value==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&value>="1900-01-01"&&value<="2100-12-31"&&!Number.isNaN(Date.parse(value))&&new Date(value+"T00:00:00Z").toISOString().slice(0,10)===value,"Data inválida.");return value};
const month=(value)=>{check(typeof value==="string"&&/^\d{4}-(0[1-9]|1[0-2])$/.test(value)&&value>="1900-01"&&value<="2100-12","Mês inválido.");return value};
export function priceQuote(cost,margin,tax){
  integer(cost,1,10000000000);integer(margin,0,9000);integer(tax,0,9000);
  check(margin+tax<10000,"Margem e tributos precisam somar menos de 100%.");
  const price=Math.ceil(cost*10000/(10000-margin-tax));
  return integer(price,1,10000000000);
}
export function installmentSchedule(total,count,first){
  integer(total,1,10000000000);integer(count,1,24);date(first);
  check(total>=count,"Cada parcela precisa ter pelo menos um centavo.");
  const [year,mo,day]=first.split("-").map(Number);
  return Array.from({length:count},(_,i)=>{
    const end=new Date(Date.UTC(year,mo+i,0)),due=new Date(Date.UTC(end.getUTCFullYear(),end.getUTCMonth(),Math.min(day,end.getUTCDate()))).toISOString().slice(0,10);
    return {due:date(due),amount:Math.floor(total/count)+(i<total%count?1:0)};
  });
}
export async function managementAction({route,post,request,actor,sql,list,db,now,json,fail}){
  if(!["owner","architect"].includes(actor.role))return fail("Acesso restrito à gestão.",403);
  if(!post){
    if(route!=="gestao")return fail("Método inválido.",405);
    const config=await sql("SELECT value FROM management_settings WHERE id=1").first();
    return json({settings:{...settingsDefault,...(config?JSON.parse(config.value):{})},budget:await list("SELECT * FROM management_budget ORDER BY month"),contracts:await list("SELECT * FROM management_contracts ORDER BY created_at DESC")});
  }
  let input;
  try{input=await request.json();check(input&&typeof input==="object"&&!Array.isArray(input),"Dados inválidos.");}catch{return fail("Dados inválidos.");}
  const audit=(action,target)=>sql("INSERT INTO access_events(at,actor,action,target) VALUES(?,?,?,?)",now,actor.email,action,target);
  try{
    if(route==="gestao-configurar"){
      const value={office_name:string(input.office_name,100),tax_regime:string(input.tax_regime,50),tax_note:string(input.tax_note,500),opening_date:input.opening_date?date(input.opening_date):"",opening_cents:integer(input.opening_cents,-10000000000,10000000000),hour_cents:optional(input.hour_cents,100000000),margin_bps:optional(input.margin_bps,9000),tax_bps:optional(input.tax_bps,9000)};
      check(value.office_name,"Informe o nome do escritório.");
      check(value.opening_date||value.opening_cents===0,"Informe a data do saldo inicial.");
      check((value.margin_bps||0)+(value.tax_bps||0)<10000,"Margem e tributos precisam somar menos de 100%.");
      await db.batch([sql("INSERT INTO management_settings VALUES(1,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value",JSON.stringify(value)),audit("Configuração de gestão","escritório")]);return json(true);
    }
    if(route==="gestao-planejar"){
      const key=month(input.month),income=integer(input.income_cents,0,10000000000),expense=integer(input.expense_cents,0,10000000000),reserve=integer(input.reserve_cents,0,10000000000);
      await db.batch([sql("INSERT INTO management_budget VALUES(?,?,?,?) ON CONFLICT(month) DO UPDATE SET income_cents=excluded.income_cents,expense_cents=excluded.expense_cents,reserve_cents=excluded.reserve_cents",key,income,expense,reserve),audit("Planejamento mensal",key)]);return json(true);
    }
    if(route==="gestao-excluir-plano"){
      const key=month(input.month);
      await db.batch([sql("DELETE FROM management_budget WHERE month=?",key),audit("Exclusão de planejamento",key)]);return json(true);
    }
    if(route==="gestao-contratar"){
      const proposal=string(input.proposal,36),count=integer(input.installments,1,24),first=date(input.first_due);
      const p=await sql("SELECT * FROM office_proposals WHERE id=? AND status='aceita'",proposal).first();
      if(!p)return fail("Salve uma proposta aceita antes de gerar parcelas.",409);
      if(await sql("SELECT id FROM management_contracts WHERE proposal=?",proposal).first())return fail("Esta proposta já gerou um contrato.",409);
      check(p.total_cents===input.total_cents,"O valor da proposta mudou. Atualize a tela.");
      const schedule=installmentSchedule(p.total_cents,count,first),key=crypto.randomUUID(),work=crypto.randomUUID();
      // Conditional insert prevents races and prevents exceeding existing operational limits.
      const statements=[sql("INSERT INTO management_contracts SELECT ?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM work_projects)<500 AND (SELECT COUNT(*) FROM finance_entries)+?<=2000 AND EXISTS(SELECT 1 FROM office_proposals WHERE id=? AND status='aceita' AND total_cents=? AND updated_at=?)",proposal,key,work,p.title,p.client_name,p.total_cents,count,first,now,count,proposal,p.total_cents,p.updated_at),
        sql("INSERT INTO work_projects SELECT ?,?,?,?,'planejamento','','',?,? WHERE EXISTS(SELECT 1 FROM management_contracts WHERE id=?)",work,p.title,p.client,"","Criado a partir de proposta aceita.",now,key)];
      for(const [index,item] of schedule.entries())statements.push(sql("INSERT INTO finance_entries SELECT ?,?,'receita',?,'Honorários',?,?,'',? WHERE EXISTS(SELECT 1 FROM management_contracts WHERE id=?)",crypto.randomUUID(),work,(p.title+" · parcela "+(index+1)+"/"+count).slice(0,150),item.amount,item.due,now,key));
      statements.push(sql("INSERT INTO access_events(at,actor,action,target) SELECT ?,?,'Conversão de proposta',? WHERE EXISTS(SELECT 1 FROM management_contracts WHERE id=?)",now,actor.email,key,key));
      let results;try{results=await db.batch(statements)}catch{return fail("Não foi possível converter a proposta. Confira se já existe um contrato.",409)}
      return results[0].meta.changes?json({id:key,work}):fail("Proposta alterada ou limite de cadastros atingido.",409);
    }
    return fail("Ação inválida.",404);
  }catch(error){if(error instanceof ValidationError)return fail(error.message);throw error}
}
