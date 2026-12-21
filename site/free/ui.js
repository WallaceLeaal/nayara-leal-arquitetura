const toggle = document.querySelector(".menu-toggle");
const nav = document.querySelector("#nav");
function menu(open) {
  toggle.setAttribute("aria-expanded", String(open));
  nav.dataset.open = String(open);
}
toggle.onclick = () => menu(nav.dataset.open !== "true");
nav.onclick = () => menu(false);
document.addEventListener("keydown", e => {
  if (e.key === "Escape" && nav.dataset.open === "true") {
    menu(false);
    toggle.focus();
  }
});
function wireGallery(dialog,photos) {
  if(!dialog?.showModal||!photos.length)return;
  let index = 0;
  const show = n => {
    index = (n + photos.length) % photos.length;
    const image = dialog.querySelector("img");
    image.src = photos[index].href;
    image.alt = photos[index].querySelector("img").alt;
    dialog.querySelector("span").textContent = (index + 1) + " / " + photos.length;
  };
  photos.forEach((a,i) => {
    a.onclick = event => {
      event.preventDefault();
      show(i);
      dialog.showModal();
    };
  });
  dialog.querySelector(".close").onclick = () => dialog.close();
  dialog.querySelector(".next").onclick = () => show(index+1);
  dialog.querySelector(".prev").onclick = () => show(index-1);
  dialog.querySelector("div").hidden = photos.length < 2;
  dialog.onkeydown = e => {
    if (e.key === "ArrowRight") show(index+1);
    if (e.key === "ArrowLeft") show(index-1);
  };
}
wireGallery(document.querySelector("dialog"),[...document.querySelectorAll(".zoom")]);

