import {test} from "node:test";
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {mkdtempSync,readFileSync,writeFileSync,rmSync,existsSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {fileURLToPath} from "node:url";
import {spawnSync} from "node:child_process";
import {sealBackup,openBackup,verifySql,requiredTables} from "../lib/backup.mjs";

const fixture=Buffer.from("PRAGMA defer_foreign_keys=TRUE; BEGIN;\n"+requiredTables.map(name=>'CREATE TABLE "'+name+'" (id INTEGER PRIMARY KEY, content BLOB);').join("\n")+"\nINSERT INTO crm_contacts VALUES(1,'CLIENTE FICTÍCIO'); INSERT INTO finance_entries VALUES(1,'123,45'); INSERT INTO photos VALUES(1,X'001122FF'); COMMIT;");
test("restauração contém dados fictícios, inclusive BLOB; nonce é aleatório",()=>{
  const key=randomBytes(32),a=sealBackup(fixture,key),b=sealBackup(fixture,key);
  assert.notDeepEqual(a,b);assert.ok(!a.includes(Buffer.from("CLIENTE FICTÍCIO")));
  const restored=openBackup(a,key);assert.deepEqual(restored,fixture);
  const report=verifySql(restored);
  assert.equal(report.counts.crm_contacts,1);assert.equal(report.counts.finance_entries,1);assert.equal(report.counts.photos,1);
});
test("chave errada, adulteração de cabeçalho, conteúdo e tag são rejeitadas",()=>{
  const key=randomBytes(32),backup=sealBackup(fixture,key);
  assert.throws(()=>openBackup(backup,randomBytes(32)));
  for(const index of [0,10,25,backup.length-1]){
    const corrupt=Buffer.from(backup);corrupt[index]^=1;assert.throws(()=>openBackup(corrupt,key));
  }
  assert.throws(()=>openBackup(backup.subarray(0,backup.length-5),key));
  assert.throws(()=>sealBackup(fixture,Buffer.alloc(31)));
});
test("cópia incompleta, transação aberta, violação FK e acesso a arquivos são rejeitados",()=>{
  assert.throws(()=>verifySql(Buffer.from("CREATE TABLE accounts(id INTEGER);")),/Tabelas ausentes/);
  assert.throws(()=>verifySql(Buffer.from("BEGIN; CREATE TABLE accounts(id INTEGER);")),/transação/);
  assert.throws(()=>verifySql(Buffer.concat([fixture,Buffer.from("CREATE TABLE sample(id INTEGER REFERENCES accounts(id)); PRAGMA foreign_keys=OFF; INSERT INTO sample VALUES(99);")])),/referencial/);
  assert.throws(()=>verifySql(Buffer.concat([fixture,Buffer.from("ATTACH DATABASE ':memory:' AS another;")])),/restaurar/);
  assert.throws(()=>verifySql(Buffer.concat([fixture,Buffer.from("PRAGMA writable_schema=ON;")])),/restaurar/);
});
test("CLI: chave e backup novos, restauração, rejeição de sobrescrita e caminho do Git",()=>{
  const dir=mkdtempSync(join(tmpdir(),"nay-backup-test-"));
  const cli=fileURLToPath(new URL("../scripts/backup-d1.mjs",import.meta.url));
  const execute=(...args)=>spawnSync(process.execPath,[cli,...args],{encoding:"utf8"});
  const key=join(dir,"test.naykey"),source=join(dir,"fixture.sql"),archive=join(dir,"test.naybak"),restored=join(dir,"restored.sql");
  try{
    writeFileSync(source,fixture);assert.equal(execute("key",key).status,0);
    const original=readFileSync(key);assert.notEqual(execute("key",key).status,0);assert.deepEqual(readFileSync(key),original);
    const result=execute("seal",key,source,archive);assert.equal(result.status,0,result.stderr);
    assert.equal(execute("verify",key,archive).status,0);
    assert.equal(execute("extract",key,archive,restored).status,0);assert.deepEqual(readFileSync(restored),fixture);
    assert.notEqual(execute("extract",key,archive,restored).status,0);
    const inside=fileURLToPath(new URL("../never-created.naykey",import.meta.url));
    assert.notEqual(execute("key",inside).status,0);assert.ok(!existsSync(inside));
    const saved=readFileSync(archive);assert.notEqual(execute("seal",key,source,archive).status,0);assert.deepEqual(readFileSync(archive),saved);
  }finally{rmSync(dir,{recursive:true,force:true})}
});
