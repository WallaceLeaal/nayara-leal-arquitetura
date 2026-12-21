import {contactFields} from "./crm.mjs";
import {allow,emailPattern} from "./input-policy.mjs";

// Notify only the explicitly configured office mailbox, without sending customer data.
async function notifyOffice(env,sql,id,now){
  const recipient=env.LEAD_NOTIFY_EMAIL;
  if(!env.RESEND_API_KEY||!emailPattern.test(env.RESEND_FROM||"")||!emailPattern.test(recipient||""))return;
  let detail;
  try{
    const response=await fetch("https://api.resend.com/emails",{
      method:"POST",redirect:"error",signal:AbortSignal.timeout(10000),
      headers:{Authorization:"Bearer "+env.RESEND_API_KEY,"Content-Type":"application/json"},
      body:JSON.stringify({from:"Nayara Leal Arquitetura <"+env.RESEND_FROM+">",to:[recipient],subject:"Novo pedido de orçamento · Nayara Leal Arquitetura",text:"Você recebeu uma nova solicitação de orçamento pelo site. Abra a área privada do escritório e consulte CRM e clientes → Novo contato. Por segurança, os dados do cliente ficam apenas no painel."})
    });
    detail=response.ok?"Aviso por e-mail aceito pelo Resend.":"Falha no aviso por e-mail. Consulte o contato no CRM.";
  }catch{detail="Falha no aviso por e-mail. Consulte o contato no CRM."}
  await sql("INSERT INTO crm_history(contact,at,actor,kind,detail) SELECT id,?,'Sistema','nota',? FROM crm_contacts WHERE id=?",now,detail,id).run();
}

export async function submitLead({request,env,sql,db,now,hash,json,fail,challenge,verifyChallenge,waitUntil}){
  if(challenge&&!await verifyChallenge(env,request,"orcamento"))return fail("Conclua a verificação de segurança.",403);
  const body=await request.json();
  if(body.website)return json(true); // honeypot: no contact stored
  let fields;
  try{
    fields=contactFields({...body,source:"site",stage:"novo",value_cents:null,next_contact:"",state:body.state||""});
    if(!fields[1]&&!fields[2])throw Error("Informe telefone ou e-mail para retorno.");
    if(typeof body.message!=="string"||body.message.trim().length<10||body.message.length>800)throw Error("Descreva brevemente seu projeto (10 a 800 caracteres).");
    if(body.consent!==true)throw Error("Confirme que podemos usar seus dados para responder.");
  }catch(error){return fail(error.message)}
  const ip=request.headers.get("CF-Connecting-IP")||"local";
  const scope="lead:"+await hash(ip+env.ACTIVATION_CODE);
  await sql("DELETE FROM reset_limits WHERE until_ts<=?",now).run();
  if(!await allow(sql,scope,now,3600,4)||!await allow(sql,"lead-global",now,86400,40))return fail("Limite de solicitações atingido. Tente novamente mais tarde ou use o WhatsApp.",429);
  const id=crypto.randomUUID();
  const [created]=await db.batch([
    sql("INSERT INTO crm_contacts(id,name,email,phone,city,state,project,source,stage,value_cents,next_contact,created_at,updated_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,? WHERE (SELECT count(*) FROM crm_contacts)<1000 AND NOT EXISTS(SELECT 1 FROM crm_contacts WHERE source='site' AND created_at>? AND ((email<>'' AND email=?) OR (phone<>'' AND phone=?)))",id,...fields,now,now,now-86400,fields[1],fields[2]),
    sql("INSERT INTO crm_history(contact,at,actor,kind,detail) SELECT id,?,'Site público','criado','novo' FROM crm_contacts WHERE id=?",now,id),
    sql("INSERT INTO crm_history(contact,at,actor,kind,detail) SELECT id,?,'Site público','nota',? FROM crm_contacts WHERE id=?",now,body.message.trim(),id)
  ]);
  if(!created.meta.changes&&!(await sql("SELECT id FROM crm_contacts WHERE source='site' AND created_at>? AND ((email<>'' AND email=?) OR (phone<>'' AND phone=?))",now-86400,fields[1],fields[2]).first()))return fail("Não foi possível receber sua solicitação agora. Use o WhatsApp.",503);
  if(created.meta.changes && typeof waitUntil==="function")waitUntil(notifyOffice(env,sql,id,now).catch(()=>console.error("Falha no registro do aviso de orçamento.")));
  return json(true);
}
