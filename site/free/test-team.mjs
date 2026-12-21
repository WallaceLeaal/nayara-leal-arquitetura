import assert from "node:assert/strict";
import {env,sqlite} from "./test-db.mjs";

export async function firstLogin(page,url) {
  const original=globalThis.fetch;
  const inbox=[];
  Object.assign(env,{RESET_ORIGIN:"https://studio.example.org",RESEND_FROM:"onboarding@resend.dev",RESEND_API_KEY:"mock"});
  globalThis.fetch=async (target,options)=>{
    assert.equal(target,"https://api.resend.com/emails");
    inbox.push(JSON.parse(options.body));
    return Response.json({id:"mock"});
  };
  const login=async(email,password)=>{
    await page.fill("#login [name=email]",email);
    await page.fill("#login [name=password]",password);
    await page.click("#enter");
    await page.locator("#office").waitFor();
  };
  const activate=async()=>{
    const fragment=inbox.at(-1).text.match(/#(?:redefinir|convite)=[a-f0-9]{64}/)[0];
    await page.goto(url+"/area"+fragment);
    await page.locator("#reset").waitFor();
    assert.equal(page.url(),url+"/area");
    const password=crypto.randomUUID();
    await page.fill("[name=newPassword]",password);
    await page.fill("[name=repeatPassword]",password);
    await page.click("#reset button");
    await page.locator("#login").waitFor();
    return password;
  };
  try {
    await page.goto(url+"/area");
    assert.equal(await page.locator("[name=code]").count(),0);
    assert.equal((await page.request.get(url+"/api/painel")).status(),401);
    await page.click("#forgot");
    await page.fill("#recover input",env.OFFICE_OWNER_EMAIL);
    await page.click("#recover button");
    await page.getByText(/Se o e-mail estiver cadastrado/).waitFor();
    const password=await activate();
    await login(env.OFFICE_OWNER_EMAIL,password);
    await page.click("#nav-team");
    await page.fill("#invite [name=name]","Equipe");
    await page.fill("#invite [name=address]","draft@example.org");
    page.once("dialog",dialog=>dialog.accept());
    await page.click("#invite button");
    await page.getByText(/Convite enviado/).waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.click("#exit");
    await page.locator("#login").waitFor();
    await login("draft@example.org",await activate());
    for(const id of ["team","publish","audience","nav-crm","crm-overview","nav-customize","lead-notifications","nav-agenda","nav-proposals","nav-reports"]) assert.ok(await page.locator("#"+id).isHidden());
    assert.equal((await page.request.get(url+"/api/notificacoes")).status(),403);
    assert.equal((await page.request.get(url+"/api/gestao")).status(),403);
    for(const id of ["nav-settings","nav-planning","nav-pricing","nav-taxes","nav-contracts"])assert.ok(await page.locator("#"+id).isHidden());
    assert.equal((await page.request.get(url+"/api/propostas")).status(),403);
    assert.equal((await page.request.get(url+"/api/relatorios?mes=2027-01")).status(),403);
    assert.equal((await page.request.get(url+"/api/agenda?mes=2026-12")).status(),403);
    assert.equal((await page.request.post(url+"/api/site-conteudo",{headers:{Origin:url},data:{headline:"editor"}})).status(),403);
    await page.click("#exit");
    await page.locator("#login").waitFor();
    await login(env.OFFICE_OWNER_EMAIL,password);
    console.log("OK primeiro acesso, convite e controle de perfil");
  } finally {
    globalThis.fetch=original;
    sqlite.exec("DELETE FROM reset_limits");
    for(const key of ["RESET_ORIGIN","RESEND_FROM","RESEND_API_KEY"]) delete env[key];
  }
}
