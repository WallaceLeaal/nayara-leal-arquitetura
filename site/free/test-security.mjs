import assert from "node:assert/strict";
import {TOTP, Secret} from "otpauth";
import {env,sqlite} from "./test-db.mjs";
import {randomToken} from "../lib/recovery.mjs";

export async function testSecondFactor(page,url){
  const original=globalThis.fetch;
  const mail=[];
  sqlite.exec("DELETE FROM reset_limits");
  Object.assign(env,{MFA_KEY:randomToken(),RESET_ORIGIN:"https://office.example.org",RESEND_FROM:"sender@example.org",RESEND_API_KEY:"mock"});
  globalThis.fetch=async(target,options)=>{
    assert.equal(target,"https://api.resend.com/emails");
    mail.push(JSON.parse(options.body));
    return Response.json({id:"mock"});
  };
  try{
    await page.goto(url+"/area");
    await page.click("#forgot");
    await page.fill("#recover input",env.OFFICE_OWNER_EMAIL);
    await page.click("#recover button");
    await page.getByText(/Se o e-mail estiver cadastrado/).waitFor();
    await page.goto(url+"/area"+mail[0].text.match(/#redefinir=[a-f0-9]{64}/)[0]);
    await page.locator("#setup-key").waitFor();
    const secret=Secret.fromBase32(await page.locator("#setup-key").textContent());
    const totp=new TOTP({secret});
    const password=crypto.randomUUID();
    await page.fill("[name=newPassword]",password);
    await page.fill("[name=repeatPassword]",password);
    await page.fill("#reset [name=otp]",totp.generate({timestamp:Date.now()-30000}));
    await page.click("#reset button");
    await page.getByText(/Aguarde o próximo código/).waitFor();
    assert.equal(await page.locator("#setup-key").textContent(),"");
    await page.fill("#login [name=email]",env.OFFICE_OWNER_EMAIL);
    await page.fill("#login [name=password]",password);
    await page.fill("#login [name=otp]",totp.generate());
    await page.click("#enter");
    await page.locator("#office").waitFor();
    console.log("OK ativação e login com segundo fator");
  }finally{
    globalThis.fetch=original;
    for(const key of ["MFA_KEY","RESET_ORIGIN","RESEND_FROM","RESEND_API_KEY"]) delete env[key];
  }
}
