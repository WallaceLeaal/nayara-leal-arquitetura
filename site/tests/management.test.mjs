import {test} from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {managementAction,managementSchema,priceQuote,installmentSchedule} from "../lib/management.mjs";
import {operationsSchema} from "../lib/operations.mjs";

test("markup correto para margem sobre preço e impostos",()=>{
  assert.equal(priceQuote(560000,2500,600),811595);
  assert.throws(()=>priceQuote(100,9000,1000));
  assert.throws(()=>priceQuote(-100,0,0));
});
test("parcelas conservam centavos e respeitam o último dia do mês",()=>{
  assert.deepEqual(installmentSchedule(10001,3,"2027-01-31"),[
    {due:"2027-01-31",amount:3334},{due:"2027-02-28",amount:3334},{due:"2027-03-31",amount:3333}]);
  assert.throws(()=>installmentSchedule(10,11,"2027-01-01"));
  assert.throws(()=>installmentSchedule(100,1,"2027-02-30"));
});
test("gestão privada, configuração, planejamento e conversão única atômica",async()=>{
  const sqlite=new DatabaseSync(":memory:");
  sqlite.exec("CREATE TABLE crm_contacts(id TEXT PRIMARY KEY); CREATE TABLE access_events(at INTEGER,actor TEXT,action TEXT,target TEXT); CREATE TABLE office_proposals(id TEXT PRIMARY KEY,title TEXT,client TEXT,client_name TEXT,total_cents INTEGER,status TEXT,updated_at INTEGER)");
  for(const statement of [...operationsSchema,...managementSchema])sqlite.exec(statement);
  const sql=(query,...args)=>{
    const statement=sqlite.prepare(query);
    return {first:()=>statement.get(...args),all:()=>statement.all(...args),run:()=>({meta:statement.run(...args)})};
  };
  const db={batch:async statements=>{sqlite.exec("BEGIN");try{const result=statements.map(s=>s.run());sqlite.exec("COMMIT");return result}catch(e){sqlite.exec("ROLLBACK");throw e}}};
  const invoke=async(route,body,role="architect")=>managementAction({route,post:body!==undefined,request:{json:async()=>body},actor:{role,email:"test@example.test"},sql,list:async(...args)=>sql(...args).all(),db,now:123,json:data=>({status:200,data}),fail:(error,status=400)=>({status,error})});
  const initial=await invoke("gestao");assert.equal(initial.data.settings.tax_bps,null);
  assert.equal((await invoke("gestao",undefined,"editor")).status,403);
  const settings={office_name:"Escritório",tax_regime:"",tax_note:"",opening_date:"2027-01-01",opening_cents:100000,hour_cents:6500,margin_bps:2500,tax_bps:null};
  assert.equal((await invoke("gestao-configurar",settings,"editor")).status,403);
  assert.equal((await invoke("gestao-configurar",settings)).status,200);
  assert.equal((await invoke("gestao-configurar",{...settings,margin_bps:9000,tax_bps:1000})).status,400);
  assert.equal((await invoke("gestao-planejar",{month:"2027-13",income_cents:1,expense_cents:0,reserve_cents:0})).status,400);
  assert.equal((await invoke("gestao-planejar",{month:"2027-01",income_cents:123400,expense_cents:80000,reserve_cents:20000})).status,200);
  assert.equal((await invoke("gestao")).data.budget[0].reserve_cents,20000);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM finance_entries").get().n,0);
  const id=crypto.randomUUID();
  sqlite.prepare("INSERT INTO office_proposals VALUES(?,?,?,?,?,?,?)").run(id,"Projeto","","Cliente",10001,"rascunho",123);
  const convert={proposal:id,total_cents:10001,installments:3,first_due:"2027-01-31"};
  assert.equal((await invoke("gestao-contratar",convert)).status,409);
  sqlite.prepare("UPDATE office_proposals SET status='aceita'").run();
  assert.equal((await invoke("gestao-contratar",{...convert,total_cents:10002})).status,400);
  assert.equal((await invoke("gestao-contratar",convert,"editor")).status,403);
  // Simulate a failed insert after creation of the work and contract.
  sqlite.exec("CREATE TRIGGER simulate_failure BEFORE INSERT ON finance_entries BEGIN SELECT RAISE(ABORT,'simulated'); END");
  assert.equal((await invoke("gestao-contratar",convert)).status,409);
  for(const table of ["work_projects","management_contracts","finance_entries"]){
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM "+table).get().n,0);
  }
  sqlite.exec("DROP TRIGGER simulate_failure");
  assert.equal((await invoke("gestao-contratar",convert)).status,200);
  assert.equal((await invoke("gestao-contratar",convert)).status,409);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM work_projects").get().n,1);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n,SUM(amount_cents) AS total FROM finance_entries").get().n,3);
  assert.equal(sqlite.prepare("SELECT SUM(amount_cents) AS total FROM finance_entries").get().total,10001);
  assert.equal((await invoke("gestao")).data.contracts.length,1);
  assert.equal((await invoke("gestao-excluir-plano",{month:"2027-01"})).status,200);
  assert.equal((await invoke("gestao")).data.budget.length,0);
  sqlite.close();
});
