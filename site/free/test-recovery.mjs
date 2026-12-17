import assert from "node:assert/strict";
import {env} from "./test-db.mjs";

// Use the existing test-only owner and SQLite database. No network access to Resend.
export async function testRecovery(page,url) {
  const original=globalThis.fetch;
  const inbox=[];
  Object.assign(env,{RESET_ORIGIN:"https://studio.example.org",RESEND_FROM:"onboarding@resend.dev",RESEND_API_KEY:"mock"});
  globalThis.fetch=async (target,options)=>{
    assert.equal(target,"https://api.resend.com/emails");
    inbox.push(JSON.parse(options.body));
    return Response.json({id:"mock"});
  };
  try {
    await page.reload();
    await page.click("#forgot");
    await page.fill("#recover input","admin@example.org");
    await page.click("#recover button");
    await page.getByText(/Se o e-mail estiver cadastrado/).waitFor();
    assert.equal(inbox.length,1);
    const fragment=inbox[0].text.match(/#redefinir=[a-f0-9]{64}/)[0];
    await page.goto(url+"/area"+fragment);
    await page.locator("#reset").waitFor();
    assert.equal(page.url(),url+"/area");
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    const password=crypto.randomUUID();
    await page.fill("[name=newPassword]",password);
    await page.fill("[name=repeatPassword]",crypto.randomUUID());
    await page.click("#reset button");
    await page.getByText("As senhas não coincidem.").waitFor();
    await page.fill("[name=repeatPassword]",password);
    await page.click("#reset button");
    await page.getByText(/Senha alterada/).waitFor();
    assert.equal(inbox.length,2);
    await page.fill("#login [name=email]","admin@example.org");
    await page.fill("#login [name=password]",password);
    await page.click("#enter");
    await page.locator("#office").waitFor();
    console.log("OK recuperação, confirmação e novo login");
  } finally {
    globalThis.fetch=original;
    for(const key of ["RESET_ORIGIN","RESEND_FROM","RESEND_API_KEY"]) delete env[key];
  }
}
