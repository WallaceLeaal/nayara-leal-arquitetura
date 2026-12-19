// Serves only the generated public preview on a trusted local Wi-Fi network.
// It never starts Wrangler, reads secrets or opens a D1 database.
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {resolve,extname,sep} from "node:path";
import {networkInterfaces} from "node:os";
const root=resolve("site/out/preview");
const types={".html":"text/html; charset=utf-8",".css":"text/css; charset=utf-8",".js":"text/javascript; charset=utf-8",".webp":"image/webp",".xml":"application/xml",".txt":"text/plain"};
const server=createServer(async(req,res)=>{
  const fallback=(status=404)=>res.writeHead(status,{"Content-Type":"text/plain; charset=utf-8"}).end("Prévia pública: endereço indisponível.");
  if(!["GET","HEAD"].includes(req.method))return fallback(405);
  try{
    const path=decodeURIComponent(new URL(req.url,"http://localhost").pathname);
    if(path==="/area"||path==="/area.html"||path==="/area.js"||path.startsWith("/api/")||path.includes("\\")||path.includes("\0"))return fallback();
    const name=path==="/"?"index.html":path.slice(1)+(extname(path)?"":".html");
    const file=resolve(root,name),type=types[extname(file)];
    if(!file.startsWith(root+sep)||!type||[resolve(root,"area.html"),resolve(root,"area.js")].includes(file))return fallback();
    const bytes=await readFile(file);
    res.writeHead(200,{"Content-Type":type,"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'none'"});
    res.end(req.method==="HEAD"?undefined:bytes);
  }catch{return fallback()}
});
server.listen(8790,"0.0.0.0",()=>{
  console.log("Prévia pública; use somente em rede Wi-Fi privada. Ctrl+C encerra.");
  try{for(const entries of Object.values(networkInterfaces()))for(const ip of entries||[])if(ip.family==="IPv4"&&!ip.internal)console.log("Celular: http://"+ip.address+":8790/")}catch{console.log("Confira o IPv4 com ipconfig e abra http://IP_DO_PC:8790/")}
});
