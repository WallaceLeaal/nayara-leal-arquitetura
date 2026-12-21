import { randomBytes, createCipheriv, createDecipheriv } from "node:crypto";
import { DatabaseSync, constants } from "node:sqlite";

export const MAX_SQL_BYTES = 128 * 1024 * 1024;
const MAGIC=Buffer.from("NAYBACK1");
const NONCE_BYTES=12;
const TAG_BYTES=16;
export const MAX_ARCHIVE_BYTES=MAX_SQL_BYTES+MAGIC.length+NONCE_BYTES+TAG_BYTES;
// Core data groups; require all before accepting a complete office backup.
export const requiredTables=Object.freeze([
  "accounts","factors","crm_contacts","crm_history","office_proposals","office_appointments",
  "work_projects","work_tasks","finance_entries","management_settings","management_budget",
  "management_contracts","entries","photos","photo_previews","project_presentation",
  "site_content","site_media","access_events","counts"
]);
function validKey(key){
  if(!Buffer.isBuffer(key)||key.length!==32)throw Error("Chave inválida: são necessários 32 bytes.");
}
function validSQL(sql){
  if(!Buffer.isBuffer(sql)||!sql.length||sql.length>MAX_SQL_BYTES)throw Error("Exportação ausente ou acima do limite de 128 MiB.");
}
export function sealBackup(sql,key){
  validKey(key);validSQL(sql);
  const nonce=randomBytes(NONCE_BYTES),header=Buffer.concat([MAGIC,nonce]);
  const cipher=createCipheriv("aes-256-gcm",key,nonce,{authTagLength:TAG_BYTES});
  cipher.setAAD(header);
  const encrypted=Buffer.concat([cipher.update(sql),cipher.final()]);
  return Buffer.concat([header,encrypted,cipher.getAuthTag()]);
}
export function openBackup(archive,key){
  validKey(key);
  const headerLength=MAGIC.length+NONCE_BYTES;
  if(!Buffer.isBuffer(archive)||archive.length<=headerLength+TAG_BYTES||archive.length>MAX_ARCHIVE_BYTES||!archive.subarray(0,MAGIC.length).equals(MAGIC))throw Error("Arquivo inválido ou versão incompatível.");
  const header=archive.subarray(0,headerLength);
  try{
    const decipher=createDecipheriv("aes-256-gcm",key,header.subarray(MAGIC.length),{authTagLength:TAG_BYTES});
    decipher.setAAD(header);decipher.setAuthTag(archive.subarray(-TAG_BYTES));
    // Authenticate before any SQL execution.
    const sql=Buffer.concat([decipher.update(archive.subarray(headerLength,-TAG_BYTES)),decipher.final()]);
    validSQL(sql);return sql;
  }catch{throw Error("Não foi possível autenticar o backup. Chave incorreta ou arquivo alterado.")}
}
export function verifySql(sql){
  validSQL(sql);
  const db=new DatabaseSync(":memory:",{allowExtension:false});
  try{
    // Only a local, in-memory database; reject file attachment, extensions and dangerous PRAGMAs.
    db.setAuthorizer((action,arg1,arg2,dbName)=>{
      if([constants.SQLITE_ATTACH,constants.SQLITE_DETACH,constants.SQLITE_CREATE_VTABLE,constants.SQLITE_DROP_VTABLE].includes(action))return constants.SQLITE_DENY;
      if(dbName&&dbName!=="main"&&dbName!=="temp")return constants.SQLITE_DENY;
      if(action===constants.SQLITE_PRAGMA&&!["foreign_keys","defer_foreign_keys","integrity_check","foreign_key_check","user_version"].includes(String(arg1).toLowerCase()))return constants.SQLITE_DENY;
      if(action===constants.SQLITE_FUNCTION&&["load_extension","readfile","writefile"].includes(String(arg2).toLowerCase()))return constants.SQLITE_DENY;
      return constants.SQLITE_OK;
    });
    try{db.exec(new TextDecoder("utf-8",{fatal:true}).decode(sql));}catch{throw Error("Não foi possível restaurar o SQL em memória. Confira se é uma exportação completa de D1 compatível, sem extensões.");}
    if(db.isTransaction)throw Error("Exportação incompleta: transação ainda aberta.");
    const tables=new Set(db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map(row=>row.name));
    const missing=requiredTables.filter(name=>!tables.has(name));
    if(missing.length)throw Error("Exportação incompleta. Tabelas ausentes: "+missing.join(", "));
    const integrity=db.prepare("PRAGMA integrity_check").all();
    if(integrity.length!==1||Object.values(integrity[0])[0]!=="ok")throw Error("Falha de integridade SQLite.");
    if(db.prepare("PRAGMA foreign_key_check").get())throw Error("Falha de integridade referencial.");
    const counts=Object.fromEntries(requiredTables.map(name=>[name,db.prepare('SELECT count(*) AS n FROM "'+name+'"').get().n]));
    return {tables:tables.size,counts};
  }finally{db.close();}
}
