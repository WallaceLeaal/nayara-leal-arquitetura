import assert from "node:assert/strict";
import test from "node:test";
import {DatabaseSync} from "node:sqlite";
import {crmSchema} from "../lib/crm.mjs";
import {submitLead} from "../lib/lead.mjs";
test("lead público: validação, consentimento, deduplicação, limite e entrada CRM",async()=>{
  const s=new DatabaseSync(":memory:");
  for(const sql of crmSchema)s.exec(sql);
  s.exec("CREATE TABLE reset_limits(scope TEXT PRIMARY KEY,until_ts INTEGER NOT NULL,n INTEGER NOT NULL)");
  const db={batch(statements){s.exec("BEGIN");try{const result=statements.map(x=>x.run());s.exec("COMMIT");return result}catch(e){s.exec("ROLLBACK");throw e}}};
  const sql=(query,...args)=>({first:()=>s.prepare(query).get(...args),run:()=>({meta:s.prepare(query).run(...args)})});
  const data={name:"Pessoa teste",email:"lead@example.test",city:"Porto Ferreira",project:"Casa",message:"Quero uma residência.",consent:true};
  const call=(body,challenge=false,verifyChallenge=()=>false)=>submitLead({request:{json:async()=>body,headers:new Headers()},env:{ACTIVATION_CODE:"local-only-secret"},sql,db,now:100000,hash:async()=> "hash-local",json:(value,status=200)=>({value,status}),fail:(error,status=400)=>({error,status}),challenge,verifyChallenge});
  try{
    assert.equal((await call({...data,consent:false})).status,400);
    assert.equal((await call({...data,email:""})).status,400);
    assert.equal((await call(data,true)).status,403);
    assert.equal((await call({...data,website:"bot"})).status,200);
    assert.equal(s.prepare("SELECT count(*) AS n FROM crm_contacts").get().n,0);
    assert.equal((await call(data)).status,200);
    assert.equal((await call(data)).status,200);
    assert.equal(s.prepare("SELECT count(*) AS n FROM crm_contacts").get().n,1);
    const contact=s.prepare("SELECT * FROM crm_contacts").get();assert.equal(contact.source,"site");assert.equal(contact.stage,"novo");assert.equal(contact.value_cents,null);
    assert.equal(s.prepare("SELECT detail FROM crm_history WHERE kind='nota'").get().detail,data.message);
    assert.equal((await call({...data,email:"other@example.test",stage:"fechado",value_cents:99})).status,200);
    assert.equal((await call({...data,email:"third@example.test"})).status,200);
    assert.equal((await call({...data,email:"fourth@example.test"})).status,429);
  }finally{s.close()}
});
