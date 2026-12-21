// Audit only: disposable SQLite + generated public preview. Never use production data.
import {createServer} from "node:http";
import {readFile,readdir} from "node:fs/promises";
import {extname} from "node:path";
import {execFileSync} from "node:child_process";
import {handle,sqlite} from "./test-db.mjs";

execFileSync(process.execPath,["free/build.mjs","--preview"],{env:{...process.env,SITE_URL:"https://auditoria.example.test",WHATSAPP:"5511999990000"}});
const root="out/preview";
const assets=await readdir(root,{recursive:true});
const headers=Object.fromEntries((await readFile(root+"/_headers","utf8")).split("\n").filter(l=>l.startsWith("  ")&&l.includes(":")).map(l=>{const colon=l.indexOf(":");return [l.slice(0,colon).trim(),l.slice(colon+1).trim()]}));
const types={".webp":"image/webp",".html":"text/html; charset=utf-8",".css":"text/css",".js":"text/javascript",".xml":"application/xml",".txt":"text/plain"};
const server=createServer(async(req,res)=>{
  try{
    if(req.url.startsWith("/api/"))return await handle(req,res);
    if(!["GET","HEAD"].includes(req.method))return res.writeHead(405).end();
    let file=new URL(req.url,"http://localhost").pathname.slice(1)||"index.html";
    if(!extname(file))file+=".html";
    if(!assets.includes(file)||!types[extname(file)])return res.writeHead(404).end();
    res.writeHead(200,{...headers,"Content-Type":types[extname(file)]});
    res.end(req.method==="HEAD"?undefined:await readFile(root+"/"+file));
  }catch(error){console.error(error.message);if(!res.headersSent)res.writeHead(500);res.end()}
});
await new Promise(resolve=>server.listen(8791,"127.0.0.1",resolve));
const response=await fetch("http://127.0.0.1:8791/api/acervo");
if(!response.ok)throw Error("Banco de auditoria indisponível.");
sqlite.prepare("INSERT INTO entries(id,kind,title,detail,published,category) VALUES(1,'projeto','Projeto de auditoria','Exemplo fictício para testar a apresentação de um projeto.',1,'residencial')").run();
sqlite.prepare("INSERT INTO photos(id,entry,alt,data) VALUES(1,1,?,?)").run("Fachada residencial",(await readFile(root+"/images/casa-terrea.webp")));
sqlite.prepare("INSERT INTO photo_previews(photo,data) VALUES(1,?)").run(await readFile(root+"/images/casa-terrea-small.webp"));
console.log("AUDIT_READY http://127.0.0.1:8791");