let setHeroHighlights=()=>{},setDefaultBanner=()=>{};
const slides=document.querySelector(".slides");
if(slides){
  const photo=document.querySelector(".hero-image img");
  const source=document.querySelector(".hero-image source");
  const mobile=source.srcset;
  let choices=[[photo.src,photo.alt,mobile],...JSON.parse(slides.dataset.photos)];
  let i=0,hasHighlights=false;
  function step(d){
    i=(i+d+choices.length)%choices.length;
    source.srcset=choices[i][2]||choices[i][0];
    photo.src=choices[i][0];
    photo.alt=choices[i][1];
    slides.querySelector("span").textContent=String(i+1).padStart(2,"0")+" / "+String(choices.length).padStart(2,"0");
    if(d && !matchMedia("(prefers-reduced-motion: reduce)").matches) photo.animate([{opacity:.55},{opacity:1}],{duration:500});
  }
  slides.hidden=choices.length<2;
  slides.firstElementChild.onclick=()=>step(-1);
  slides.lastElementChild.onclick=()=>step(1);
  step(0);
  setHeroHighlights=hero=>{
    if(!Array.isArray(hero)||!hero.length)return;
    hasHighlights=true;
    choices=hero.map(h=>["/api/foto/"+h.photo,h.alt,"/api/foto/"+h.photo+"?mini=1"]);
    i=0;slides.hidden=choices.length<2;step(0);
  };
  setDefaultBanner=media=>{
    if(hasHighlights)return;
    choices=[["/api/site-imagem/banner",media.alt]];i=0;slides.hidden=true;step(0);
  };
}
if(!matchMedia("(prefers-reduced-motion: reduce)").matches && "IntersectionObserver" in window){
  const observer=new IntersectionObserver(entries=>entries.forEach(e=>{
    if(!e.isIntersecting) return;
    observer.unobserve(e.target);
    e.target.animate([{opacity:.15,transform:"translateY(20px)"},{opacity:1,transform:"none"}],{duration:620,easing:"ease-out"});
  }));
  document.querySelectorAll(".portrait,.service-list>div,.steps li,.project,.location,.solar svg").forEach(el=>observer.observe(el));
  const methodPath=document.querySelector(".method-diagram path");
  if(methodPath && typeof methodPath.animate==="function"){
    const trace=new IntersectionObserver(entries=>{
      if(!entries.some(e=>e.isIntersecting))return;
      trace.disconnect();
      if(!methodPath.getBoundingClientRect().width)return;
      const length=methodPath.getTotalLength();
      methodPath.animate([{strokeDasharray:String(length),strokeDashoffset:String(length)},{strokeDasharray:String(length),strokeDashoffset:"0"}],{duration:1250,easing:"ease-in-out"});
    },{threshold:.15});
    trace.observe(methodPath.closest(".method-diagram"));
  }
}
const angle=document.querySelector("#angle");
if(angle){
  const display=n=>document.querySelector("#depth").textContent=n.toFixed(2).replace(".",",")+" m";
  angle.oninput=()=>{
    const a=Number(angle.value)*Math.PI/180;
    const end=235+107/Math.tan(a);
    const x=235-130*Math.cos(a),y=145-130*Math.sin(a);
    document.querySelector("#sun").setAttribute("cx",x);
    document.querySelector("#sun").setAttribute("cy",y);
    document.querySelector("#degrees").textContent=angle.value+"°";
    document.querySelector("#shadow").setAttribute("d","M235 145V252H"+end+"Z");
    document.querySelector("#ray").setAttribute("d","M"+x+" "+y+"L"+end+" 252");
    document.querySelector(".solar svg").setAttribute("viewBox","0 -5 "+Math.max(490,end+10)+" 305");
    display(2.7/Math.tan(a));
  };
  angle.onchange=async()=>{
    const value=angle.value;
    try {
      const res=await fetch("/api/sombra?angulo="+value);
      const result=await res.json();
      if(res.ok && value===angle.value) display(result.metros);
    } catch { /* Cálculo local permanece disponível. */ }
  };
  angle.oninput();
}
function count(kind){
  fetch("/api/evento?tipo="+kind,{method:"POST",keepalive:true,credentials:"omit",referrerPolicy:"no-referrer"}).catch(()=>{});
}
if(navigator.doNotTrack!=="1" && !navigator.globalPrivacyControl){
  count("pagina");
  try {
    const now=Date.now();
    if(now-Number(sessionStorage.getItem("ultima"))>1800000) count("visita");
    sessionStorage.setItem("ultima",String(now));
  } catch { /* Navegação sem armazenamento */ }
  document.addEventListener("click",event=>{
    const a=event.target.closest("a");
    if(!a) return;
    const kind={"wa.me":"whatsapp","www.instagram.com":"instagram","www.google.com":"mapa"}[a.hostname];
    if(kind) count(kind);
  });
}
function element(tag,value){
  const el=document.createElement(tag);
  el.textContent=value;
  return el;
}
const categoryLabels=new Map([["residencial","Residencial"],["comercial","Comercial"],["interiores","Interiores"],["outros","Outros"]]);
const filterGroup=document.querySelector(".portfolio-filters");
let activeCategory="todos";
function updateProjectFilter(){
  const grid=document.querySelector(".project-grid");
  if(!grid) return;
  const projects=[...grid.querySelectorAll(".project")];
  const empty=grid.nextElementSibling;
  if(empty?.classList.contains("project-empty")) empty.hidden=projects.length>0 || !!filterGroup;
  if(!filterGroup)return;
  let visible=0;
  for(const item of projects){
    item.hidden=activeCategory!=="todos" && (item.dataset.category||"outros")!==activeCategory;
    if(!item.hidden)visible++;
  }
  const status=document.querySelector(".filter-status");
  status.hidden=false;
  status.textContent=visible ? visible+(visible===1?" projeto":" projetos") : activeCategory==="todos" ? "O portfólio está em preparação." : "Nenhum projeto nesta categoria.";
}
if(filterGroup){
  filterGroup.hidden=false;
  for(const button of filterGroup.querySelectorAll("button")){
    button.onclick=()=>{
      activeCategory=button.dataset.filter;
      for(const choice of filterGroup.querySelectorAll("button")) choice.setAttribute("aria-pressed",String(button===choice));
      updateProjectFilter();
    };
  }
  updateProjectFilter();
}
async function catalogue(){
  const grid=document.querySelector(".project-grid"),partners=document.querySelector("#partners");
  if(!grid && !partners) return;
  const response=await fetch("/api/acervo",{credentials:"omit"});
  if(!response.ok) return;
  const {entries,photos,hero}=await response.json();
  setHeroHighlights(hero);
  for(const item of entries){
    const box=document.createElement("article");
    box.append(element("h3",item.title),element("p",item.detail));
    if(item.link && item.link.startsWith("https://")){
      const a=element("a","Conhecer ↗");
      a.href=item.link;
      box.append(a);
    }
    if(item.kind==="parceiro" && partners){
      partners.hidden=false;
      partners.querySelector("div").append(box);
    } else if(item.kind==="projeto" && grid){
      if(document.querySelector("#projetos") && item.featured===0)continue;
      const gallery=photos.filter(f=>f.entry===item.id);
      if(!gallery.length) continue;
      const trigger=document.createElement("a");
      trigger.href="/projeto?id="+encodeURIComponent(item.id);
      const category=categoryLabels.has(item.category)?item.category:"outros";
      trigger.dataset.category=category;
      const caption=document.createElement("span");caption.className="remote-caption";
      const label=element("span",categoryLabels.get(category));label.className="remote-category";
      caption.append(label,element("span",item.title));
      const cover=new Image();
      cover.alt=gallery[0].alt;
      cover.src="/api/foto/"+gallery[0].id+"?mini=1";
      cover.decoding="async";
      cover.loading="lazy";
      trigger.append(cover,caption);
      trigger.className="project remote";
      grid.prepend(trigger);

    }
  }
  updateProjectFilter();
}
catalogue().catch(()=>{});
async function siteContent(){
  const response=await fetch("/api/site-conteudo",{credentials:"omit"});
  if(!response.ok)return;
  const {content,media}=await response.json();
  const selectors={headline:"#hero-title",intro:".hero-content>p",about1:".about-copy>p:not(.label):nth-of-type(2)",about2:".about-copy>p:not(.label):nth-of-type(3)",quote:".about-copy blockquote"};
  for(let i=1;i<=4;i++){
    selectors["service"+i+"title"]=".service-list>div:nth-child("+i+") dt";
    selectors["service"+i+"text"]=".service-list>div:nth-child("+i+") dd";
  }
  for(const [key,selector] of Object.entries(selectors)){
    const el=document.querySelector(selector);
    if(!el||!content[key])continue;
    // Preserve the approved two-line composition only for the original title.
    // Custom CMS copy stays editable and uses natural wrapping.
    if(key==="headline" && el.classList.contains("hero-title-composed")){
      if(content[key].trim().replace(/\s+/g," ")===el.textContent.trim().replace(/\s+/g," "))continue;
      el.classList.remove("hero-title-composed");
    }
    el.textContent=content[key];
  }
  if(content.whatsapp)for(const a of document.querySelectorAll('[data-contact="whatsapp"]')){
    a.href="https://wa.me/"+content.whatsapp+"?text="+encodeURIComponent("Olá, Nayara! Gostaria de conversar sobre um projeto.");a.hidden=false;
  }
  if(content.instagram)for(const a of document.querySelectorAll('[data-contact^="instagram"]')){
    a.href="https://www.instagram.com/"+encodeURIComponent(content.instagram)+"/";
    if(a.dataset.contact==="instagram-footer")a.textContent="@"+content.instagram;
  }
  if(content.email)for(const a of document.querySelectorAll('[data-contact="email"]')){
    a.href="mailto:"+encodeURIComponent(content.email).replace("%40","@");a.hidden=false;
  }
  for(const m of media){
    if(m.slot==="banner")setDefaultBanner(m);
    if(m.slot==="portrait"){
      const img=document.querySelector(".portrait img");if(img){img.src="/api/site-imagem/portrait";img.alt=m.alt;}
    }
    if(m.slot==="logo")for(const brand of document.querySelectorAll(".brand")){
      const logo=new Image();logo.src="/api/site-imagem/logo";logo.alt="Nayara Leal Arquitetura e Interiores";logo.className="site-logo";
      logo.onload=()=>brand.replaceChildren(logo);
    }
  }
}
siteContent().catch(()=>{});

