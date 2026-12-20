import test from "node:test";
import assert from "node:assert/strict";
import {env,sqlite} from "../free/test-db.mjs";
import {onRequest} from "../functions/api/[[path]].js";

test("avisa o escritório somente para novos contatos e preserva o CRM quando o envio falha",async t=>{
  const settings={...env,RESEND_API_KEY:"fake-test-only",RESEND_FROM:"sender@example.test",LEAD_NOTIFY_EMAIL:"office@example.test"};
  const calls=[];
  let shouldFail=false;
  t.mock.method(globalThis,"fetch",async (url,options)=>{
    assert.equal(url,"https://api.resend.com/emails");
    calls.push(JSON.parse(options.body));
    if(shouldFail)throw new Error("simulated");
    return new Response(null,{status:200});
  });
  const body={name:"Pessoa de teste",email:"cliente@example.test",city:"Porto Ferreira",project:"Casa",message:"Preciso de um projeto de arquitetura.",consent:true};
  let n=0;
  async function submit(data,config=settings){
    const pending=[];
    const request=new Request("http://localhost/api/orcamento",{method:"POST",headers:{Origin:"http://localhost","Content-Type":"application/json","CF-Connecting-IP":"192.0.2."+(++n)},body:JSON.stringify(data)});
    const response=await onRequest({request,env:config,waitUntil:task=>pending.push(task)});
    assert.equal(response.status,200);
    assert.equal(await response.json(),true);
    await Promise.all(pending);
  }
  await submit(body);
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0].to,["office@example.test"]);
  assert.ok(!JSON.stringify(calls[0]).includes(body.email));
  assert.ok(!JSON.stringify(calls[0]).includes(body.name));
  assert.ok(!JSON.stringify(calls[0]).includes(body.message));
  await submit(body);
  await submit({...body,email:"spam@example.test",website:"spam"});
  assert.equal(calls.length,1);
  shouldFail=true;
  await submit({...body,email:"falha@example.test"});
  assert.equal(calls.length,2);
  await submit({...body,email:"sem-aviso@example.test"},{...settings,LEAD_NOTIFY_EMAIL:""});
  assert.equal(calls.length,2);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM crm_contacts").get().n,3);
  const notes=sqlite.prepare("SELECT detail FROM crm_history WHERE actor='Sistema'").all().map(row=>row.detail);
  assert.deepEqual(notes,["Aviso por e-mail aceito pelo Resend.","Falha no aviso por e-mail. Consulte o contato no CRM."]);
});
