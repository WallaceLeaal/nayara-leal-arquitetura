import {testRecovery} from "./test-recovery.mjs";
import {handle,code} from "./test-db.mjs";
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { createServer } from "node:http";
import { readFile, readdir } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { extname } from "node:path";

const env = {...process.env, SITE_URL:"https://teste.example.org",WHATSAPP:"5511999990000"};
execFileSync(process.execPath,["free/build.mjs","--preview"],{env});
const root = "out/preview";
const assets = await readdir(root,{recursive:true});
const server = createServer(async (req,res) => {
  if(req.url.startsWith("/api/")) return handle(req,res);
  let file = new URL(req.url,"http://localhost").pathname.slice(1) || "index.html";
  if (!extname(file)) file += ".html";
  if (!assets.includes(file)) return res.writeHead(404).end();
  res.setHeader("Content-Type",({".webp":"image/webp",".html":"text/html; charset=utf-8",".css":"text/css",".js":"text/javascript"})[extname(file)] || "text/plain");
  res.end(await readFile(root + "/" + file));
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const url = "http://127.0.0.1:" + server.address().port;
const browser = await chromium.launch({executablePath:process.env.CHROME_PATH});
try {
  for (const width of [360,768,1440]) {
    const page = await browser.newPage({viewport:{width,height:900},reducedMotion:"reduce"});
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror",e=>errors.push(e.message));
    page.on("response",r=>{if (!r.ok()) errors.push(r.url())});
    await page.goto(url);
    await page.locator(".slides button").last().click();
    assert.match(await page.locator(".slides span").textContent(),/02/);
    await page.locator(".slides button").first().click();
    await page.locator("#angle").press("ArrowRight");
    assert.equal(await page.locator("#degrees").textContent(),"46°");
    await page.evaluate(()=>scrollTo(0,0));
    assert.equal(await page.locator("h1").count(),1);
    assert.equal(await page.locator('a[href^="https://wa.me/5511999990000"]').count(),1);
    assert.ok(await page.locator('a[href*="instagram.com/arquitetanayaraleal"]').count());
    if (width < 640) await page.getByText("Menu",{exact:true}).click();
    const check = async () => {
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),"overflow "+width);
      await page.evaluate(()=>Promise.all([...document.images].filter(i=>i.hasAttribute("src")).map(i=>i.decode())));
    };
    await check();
    if (process.env.SHOT) await page.screenshot({path:"../home-"+width+".png"});
    await page.locator("#nav").getByText("Projetos").click();
    await page.waitForURL("**/portfolio");
    await check();
    assert.equal(await page.locator(".project").count(),3);
    await page.locator(".project").first().click();
    await page.locator(".zoom").first().click();
    assert.ok(await page.locator("dialog").isVisible());
    await check();
    await page.keyboard.press("Escape");
    assert.ok(!await page.locator("dialog").isVisible());
    await page.locator('article a[href^="/portfolio/"]').click();
    await page.waitForURL("**/portfolio/sobrado");
    assert.deepEqual(errors,[]);
    await page.close();
    console.log("OK",width);
  }
  const page=await browser.newPage({viewport:{width:375,height:820}});
  page.setDefaultTimeout(5000);
  const go=async id=>page.locator(id).click();
  const api=(route,body)=>page.evaluate(async ([r,b])=>(await fetch("/api/"+r,b?{method:"POST",body:JSON.stringify(b)}:{})).status,[route,body]);
  await page.goto(url+"/area");
  await page.locator("#activation").waitFor();
  assert.equal(await api("painel"),401);
  assert.equal(await api("ativar",{code:"wrong",password:crypto.randomUUID()}),403);
  await page.fill("[name=code]",code);
  await page.fill("[name=email]","admin@example.org");
  await page.fill("[name=password]",crypto.randomUUID());
  await go("#enter");
  await page.locator("#office").waitFor().catch(async e=>{console.log(await page.locator("#notice").textContent());throw e});
  assert.equal(await api("ativar",{code,password:crypto.randomUUID()}),403);
  await page.fill("[name=title]","Casa teste");
  await go("#save");
  await page.locator("#media").waitFor();
  await page.setInputFiles("[name=file]","public/images/quarto.jpg");
  await page.fill("[name=alt]","Quarto teste");
  await go("#upload button");
  await page.locator("#pictures img").waitFor();
  const visitor=await browser.newPage();
  visitor.setDefaultTimeout(4500);
  assert.equal((await visitor.request.get(url+"/api/foto/1")).status(),404);
  await go("#publish");
  await page.getByText("Voltar a rascunho",{exact:true}).waitFor();
  await visitor.goto(url);
  await visitor.locator(".remote").click();
  await visitor.locator("dialog img").evaluate(img=>img.decode());
  await go("#publish");
  await page.getByText("Publicar no site",{exact:true}).waitFor();
  assert.equal((await visitor.request.get(url+"/api/foto/1")).status(),404);
  await go("#add");
  await page.selectOption("[name=kind]","parceiro");
  await page.fill("[name=title]","Parceiro de teste");
  await go("#save");
  await page.locator("#publish").waitFor();
  await go("#publish");
  await page.getByText("Voltar a rascunho",{exact:true}).waitFor();
  await visitor.reload();
  await visitor.getByText("Parceiro de teste").waitFor();
  await visitor.locator('a[href*="wa.me"]').evaluate(a=>a.addEventListener("click",e=>e.preventDefault()));
  await Promise.all([visitor.waitForResponse(r=>r.url().includes("tipo=whatsapp")),visitor.locator('a[href*="wa.me"]').click()]);
  await page.reload();
  await page.locator("#numbers strong").first().waitFor();
  assert.equal(await page.locator("#numbers strong").nth(2).textContent(),"1");
  await go("#exit");
  await page.locator("#login").waitFor();
  assert.equal(await api("painel"),401);
  console.log("OK painel, imagens, parceiros, cliques e sessão");
  await testRecovery(page,url);
} finally {
  await browser.close();
  server.close();
}
const files = await readdir("out/pages",{recursive:true});
assert.ok(!files.some(name=>/admin|private|\.env|\.sql/.test(name)));
const home = await readFile("out/pages/index.html","utf8");
assert.ok(!home.includes("5511999990000"));
const settings = JSON.parse(await readFile("free/config.json","utf8"));
for (const path of ["privacidade","termos"]) {
  assert.ok(home.includes('href="/'+path+'"'));
  assert.ok(files.includes(path+".html"));
}
if (settings.whatsapp && !process.env.WHATSAPP) assert.ok(home.includes("https://wa.me/"+settings.whatsapp+"?"));
if (process.env.SITE_URL && settings.indexable) {
  assert.ok(home.includes('rel="canonical"'));
  assert.ok((await readFile("out/pages/sitemap.xml","utf8")).includes(process.env.SITE_URL + "/portfolio"));
}