async function publicProject(){
  const root=document.querySelector("#public-project");
  if(!root)return;
  const status=document.querySelector("#public-status");
  try{
    const id=new URLSearchParams(location.search).get("id")||"";
    if(!/^[1-9]\d*$/.test(id))throw Error("Projeto indisponível.");
    const response=await fetch("/api/projeto/"+id,{credentials:"omit"});
    if(!response.ok)throw Error("Projeto indisponível.");
    const {project,photos}=await response.json();
    document.title=project.title+" | Nayara Leal";
    document.querySelector("#public-title").textContent=project.title;
    document.querySelector("#public-category").textContent=categoryLabels.get(project.category)||"Outros";
    document.querySelector("#public-description").textContent=project.detail;
    const quote=document.querySelector("#public-quote");
    quote.href="/orcamento?projeto="+encodeURIComponent(project.title);quote.hidden=false;
    const gallery=document.querySelector("#public-gallery");
    for(const [i,f] of photos.entries()){
      const a=document.createElement("a");a.className="zoom";a.href="/api/foto/"+f.id;a.setAttribute("aria-label","Ampliar foto: "+f.alt);
      const img=new Image();img.src=a.href+(i?"?mini=1":"");img.alt=f.alt;img.loading=i?"lazy":"eager";img.decoding="async";
      a.append(img);gallery.append(a);
    }
    wireGallery(document.querySelector("dialog"),[...gallery.querySelectorAll(".zoom")]);
    status.textContent=photos.length?"":"Nenhuma foto disponível.";
  }catch{status.textContent="Este projeto não está disponível. Consulte nosso portfólio."}
}
publicProject();

