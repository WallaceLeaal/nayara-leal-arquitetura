import { randomBytes } from "node:crypto";
import { readFileSync, openSync, writeFileSync, closeSync, unlinkSync, realpathSync, statSync, lstatSync } from "node:fs";
import { dirname, basename, resolve, relative, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { MAX_SQL_BYTES, MAX_ARCHIVE_BYTES, sealBackup, openBackup, verifySql } from "../lib/backup.mjs";

const repo=realpathSync(fileURLToPath(new URL("../../",import.meta.url)));
function outside(path,existing=false){
  const target=resolve(path);
  const physical=existing?realpathSync(target):resolve(realpathSync(dirname(target)),basename(target));
  const rel=relative(repo,physical);
  if(rel===""||(!isAbsolute(rel)&&rel!==".."&&!rel.startsWith(".."+(process.platform==="win32"?"\\":"/"))))throw Error("Escolha caminhos fora do repositório Git.");
  return target;
}
function read(path,limit){
  path=outside(path,true);
  if(lstatSync(path).isSymbolicLink())throw Error("Não use links simbólicos.");
  const stat=statSync(path);
  if(!stat.isFile()||stat.size<1||stat.size>limit)throw Error("Arquivo vazio, incompatível ou acima do limite.");
  const content=readFileSync(path);
  if(content.length>limit)throw Error("Arquivo acima do limite.");
  return content;
}
function writeNew(path,contents){
  path=outside(path);
  let fd,created=false;
  try{
    fd=openSync(path,"wx",0o600);created=true;
    writeFileSync(fd,contents);
    closeSync(fd);fd=undefined;
  }catch(error){
    if(fd!==undefined)closeSync(fd);
    if(created)unlinkSync(path);
    throw error;
  }
}
const [cmd,...args]=process.argv.slice(2);
try{
  if(cmd==="key"&&args.length===1&&args[0].endsWith(".naykey")){
    writeNew(args[0],randomBytes(32));
    console.log("Chave criada. Guarde uma cópia separada e nunca envie a chave pelo chat ou GitHub.");
  }else if(cmd==="seal"&&args.length===3&&args[0].endsWith(".naykey")&&args[1].endsWith(".sql")&&args[2].endsWith(".naybak")){
    const key=read(args[0],32),sql=read(args[1],MAX_SQL_BYTES);
    try{
      const verified=verifySql(sql),archive=sealBackup(sql,key);
      // Verify encrypted round trip before writing, then verify on-disk bytes.
      const opened=openBackup(archive,key);
      try{if(!opened.equals(sql))throw Error("Falha de verificação do conteúdo.");}finally{opened.fill(0);}
      writeNew(args[2],archive);
      const stored=openBackup(read(args[2],MAX_ARCHIVE_BYTES),key);
      try{if(!stored.equals(sql))throw Error("Falha de verificação após gravação.");}finally{stored.fill(0);}
      console.log("Backup autenticado gravado. Restauração em memória aprovada: "+verified.tables+" tabelas. Preserve o SQL original até conferir a cópia externa.");
    }finally{key.fill(0);sql.fill(0);}
  }else if(cmd==="verify"&&args.length===2&&args[0].endsWith(".naykey")&&args[1].endsWith(".naybak")){
    const key=read(args[0],32);
    try{
      const sql=openBackup(read(args[1],MAX_ARCHIVE_BYTES),key);
      try{const result=verifySql(sql);console.log("Backup autêntico; restauração SQLite em memória aprovada. Tabelas: "+result.tables+". Nenhum dado enviado à nuvem.");}finally{sql.fill(0);}
    }finally{key.fill(0);}
  }else if(cmd==="extract"&&args.length===3&&args[0].endsWith(".naykey")&&args[1].endsWith(".naybak")&&args[2].endsWith(".sql")){
    const key=read(args[0],32);
    try{
      const sql=openBackup(read(args[1],MAX_ARCHIVE_BYTES),key);
      try{verifySql(sql);writeNew(args[2],sql);console.log("SQL recuperado localmente. Contém dados privados; preserve em armazenamento protegido. Nenhum banco remoto foi alterado.");}finally{sql.fill(0);}
    }finally{key.fill(0);}
  }else{
    console.error("Uso: node site/scripts/backup-d1.mjs key CAMINHO.naykey | seal CHAVE.naykey EXPORT.sql BACKUP.naybak | verify CHAVE.naykey BACKUP.naybak | extract CHAVE.naykey BACKUP.naybak NOVO.sql");
    process.exitCode=1;
  }
}catch(error){
  // Avoid printing stack traces, plaintext SQL, or file contents.
  console.error("Backup não concluído: "+(error.code==="EEXIST"?"O destino já existe; nenhum arquivo foi sobrescrito.":error.code?"Confira caminhos e permissões.":error.message));
  process.exitCode=1;
}
