import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {categoryFor,ensureProjectCategory} from "../lib/catalogue.mjs";

test("categorias explícitas, valor legado e rejeição de entradas inválidas",()=>{
  assert.equal(categoryFor("projeto","residencial"),"residencial");
  assert.equal(categoryFor("projeto",undefined),null);
  assert.equal(categoryFor("parceiro","comercial"),"outros");
  assert.throws(()=>categoryFor("projeto",["residencial"]),/Categoria inválida/);
  assert.throws(()=>categoryFor("projeto","qualquer"),/Categoria inválida/);
});

test("migração mantém projetos publicados e pode rodar novamente",async()=>{
  const sqlite=new DatabaseSync(":memory:");
  try {
    sqlite.exec("CREATE TABLE entries(id INTEGER PRIMARY KEY,kind TEXT,title TEXT,published INTEGER); INSERT INTO entries VALUES(1,'projeto','Casa',1)");
    const db={prepare(query){return {all(){return {results:sqlite.prepare(query).all()}},run(){return sqlite.prepare(query).run()}}}};
    await ensureProjectCategory(db);
    await ensureProjectCategory(db);
    const old=sqlite.prepare("SELECT * FROM entries WHERE id=1").get();
    assert.equal(old.title,"Casa");
    assert.equal(old.published,1);
    assert.equal(old.category,"outros");
    sqlite.prepare("UPDATE entries SET category=COALESCE(?,category) WHERE id=1").run("interiores");
    sqlite.prepare("UPDATE entries SET category=COALESCE(?,category) WHERE id=1").run(null);
    assert.equal(sqlite.prepare("SELECT category FROM entries WHERE id=1").get().category,"interiores");
  } finally {sqlite.close()}
});
