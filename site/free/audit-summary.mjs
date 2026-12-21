import {readdir,readFile,writeFile} from "node:fs/promises";
const directory=process.argv[2]||"audit-reports";
const files=(await readdir(directory)).filter(name=>name.endsWith(".report.json")).sort();
if(files.length!==12)throw Error("Esperados 12 relatórios Lighthouse; encontrados "+files.length);
const metric=(report,key,unit="ms")=>{const n=report.audits[key]?.numericValue;return Number.isFinite(n)?(unit==="ms"?Math.round(n)+" ms":n.toFixed(3)):"—"};
const score=(report,key)=>typeof report.categories[key]?.score==="number"?Math.round(report.categories[key].score*100):"—";
const rows=[],issues=[];
for(const file of files){
 const report=JSON.parse(await readFile(directory+"/"+file,"utf8"));
 if(report.runtimeError)throw Error(file+": "+report.runtimeError.message);
 rows.push("| "+file.replace(".report.json","")+" | "+["performance","accessibility","best-practices"].map(key=>score(report,key)).join(" | ")+" | "+metric(report,"largest-contentful-paint")+" | "+metric(report,"total-blocking-time")+" | "+metric(report,"cumulative-layout-shift","ratio")+" |");
 const failures=(report.categories.accessibility?.auditRefs||[]).map(ref=>report.audits[ref.id]).filter(a=>a&&a.score!==null&&a.score<1);
 for(const audit of failures){
   const nodes=(audit.details?.items||[]).map(item=>item.node?.selector).filter(Boolean).slice(0,5).join(", ");
   issues.push("- "+file.replace(".report.json","")+": "+audit.id+(nodes?" — "+nodes:""));
 }
}
const report=["# Auditoria Lighthouse — ambiente local de teste","Dados fictícios; não são medições de produção. SEO e INP real exigem publicação e dados de campo.","","| Página/dispositivo | Desempenho | Acessibilidade | Boas práticas | LCP | TBT | CLS |","|---|---:|---:|---:|---:|---:|---:|",...rows,"","## Verificações de acessibilidade com falhas",...(issues.length?issues:["Nenhuma falha automatizada identificada. Isso não certifica conformidade WCAG."]),"","Revisão humana pendente: leitor de tela, contraste em fotos, foco e navegação por teclado, zoom 200%, dispositivos reais e fluxos privados autenticados."].join("\n")+"\n";
await writeFile(directory+"/resumo.md",report);
console.log(report);
if(process.env.GITHUB_STEP_SUMMARY)await writeFile(process.env.GITHUB_STEP_SUMMARY,report,{flag:"a"});
