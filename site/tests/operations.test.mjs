import assert from "node:assert/strict";
import test from "node:test";
import {DatabaseSync} from "node:sqlite";
import {operationsAction,operationsSchema} from "../lib/operations.mjs";
test("obras, etapas, financeiro, limites de perfis e desvínculo do cliente",async()=>{
  const s=new DatabaseSync(":memory:");
  s.exec("CREATE TABLE crm_contacts(id TEXT PRIMARY KEY); CREATE TABLE access_events(at INTEGER,actor TEXT,action TEXT,target TEXT);");
  for(const sql of operationsSchema)s.exec(sql);
  const db={batch(statements){s.exec("BEGIN");try{const result=statements.map(x=>x.run());s.exec("COMMIT");return result}catch(e){s.exec("ROLLBACK");throw e}}};
  const sql=(query,...args)=>({first:()=>s.prepare(query).get(...args),all:()=>({results:s.prepare(query).all(...args)}),run:()=>({meta:s.prepare(query).run(...args)})});
  const list=(query,...args)=>sql(query,...args).all().results;
  const call=(route,body,role="architect")=>operationsAction({route,post:body!==undefined,request:{json:async()=>body},actor:{role,email:"test@example.test"},sql,list,db,now:1,json:(value,status=200)=>({value,status}),fail:(error,status=400)=>({error,status})});
  try{
    const customer=crypto.randomUUID();s.prepare("INSERT INTO crm_contacts VALUES(?)").run(customer);
    assert.equal((await call("obras",undefined,"editor")).status,403);
    assert.equal((await call("financeiro",undefined,"editor")).status,403);
    assert.equal((await call("obras-salvar",{title:"Falha",status:"em-andamento",start_date:"2027-01-01",due_date:"2026-01-01"})).status,400);
    const work=await call("obras-salvar",{title:"Casa",client:customer,city:"Porto Ferreira",status:"em-andamento",due_date:"2027-01-30"});
    assert.equal(work.status,200);const id=work.value.id;
    const task=await call("obras-tarefa",{work:id,title:"Projeto executivo",due_date:"2027-01-15"});assert.equal(task.status,200);
    assert.equal((await call("obras-etapa",{id:task.value.id,done:true})).status,200);
    assert.equal((await call("obras")).value.tasks[0].done,1);
    const income=await call("financeiro-salvar",{work:id,kind:"receita",description:"Honorários",category:"Projetos",amount_cents:123450,due_date:"2027-01-30",paid_date:"2027-01-29"});
    assert.equal(income.status,200);
    assert.equal((await call("financeiro")).value.entries[0].amount_cents,123450);
    assert.equal((await call("financeiro-salvar",{kind:"despesa",description:"Teste",category:"Materiais",amount_cents:-5,due_date:"2027-01-30"})).status,400);
    s.prepare("DELETE FROM crm_contacts WHERE id=?").run(customer);
    assert.equal((await call("obras")).value.works[0].client,"");
    assert.equal((await call("financeiro-excluir",{id:income.value.id},"editor")).status,403);
    assert.equal((await call("financeiro-excluir",{id:income.value.id})).status,200);
    assert.equal((await call("financeiro")).value.entries.length,0);
    assert.ok(s.prepare("SELECT count(*) AS n FROM access_events").get().n>=5);
  }finally{s.close()}
});