async function quoteForm(){
  const form=document.querySelector("#quote-form");
  if(!form)return;
  const status=document.querySelector("#quote-status");
  const setStatus=value=>status.textContent=value;
  let widget;
  try{
    const response=await fetch("/api/orcamento",{credentials:"omit"});if(!response.ok)throw Error();
    const settings=await response.json();if(!settings.ready)throw Error();
    if(settings.siteKey){
      await new Promise((resolve,reject)=>{
        const script=document.createElement("script");script.src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        script.onload=()=>window.turnstile.ready(resolve);script.onerror=reject;document.head.append(script);
      });
      widget=window.turnstile.render("#quote-challenge",{sitekey:settings.siteKey,action:"orcamento"});
    }
    form.elements.project.value=(new URLSearchParams(location.search).get("projeto")||"").slice(0,150);
    form.hidden=false;setStatus("");
  }catch{setStatus("Formulário indisponível no momento. Entre em contato pelo WhatsApp ou Instagram.");return}
  form.onsubmit=async event=>{
    event.preventDefault();
    const submit=form.querySelector("button");submit.disabled=true;
    try{
      const body=Object.fromEntries(new FormData(form));body.consent=form.elements.consent.checked;
      const headers={"Content-Type":"application/json"};
      if(widget!==undefined){const token=window.turnstile.getResponse(widget);if(!token)throw Error("Conclua a verificação de segurança.");headers["X-Turnstile"]=token}
      const response=await fetch("/api/orcamento",{method:"POST",credentials:"omit",headers,body:JSON.stringify(body)});
      const result=await response.json();
      if(!response.ok)throw Error(result.error||"Não foi possível enviar.");
      form.reset();form.hidden=true;setStatus("Solicitação recebida. Obrigada! O escritório poderá entrar em contato pelos dados informados.");
    }catch(error){setStatus(error.message||"Não foi possível enviar. Tente novamente.")}
    finally{if(widget!==undefined)window.turnstile.reset(widget);submit.disabled=false}
  };
}
quoteForm();

