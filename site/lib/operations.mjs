const idPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const workStatuses=["planejamento","em-andamento","pausada","concluida","arquivada"];
export const operationsSchema=[
  "CREATE TABLE IF NOT EXISTS work_projects(id TEXT PRIMARY KEY,title TEXT NOT NULL,client TEXT NOT NULL,city TEXT NOT NULL,status TEXT NOT NULL,start_date TEXT NOT NULL,due_date TEXT NOT NULL,notes TEXT NOT NULL,updated_at INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS work_tasks(id TEXT PRIMARY KEY,work TEXT NOT NULL,title TEXT NOT NULL,due_date TEXT NOT NULL,done INTEGER NOT NULL CHECK(done IN (0,1)))",
  "CREATE INDEX IF NOT EXISTS work_tasks_work ON work_tasks(work)",
  "CREATE TRIGGER IF NOT EXISTS work_unlink_client AFTER DELETE ON crm_contacts BEGIN UPDATE work_projects SET client='' WHERE client=OLD.id; END",
  "CREATE TABLE IF NOT EXISTS finance_entries(id TEXT PRIMARY KEY,work TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('receita','despesa')),description TEXT NOT NULL,category TEXT NOT NULL,amount_cents INTEGER NOT NULL CHECK(amount_cents BETWEEN 1 AND 10000000000),due_date TEXT NOT NULL,paid_date TEXT NOT NULL,updated_at INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS finance_due ON finance_entries(due_date)"
];
function str(input,key,max,required=false){
  const value=input[key]??"";
  if(typeof value!=="string"||value.length>max||required&&!value.trim())throw Error("Confira o campo "+key+".");
  return value.trim();
}
function date(input,key,required=false){
  const value=str(input,key,10,required);
  if(value&&(!/^\d{4}-\d{2}-\d{2}$/.test(value)||value<"1900-01-01"||value>"2100-12-31"||Number.isNaN(Date.parse(value))||new Date(value+"T00:00:00Z").toISOString().slice(0,10)!==value))throw Error("Data inválida.");
  return value;
}
function id(input,key="id",required=false){
  const value=str(input,key,36,required);
  if(value&&!idPattern.test(value))throw Error("Cadastro inválido.");
  return value;
}
export async function operationsAction({route,post,request,actor,sql,list,db,now,json,fail}){
  if(!["owner","architect"].includes(actor.role))return fail("Acesso restrito à gestão do escritório.",403);
  if(!post){
    if(route==="obras")return json({works:await list("SELECT * FROM work_projects ORDER BY updated_at DESC,id LIMIT 500"),tasks:await list("SELECT * FROM work_tasks ORDER BY due_date,id LIMIT 10000")});
    if(route==="financeiro")return json({entries:await list("SELECT * FROM finance_entries ORDER BY due_date DESC,id LIMIT 2000")});
    return fail("Método inválido.",405);
  }
  const input=await request.json();
  const exists=async(table,key)=>!key||!!await sql("SELECT id FROM "+table+" WHERE id=?",key).first();
  try{
    if(route==="obras-salvar"){
      const old=id(input),key=old||crypto.randomUUID();
      const title=str(input,"title",110,true),client=id(input,"client"),city=str(input,"city",100),status=str(input,"status",20,true),start=date(input,"start_date"),due=date(input,"due_date"),notes=str(input,"notes",1000);
      if(!workStatuses.includes(status)||start&&due&&due<start)throw Error("Confira a situação e o prazo da obra.");
      if(!await exists("crm_contacts",client))throw Error("Cliente inexistente.");
      if(old&&!await exists("work_projects",old))return fail("Obra não encontrada.",404);
      const statement=old?sql("UPDATE work_projects SET title=?,client=?,city=?,status=?,start_date=?,due_date=?,notes=?,updated_at=? WHERE id=?",title,client,city,status,start,due,notes,now,key)
        :sql("INSERT INTO work_projects SELECT ?,?,?,?,?,?,?,?,? WHERE (SELECT count(*) FROM work_projects)<500",key,title,client,city,status,start,due,notes,now);
      const [saved]=await db.batch([statement,sql("INSERT INTO access_events(at,actor,action,target) SELECT ?,?,?,? WHERE changes()=1",now,actor.email,old?"Edição de obra":"Criação de obra",key)]);
      return saved.meta.changes?json({id:key}):fail("Limite de obras atingido ou cadastro indisponível.",409);
    }
    if(route==="obras-tarefa"){
      const work=id(input,"work",true),title=str(input,"title",120,true),due=date(input,"due_date"),key=crypto.randomUUID();
      const [added]=await db.batch([sql("INSERT INTO work_tasks SELECT ?,?,?,?,0 WHERE EXISTS(SELECT 1 FROM work_projects WHERE id=? AND status<>'arquivada') AND (SELECT count(*) FROM work_tasks WHERE work=?)<20",key,work,title,due,work,work),sql("INSERT INTO access_events(at,actor,action,target) SELECT ?,?,'Criação de etapa de obra',? WHERE changes()=1",now,actor.email,work)]);
      return added.meta.changes?json({id:key}):fail("Obra indisponível ou limite de 20 etapas atingido.",409);
    }
    if(route==="obras-etapa"||route==="obras-remover-etapa"){
      const key=id(input,"id",true);
      if(route==="obras-etapa"&&typeof input.done!=="boolean")throw Error("Situação inválida.");
      const statement=route==="obras-etapa"?sql("UPDATE work_tasks SET done=? WHERE id=? AND EXISTS(SELECT 1 FROM work_projects w WHERE w.id=work_tasks.work AND w.status<>'arquivada')",input.done?1:0,key):sql("DELETE FROM work_tasks WHERE id=? AND EXISTS(SELECT 1 FROM work_projects w WHERE w.id=work_tasks.work AND w.status<>'arquivada')",key);
      const [changed]=await db.batch([statement,sql("INSERT INTO access_events(at,actor,action,target) SELECT ?,?,?,? WHERE changes()=1",now,actor.email,route==="obras-etapa"?"Atualização de etapa":"Remoção de etapa",key)]);
      return changed.meta.changes?json(true):fail("Etapa indisponível.",404);
    }
    if(route==="financeiro-salvar"){
      const old=id(input),key=old||crypto.randomUUID(),work=id(input,"work"),kind=str(input,"kind",10,true),description=str(input,"description",150,true),category=str(input,"category",60,true),due=date(input,"due_date",true),paid=date(input,"paid_date");
      const amount=input.amount_cents;
      if(!["receita","despesa"].includes(kind)||!Number.isSafeInteger(amount)||amount<1||amount>10000000000)throw Error("Confira o tipo e o valor do lançamento.");
      if(!await exists("work_projects",work))throw Error("Obra inexistente.");
      if(old&&!await exists("finance_entries",old))return fail("Lançamento não encontrado.",404);
      const stmt=old?sql("UPDATE finance_entries SET work=?,kind=?,description=?,category=?,amount_cents=?,due_date=?,paid_date=?,updated_at=? WHERE id=?",work,kind,description,category,amount,due,paid,now,key)
        :sql("INSERT INTO finance_entries SELECT ?,?,?,?,?,?,?,?,? WHERE (SELECT count(*) FROM finance_entries)<2000",key,work,kind,description,category,amount,due,paid,now);
      const [saved]=await db.batch([stmt,sql("INSERT INTO access_events(at,actor,action,target) SELECT ?,?,?,? WHERE changes()=1",now,actor.email,old?"Edição de lançamento financeiro":"Criação de lançamento financeiro",key)]);
      return saved.meta.changes?json({id:key}):fail("Limite de lançamentos ou cadastro indisponível.",409);
    }
    if(route==="financeiro-excluir"){
      const key=id(input,"id",true);
      const [removed]=await db.batch([sql("DELETE FROM finance_entries WHERE id=?",key),sql("INSERT INTO access_events(at,actor,action,target) SELECT ?,?,'Exclusão de lançamento financeiro',? WHERE changes()=1",now,actor.email,key)]);
      return removed.meta.changes?json(true):fail("Lançamento não encontrado.",404);
    }
    return fail("Não encontrado.",404);
  }catch(error){if(error instanceof Error&&/^(Confira|Data inválida|Cadastro inválido|Cliente inexistente|Obra inexistente|Situação inválida)/.test(error.message))return fail(error.message);throw error}
}
