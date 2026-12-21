import { readFile, writeFile, mkdir, rm, copyFile } from "node:fs/promises";
import sharp from "sharp";
import { projectPreviews } from "../app/projects.ts";

const read = path => readFile(path, "utf8");
const config = JSON.parse(await read("free/config.json"));
const phone = process.env.WHATSAPP || config.whatsapp;
const origin = process.env.SITE_URL || process.env.CF_PAGES_URL || "";
if (origin && (!origin.startsWith("https://") || new URL(origin).origin !== origin)) throw Error("SITE_URL deve usar HTTPS sem barra final.");
if (phone && !/^55[1-9]\d9\d{8}$/.test(phone)) throw Error("Use 55 + DDD + celular.");
const instagram = "https://www.instagram.com/arquitetanayaraleal/";
const whatsapp = phone ? "https://wa.me/" + phone + "?text=" + encodeURIComponent("Olá, Nayara! Gostaria de conversar sobre um projeto.") : "";
const escape = value => String(value).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const preview = process.argv.includes("--preview");
const staging = process.env.CF_PAGES_BRANCH === "homologacao" ||
  [origin, process.env.CF_PAGES_URL].some(url => /^https:\/\/(?:[\w-]+\.)?nayara-leal-homologacao\.pages\.dev\/?$/i.test(url || ""));
