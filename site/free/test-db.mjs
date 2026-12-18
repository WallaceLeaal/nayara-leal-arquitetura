import {DatabaseSync} from "node:sqlite";
import {onRequest} from "../functions/api/[[path]].js";
export const sqlite=new DatabaseSync(":memory:");
export const code=crypto.randomUUID();
export const env={OFFICE_OWNER_EMAIL:"admin@example.org",ACTIVATION_CODE:code,DB:{
  prepare(query){
    const statement=()=>sqlite.prepare(query);
    let values=[];
    return {
      bind(...args){values=args.map(x=>x instanceof ArrayBuffer?new Uint8Array(x):x);return this},
      first(){return statement().get(...values)},
      all(){return {results:statement().all(...values)}},
      run(){return {meta:statement().run(...values)}}
    };
  },
  batch(statements){
    sqlite.exec("BEGIN");
    try {
      const results=statements.map(statement=>statement.run());
      sqlite.exec("COMMIT");
      return results;
    } catch(error) { sqlite.exec("ROLLBACK"); throw error; }
  }
}};
export async function handle(req,res){
  const bytes=[];
  for await(const chunk of req)bytes.push(chunk);
  const request=new Request((req.socket.encrypted?"https://":"http://")+req.headers.host+req.url,{method:req.method,headers:req.headers,body:bytes.length?Buffer.concat(bytes):undefined});
  const pending=[];
  const response=await onRequest({request,env,waitUntil:task=>pending.push(task)});
  await Promise.all(pending);
  res.writeHead(response.status,Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}