const output = preview ? "out/preview" : "out/pages";
const save = (name, data) => writeFile(output + "/" + name, data);
await rm(output, { recursive: true, force: true });
await mkdir(output + "/images", { recursive: true });
await mkdir(output + "/fonts", { recursive: true });
for (const weight of ["regular","bold","italic"]) {
  await save("fonts/jost-"+weight+".woff",Buffer.from((await read("free/fonts/jost-"+weight+".woff.b64")).trim(),"base64"));
}
await copyFile("free/fonts/OFL-Jost.txt",output+"/fonts/OFL-Jost.txt");
for (const style of ["regular","italic"]) {
  await save("fonts/bodoni-moda-"+style+".woff",Buffer.from((await read("free/fonts/bodoni-moda-"+style+".woff.b64")).trim(),"base64"));
}
await copyFile("free/fonts/OFL-Bodoni-Moda.txt",output+"/fonts/OFL-Bodoni-Moda.txt");
await copyFile("free/favicon.svg",output+"/favicon.svg");
for(const [size,name] of [[32,"favicon-32.png"],[180,"apple-touch-icon.png"]]){
  await sharp("free/favicon.svg").resize(size,size).png().toFile(output+"/"+name);
}
const projects = [];
async function picture(name, source, alt) {
  const src = "/images/" + name + ".webp";
  const image = sharp(source).rotate();
  const {width,height} = await image.clone().resize({width:1920,withoutEnlargement:true}).webp({quality:85}).toFile(output + src);
  const small = "/images/" + name + "-small.webp";
  await image.resize({width:680,withoutEnlargement:true}).webp({quality:81}).toFile(output + small);
  return { src,small,width,height,smallWidth:Math.min(680,width),alt:escape(alt) };
}
for (const name of ["fachada","fachada-mobile","nayara"]) {
  await sharp("public/images/" + name + ".jpg").webp({quality:87}).toFile(output + "/images/" + name + ".webp");
}
for (const p of projectPreviews) {
  if (!preview && !config.approved.includes(p.slug)) continue;
  projects.push({slug:p.slug,title:escape(config.titles[p.slug] ?? p.provisionalTitle),category:escape(p.category),description:escape(p.image.alt),
    photos:[await picture(p.slug,"public" + p.image.src,p.image.alt)]});
}
if (process.argv.includes("--mysql")) {
  const { getDatabasePool } = await import("../db/connection.mjs");
  const db = getDatabasePool();
  try {
    const [rows] = await db.query(`SELECT p.slug,p.titulo,p.descricao,p.categoria,i.id,i.caminho,i.texto_alternativo
      FROM projetos p JOIN imagens_do_projeto i ON i.projeto_id=p.id
      WHERE p.status='publicado' ORDER BY p.ordem,p.id,i.tipo='capa' DESC,i.ordem,i.id`);
    for (const row of rows) {
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(row.slug) || !/^[a-f0-9-]{36}\.webp$/.test(row.caminho)) throw Error("Arquivo ou slug inválido");
      let p = projects.find(item => item.slug === row.slug);
      if (p && !p.fromDB) throw Error("Slug repetido: " + row.slug);
      if (!p) {
        p = {fromDB:true,slug:row.slug,title:escape(row.titulo),category:escape(row.categoria),description:escape(row.descricao),photos:[]};
        projects.push(p);
      }
      p.photos.push(await picture("foto-" + row.id, ".private-uploads/" + row.caminho, row.texto_alternativo));
    }
  } finally { await db.end(); }
}
await save("style.css",await read("app/globals.css") + "\n" + await read("free/style.css"));
await copyFile("free/ui.js",output+"/ui.js");
const brand = '<a class="brand" href="/"><span>Nayara Leal</span><small>Arquitetura e Interiores</small></a>';
const contact = `<section class="contact" id="contato"><div class="frame contact-inner"><h2>Todo espaço começa com <em>uma história.</em></h2>
<div class="contact-copy"><p>Vamos desenhar a sua? Conte o que deseja construir ou transformar.</p>
<a class="button button-light" href="/orcamento">Solicitar orçamento</a>
${whatsapp ? `<a data-contact="whatsapp" class="button button-light" href="${whatsapp}">WhatsApp</a>` : '<a data-contact="whatsapp" class="button button-light" hidden>WhatsApp</a>'}
<a data-contact="instagram" class="button button-light" href="${instagram}">Instagram</a><a data-contact="email" class="button button-light" hidden>Enviar e-mail</a></div></div></section>`;
const routes = [];
async function page(path,title,description,body,image="/images/fachada.webp") {
  const url = origin + path;
  const index = config.indexable && origin && !preview && !staging && !["/404","/projeto","/orcamento"].includes(path);
  if (index) routes.push(url);
  const data = { "@context":"https://schema.org", "@type":"ProfessionalService",name:"Nayara Leal Arquitetura e Interiores",
    areaServed:"Porto Ferreira, SP",url:origin || undefined,sameAs:[instagram],image:origin ? origin + "/images/fachada.webp" : undefined,
    telephone: phone ? "+" + phone : undefined };
  await save(path === "/" ? "index.html" : path.slice(1)+".html",`<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><meta name="description" content="${description}">
${index ? `<link rel="canonical" href="${url}"><meta property="og:url" content="${url}"><meta property="og:image" content="${origin+image}">` : '<meta name="robots" content="noindex">'}
<meta property="og:type" content="website"><meta property="og:locale" content="pt_BR"><meta property="og:title" content="${title}"><meta property="og:description" content="${description}">
<script type="application/ld+json">${JSON.stringify(data)}</script>
<link rel="icon" type="image/svg+xml" href="/favicon.svg"><link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><link rel="stylesheet" href="/style.css"><script src="/ui.js" defer></script></head>
<body><a class="skip" href="#conteudo">Ir para o conteúdo</a><header class="header">${brand}
<button class="menu-toggle" aria-expanded="false" aria-controls="nav">Menu</button>
<nav id="nav" aria-label="Navegação principal"><a href="/#sobre">Sobre</a><a href="/#servicos">Serviços</a><a href="/#metodo">Método</a><a href="/#projetos">Projetos</a><a class="nav-contact" href="#contato">Contato</a></nav></header>
${body}${path==="/orcamento"?contact.replace('<a class="button button-light" href="/orcamento">Solicitar orçamento</a>',""):contact}</main><footer class="footer"><div class="frame footer-inner"><div class="footer-identity">${brand}<p>Porto Ferreira · São Paulo</p></div><nav class="footer-nav" aria-label="Navegação do rodapé"><a href="/#sobre">Sobre</a><a href="/#metodo">Método</a><a href="/portfolio">Portfólio completo</a><a href="/#servicos">Serviços</a></nav><div class="footer-office"><a data-contact="instagram-footer" href="${instagram}">@arquitetanayaraleal</a><a href="/area">Área do escritório ↗</a></div><div class="footer-bottom"><small>© ${new Date().getFullYear()} Nayara Leal Arquitetura e Interiores</small><div><a href="/privacidade">Privacidade</a><a href="/termos">Termos de uso</a></div></div></div></footer></body></html>`);
}
function img(f,i,grid=false) {
  return `<img width="${f.width}" height="${f.height}" src="${f.src}" srcset="${f.width>f.smallWidth?`${f.small} ${f.smallWidth}w, `:""}${f.src} ${f.width}w" sizes="${grid?"(max-width:640px) 95vw, (max-width:1000px) 45vw, 29vw":"(max-width:640px) 95vw, 82vw"}" alt="${f.alt}" loading="${i ? "lazy":"eager"}" decoding="async">`;
}
const publicCategory = value => ["residencial","comercial","interiores"].includes(value.toLowerCase()) ? value.toLowerCase() : "outros";
function grid(items) {
  return '<div class="project-grid">' + items.map((p,i)=>`<a class="project" data-category="${publicCategory(p.category)}" href="/portfolio/${p.slug}"><figure>${img(p.photos[0],i,true)}<figcaption><span>${p.category}</span>${p.title}</figcaption></figure></a>`).join("") + "</div>" +
    '<p class="project-empty" role="status"'+(items.length?' hidden':'')+'>O portfólio está em preparação. Conheça o trabalho da Nayara pelo Instagram.</p>';
}
const filters='<div class="portfolio-filters" role="group" aria-label="Filtrar projetos por categoria" hidden>'+[["todos","Todos"],["residencial","Residencial"],["comercial","Comercial"],["interiores","Interiores"],["outros","Outros"]].map(([key,label])=>`<button type="button" data-filter="${key}" aria-pressed="${key==="todos"}">${label}</button>`).join("")+'</div><p class="filter-status" role="status" hidden></p>';
const desc = "Arquitetura e interiores em Porto Ferreira, SP, com Nayara Leal. Projetos residenciais e comerciais, consultoria, marcenaria e detalhamento.";
const home = await read("free/home.html");
const place = await read("free/place.html");
for (const file of ["area.html","area.js"]) await copyFile("free/"+file,output+"/"+file);
await save("_routes.json",JSON.stringify({version:1,include:["/api/*"],exclude:[]}));
const featured = `<section class="portfolio frame" id="projetos" tabindex="-1"><div class="portfolio-heading"><h2>Projetos selecionados</h2></div>${grid(projects.slice(0,3))}<a class="portfolio-link" href="/portfolio">Ver portfólio ↗</a></section>`;
if (!home.includes("<!-- featured-portfolio -->")) throw Error("Posição do portfólio ausente.");
await page("/","Nayara Leal | Arquitetura e Interiores",desc, home.replace('class="slides"','class="slides" data-photos="'+escape(JSON.stringify(projects.slice(0,3).map(p=>[p.photos[0].src,p.photos[0].alt])))+'"').replace("<!-- featured-portfolio -->",featured)+place);
const start = '<main id="conteudo"><section class="frame portfolio-page">';
await page("/portfolio","Portfólio | Nayara Leal",desc,start+'<h1>Portfólio</h1>'+filters+grid(projects)+'</section>');
await page("/projeto","Projeto | Nayara Leal",desc,start+`<a href="/portfolio">← Portfólio</a>
<article id="public-project" class="portfolio-detail"><p class="label" id="public-category"></p><h1 id="public-title">Projeto</h1><p id="public-status" role="status">Carregando projeto…</p>
<p class="portfolio-description" id="public-description"></p><div id="public-gallery"></div><a id="public-quote" class="portfolio-link" href="/orcamento" hidden>Solicitar orçamento de um projeto semelhante</a></article>
<dialog aria-label="Fotografias"><button class="close" type="button">Fechar</button><img alt=""><div><button class="prev" type="button">Anterior</button><span aria-live="polite"></span><button class="next" type="button">Próxima</button></div></dialog></section>`);
await page("/orcamento","Solicitar orçamento | Nayara Leal",desc,start+`<div class="quote-page"><h1>Vamos conversar sobre seu projeto.</h1><p>Conte o que deseja construir ou transformar. Entraremos em contato pelos dados informados.</p>
<p id="quote-status" role="status">Verificando disponibilidade do formulário…</p>
<form id="quote-form" method="post" hidden>
<div class="quote-fields">
<label>Seu nome<input name="name" maxlength="110" autocomplete="name" required></label>
<label>Telefone<input name="phone" type="tel" maxlength="30" autocomplete="tel"></label>
<label>E-mail<input name="email" type="email" maxlength="254" autocomplete="email"></label>
<label>Cidade<input name="city" maxlength="100" autocomplete="address-level2"></label>
<label>Tipo de projeto<input name="project" maxlength="150" required placeholder="Residencial, comercial ou interiores"></label>
</div><label>Conte um pouco sobre o projeto<textarea name="message" rows="5" minlength="10" maxlength="800" required></textarea></label>
<label hidden>Website<input name="website" tabindex="-1" autocomplete="off"></label>
<label class="quote-consent"><input name="consent" type="checkbox" required> Autorizo o uso dos dados para responder à minha solicitação. Consulte a <a href="/privacidade">política de privacidade</a>.</label>
<div id="quote-challenge"></div><button class="button" type="submit">Enviar solicitação</button></form></div></section>`);
await mkdir(output + "/portfolio");
for (const [i,p] of projects.entries()) {
  const next = projects[(i+1)%projects.length];
  await page("/portfolio/"+p.slug,p.title+" | Nayara Leal",p.description,start+`<a href="/portfolio">← Portfólio</a>
  <article class="portfolio-detail"><p class="label">${p.category}</p><h1>${p.title}</h1><p class="portfolio-description">${p.description}</p>
  ${p.photos.map((f,n)=>`<a class="zoom" href="${f.src}" aria-label="Ampliar foto · ${f.alt}">${img(f,n)}</a>`).join("")}
  <a class="portfolio-link" href="/orcamento?projeto=${encodeURIComponent(p.title)}">Solicitar orçamento de um projeto semelhante</a>
  ${projects.length>1 ? `<a href="/portfolio/${next.slug}">Próximo projeto · ${next.title} →</a>`:""}</article>
  <dialog aria-label="Fotografias"><button class="close">Fechar</button><img alt=""><div><button class="prev">Anterior</button><span aria-live="polite"></span><button class="next">Próxima</button></div></dialog></section>`,p.photos[0].src);
}
await page("/privacidade","Privacidade | Nayara Leal","Como tratamos os dados de navegação e de contato.",start+`<article class="portfolio-detail"><h1>Privacidade</h1>
<h2>Visitas ao site</h2><p>O site de Nayara Leal apresenta serviços e projetos de arquitetura. Você pode navegar sem cadastro. A hospedagem da Cloudflare pode processar dados técnicos como endereço IP, navegador, horário e página solicitada para entregar o conteúdo e proteger o serviço. Consulte a <a href="https://www.cloudflare.com/privacypolicy/">política da Cloudflare</a>.</p>
<h2>Contato e dados pessoais</h2><p>Somamos páginas vistas, visitas estimadas e cliques no WhatsApp, Instagram e Google Maps por dia. A aba guarda apenas o horário da última página durante a sessão. Esses contadores não registram nome, telefone, IP ou identificador de visitante. O painel usa um cookie de sessão para a administração. Não recebemos o conteúdo das conversas pelos contadores. Os links de contato abrem serviços externos, sujeitos às políticas do WhatsApp e do Instagram. Se você enviar uma mensagem ou solicitar orçamento pelo formulário, a Nayara usa os dados fornecidos para responder e tratar do seu projeto. O formulário registra nome, contato, cidade, tipo de projeto e mensagem no CRM de acesso restrito. Você pode solicitar acesso, correção ou exclusão pelos canais de contato. O Turnstile pode verificar o envio para reduzir spam. Evite enviar documentos pessoais no primeiro contato.</p>
<h2>Área do escritório</h2><p>A equipe usa o Turnstile da Cloudflare para verificar acessos e o Resend para enviar convites, recuperação e alertas. O histórico restrito registra ações, horários, contas e tentativas recusadas. Registros com mais de 90 dias são removidos no próximo login bem-sucedido.</p>
<p>Para perguntar sobre seus dados, pedir acesso, correção ou exclusão, ou solicitar a revisão de uma imagem publicada, use os canais de contato abaixo.</p></article></section>`);
await page("/termos","Termos de uso | Nayara Leal","Informações sobre o portfólio e as solicitações de orçamento.",start+`<article class="portfolio-detail"><h1>Termos de uso</h1>
<p>O portfólio apresenta referências de arquitetura e interiores. As imagens podem incluir representações digitais e não substituem um projeto técnico para execução de obra.</p>
<p>Para reutilizar fotos, imagens ou desenhos, consulte a autorização dos respectivos titulares. Para informar uma atribuição incorreta, entre em contato com a Nayara.</p>
<p>Uma solicitação de orçamento inicia uma conversa. Escopo, prazos e valores são combinados em proposta específica.</p></article></section>`);
await page("/404","Página não encontrada | Nayara Leal",desc,start+'<h1>Página não encontrada</h1><a href="/">Voltar ao início</a></section>');
await save("robots.txt",routes.length ? "User-agent: *\nAllow: /\nSitemap: "+origin+"/sitemap.xml\n":"User-agent: *\nDisallow: /\n");
if(routes.length) await save("sitemap.xml",'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+routes.map(url=>"<url><loc>"+url+"</loc></url>").join("")+"</urlset>");
await save("_headers",`/*
${routes.length ? "" : "  X-Robots-Tag: noindex, nofollow\n"}  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Content-Security-Policy: default-src 'self'; script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'
  Permissions-Policy: camera=(), microphone=(), geolocation=()
`);
console.log(output,projects.length,"projetos",phone ? "WhatsApp ativo" : "sem WhatsApp");
