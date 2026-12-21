const $=id=>document.getElementById(id);
let data, selected, recoveryEnabled = false;
let view="overview", pending=[], busy=false;
let crmContacts=null, crmId=null, crmEpoch=0;
let bellEpoch=0,bellState=null;
let reportEpoch=0,reportData=null;
let proposalEpoch=0,proposalItems=[],proposalId=null,proposalLoaded=false,proposalDirty=false;
let agendaEpoch=0,agendaItems=[],agendaDay="",agendaId=null,agendaLoaded=false;
let cmsEpoch=0,cmsDirty=false;
let inviting=false, mfa=false, sealed="", siteKey="", widget;
function clearEnrollment(){
  sealed="";
  $("setup-key").textContent="";
  $("enroll").hidden=true;
  $("reset").elements.otp.required=false;
}
function renderCheck(){
  if(!siteKey || !window.turnstile) return;
  if(widget!==undefined) window.turnstile.remove(widget);
  widget=undefined;
  const login=!$("login").hidden;
  if(!login && $("recover").hidden) return;
  widget=window.turnstile.render(login?"#login-check":"#recover-check",{
    sitekey:siteKey,action:login?"login":"recuperar-senha",size:"flexible",
    "response-field":false
  });
}
function configureCheck(key){
  siteKey=key;
  if(!key) return;
  if(window.turnstile) return renderCheck();
  if($("turnstile-script")) return;
  const script=document.createElement("script");
  script.id="turnstile-script";
  script.src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
  script.onload=renderCheck;
  script.onerror=()=>{$("notice").textContent="Verificação indisponível. Recarregue a página."};
  document.head.append(script);
}

function readResetToken() {
  inviting=location.hash.startsWith("#convite=");
  const prefix = inviting ? "#convite=" : "#redefinir=";
  if (!location.hash.startsWith(prefix)) return null;
  const value = location.hash.slice(prefix.length);
  history.replaceState(null, "", location.pathname);
  return value;
}
let resetToken = readResetToken();
async function openReset() {
  signedOut();
  if ((!inviting && !recoveryEnabled) || !/^[0-9a-f]{64}$/.test(resetToken)) {
    accessMode("login","Link inválido ou indisponível. Solicite um novo link.");
  } else {
    accessMode("reset");
    if(!mfa) return;
    const current=resetToken;
    const button=$("reset").querySelector("button");
    button.disabled=true;
    try {
      const info=await request("autenticador",{token:current,invite:inviting});
      if(current!==resetToken) return;
      if(!info.registered){
        sealed=info.sealed;
        $("setup-key").textContent=info.secret;
        $("enroll").hidden=false;
        $("reset").elements.otp.required=true;
      }
      button.disabled=false;
    } catch(error){if(current===resetToken) accessMode("login",error.message)}
  }
}
window.addEventListener("hashchange",()=>{
  resetToken = readResetToken();
  if (resetToken !== null) openReset();
});

function accessMode(mode, message = "") {
  const titles = {login:"Área da Nayara",recover:"Recuperar senha",reset:inviting?"Ativar meu acesso":"Nova senha"};
  $("rules").textContent=inviting?"Crie uma senha de 14 a 128 caracteres para sua conta.":"Use de 14 a 128 caracteres. Ao salvar, você sairá de todos os dispositivos.";
  $("reset").querySelector("button").textContent=inviting?"Ativar minha conta":"Salvar nova senha";
  clearEnrollment();
  if (mode !== "reset") resetToken = null;
  for (const id of Object.keys(titles)) {
    $(id).hidden = id !== mode;
    if (id !== mode) $(id).reset();
  }
  $("forgot").hidden = !recoveryEnabled || mode !== "login";
  $("back-login").hidden = mode === "login";
  $("notice").textContent = message;
  $("access-title").textContent = titles[mode];
  $("access-title").focus();
  if(mode==="reset") renderCheck();
  else configureCheck(siteKey);
}
$("forgot").onclick = () => {
  const email = $("login").elements.email.value;
  accessMode("recover");
  $("recover").elements.address.value = email;
  $("recover").elements.address.focus();
};
$("back-login").onclick = () => accessMode("login");
$("recover").onsubmit = run(async () => {
  await request("recuperar-senha",{email:$("recover").elements.address.value});
  accessMode("login","Se o e-mail estiver cadastrado, você receberá um link válido por 15 minutos. Confira também o spam.");
});
$("reset").onsubmit = run(async () => {
  const fields = $("reset").elements;
  const password = fields.newPassword.value;
  if (password !== fields.repeatPassword.value) {
    fields.repeatPassword.focus();
    throw Error("As senhas não coincidem.");
  }
  await request(inviting?"aceitar-convite":"redefinir-senha",{token:resetToken,password,sealed,otp:fields.otp.value});
  const reminder=sealed?" Aguarde o próximo código do aplicativo para entrar.":"";
  accessMode("login",(inviting?"Acesso ativado. Entre com o e-mail convidado e sua senha.":"Senha alterada. Entre com sua nova senha.")+reminder);
  $("login").elements.email.focus();
});
window.addEventListener("pagehide",()=>{
  resetToken = null;
  clearEnrollment();
  signedOut();
  for (const form of ["login","recover","reset"]) $(form).reset();
});
function text(tag,value) {
  const node=document.createElement(tag);
  node.textContent=value;
  return node;
}
let idleTimer;
function signedOut() {
  clearTimeout(idleTimer);
  $("access").hidden=false;
  $("login").reset();
  $("office").hidden=true;
  data=null;
  cmsEpoch++;cmsDirty=false;$("cms-form").reset();$("customize").hidden=true;
  for(const form of document.querySelectorAll(".cms-media-form")){form.reset();form.querySelector("[data-preview]").replaceChildren();form.querySelector("[data-preview]").hidden=true;}
  crmContacts=null;crmId=null;crmEpoch++;
  $("lead-notifications").hidden=true;bellEpoch++;bellState=null;closeBell();renderBell();
  clearOperations();clearManagement();
  reportEpoch++;reportData=null;$("report-document").hidden=true;$("reports").hidden=true;for(const k of ["report-finance-kpis","report-operation-kpis","report-details"])$(k).replaceChildren();document.body.classList.remove("print-report");
  proposalEpoch++;proposalItems=[];proposalId=null;proposalLoaded=false;proposalDirty=false;$("proposal-form").reset();$("proposal-list").replaceChildren();$("proposal-services").replaceChildren();$("proposal-document").replaceChildren();$("proposal-preview-panel").hidden=true;$("proposals").hidden=true;document.body.classList.remove("print-proposal");
  agendaEpoch++;agendaItems=[];agendaDay="";agendaId=null;agendaLoaded=false;$("agenda-form").reset();$("agenda-list").replaceChildren();$("agenda-grid").replaceChildren();$("agenda").hidden=true;
  for(const id of ["crm-list","crm-history","crm-numbers","crm-funnel"])$(id).replaceChildren();
  $("crm-form").reset();$("crm-note-form").reset();$("crm-search").value="";$("crm-filter").value="";$("crm-source-filter").value="";$("crm-history-panel").hidden=true;
  selected=null;
  view="overview";
  pending=[];
  $("pending-photos").replaceChildren();
  $("project-numbers").replaceChildren();
  $("recent-projects").replaceChildren();
  const chart=$("audience-chart");chart.getContext("2d").clearRect(0,0,chart.width,chart.height);
  $("team").open=false;
  $("team").hidden=true;
  $("identity").textContent="";
  $("invite").reset();
  $("entry").reset();
  $("presentation-form").reset();$("presentation").hidden=true;$("presentation-preview").replaceChildren();$("presentation-preview").hidden=true;
  $("upload").reset();
  for(const id of ["numbers","daily","items","pictures","members","events"]) $(id).replaceChildren();
}
async function request(route,body) {
  const options=body ? {method:"POST",body:body instanceof Blob?body:JSON.stringify(body)}:{};
  const challenge=siteKey && ["login","recuperar-senha"].includes(route);
  if(challenge){
    const ticket=widget!==undefined && window.turnstile?.getResponse(widget);
    if(!ticket) throw Error("Conclua a verificação de segurança antes de continuar.");
    options.headers={"X-Turnstile":ticket};
  }
  let response;
  try {response=await fetch("/api/"+route,options)}
  finally {if(challenge && widget!==undefined) window.turnstile.reset(widget)}
  if(response.status===401 && route!=="login") signedOut();
  const value=await response.json();
  if(!response.ok) throw Error(value.error);
  return value;
}
function run(fn) {
  return async event=>{
    event?.preventDefault();
    $("notice").textContent="";
    const button=event?.submitter || event?.currentTarget;
    if(button) button.disabled=true;
    try {await fn()} catch(err) {$("notice").textContent=err.message}
    finally {if(button) button.disabled=false}
  };
}
const labels={visita:"Visitas",pagina:"Páginas vistas",whatsapp:"WhatsApp",instagram:"Instagram",mapa:"Mapa"};
const format=n=>Number(n).toLocaleString("pt-BR");
function metrics(){
  const today=Date.now()-10800000;
  const days=Array.from({length:Number($("days").value)},(_,i)=>{
    const date=new Date(today-86400000*(Number($("days").value)-1-i)).toISOString().slice(0,10);
    return {date,...Object.fromEntries(Object.keys(labels).map(k=>[k,data.stats.filter(x=>x.day===date&&x.kind===k).reduce((n,r)=>n+r.n,0)]))};
  });
  $("numbers").replaceChildren();
  for(const [key,label] of Object.entries(labels)){
    const card=text("div",label);
    card.append(text("strong",format(days.reduce((n,d)=>n+d[key],0))));
    $("numbers").append(card);
  }
  const table=document.createElement("table"), head=document.createElement("tr");
  for(const value of ["Data",...Object.values(labels)]){const cell=text("th",value);cell.scope="col";head.append(cell)}
  const thead=document.createElement("thead"),tbody=document.createElement("tbody");thead.append(head);
  for(const day of [...days].reverse()){
    const row=document.createElement("tr");
    row.append(text("td",day.date.split("-").reverse().join("/")));
    for(const key of Object.keys(labels)) row.append(text("td",format(day[key])));
    tbody.append(row);
  }
  table.append(thead,tbody);$("daily").replaceChildren(table);
  drawChart(days);
}
function drawChart(days){
  const canvas=$("audience-chart");
  if(!canvas.clientWidth) return;
  const width=canvas.clientWidth,height=canvas.clientHeight, ratio=Math.min(devicePixelRatio||1,2);
  canvas.width=width*ratio;canvas.height=height*ratio;
  const c=canvas.getContext("2d");c.scale(ratio,ratio);
  const max=Math.max(1,...days.flatMap(d=>[d.visita,d.pagina]));
  $("chart-empty").hidden=days.some(d=>d.visita||d.pagina);
  const x=i=>48+(width-65)*(days.length===1?.5:i/(days.length-1)), y=n=>height-30-(height-46)*n/max;
  c.font="11px system-ui";c.textAlign="right";c.fillStyle="#52665a";c.strokeStyle="#dfe4dc";
  for(const n of [...new Set([0,Math.round(max/2),max])]){
    c.beginPath();c.moveTo(48,y(n));c.lineTo(width-14,y(n));c.stroke();c.fillText(format(n),42,y(n)+4);
  }
  c.textAlign="center";
  const step=Math.max(1,Math.ceil(days.length/(width<420?4:7)));
  for(let i=0;i<days.length;i+=step)c.fillText(days[i].date.slice(5).split("-").reverse().join("/"),x(i),height-9);
  for(const [key,color] of [["pagina","#b17a3a"],["visita","#285347"]]){
    c.strokeStyle=color;c.fillStyle=color;c.lineWidth=2.5;c.beginPath();
    days.forEach((d,i)=>i?c.lineTo(x(i),y(d[key])):c.moveTo(x(i),y(d[key])));c.stroke();
    days.forEach((d,i)=>{c.beginPath();c.arc(x(i),y(d[key]),2.4,0,Math.PI*2);c.fill()});
  }
}
new ResizeObserver(()=>{if(data&&!$("audience").hidden)metrics()}).observe($("audience-chart"));
function renderOverview(){
  const projects=data.entries.filter(e=>e.kind==="projeto");
  const cards=data.actor.role==="editor"?[["Rascunhos disponíveis",projects.length],["Fotos nos rascunhos",data.photos.length]]:
    [["Projetos",projects.length],["Publicados",projects.filter(e=>e.published).length],["Rascunhos",projects.filter(e=>!e.published).length],["Parceiros",data.entries.filter(e=>e.kind==="parceiro").length]];
  $("project-numbers").replaceChildren();
  for(const [label,n] of cards){const card=text("div",label);card.className="kpi";card.append(text("strong",format(n)));$("project-numbers").append(card)}
  $("welcome-name").textContent="Olá, "+data.actor.name;
  $("recent-projects").replaceChildren();
  if(!projects.length) $("recent-projects").append(text("p","Nenhum projeto cadastrado. Crie seu primeiro rascunho."));
  const tasks=$("project-tasks");tasks.replaceChildren();
  const drafts=projects.filter(e=>!e.published);
  const without=drafts.filter(e=>!data.photos.some(f=>f.entry===e.id));
  const withPhotos=drafts.filter(e=>data.photos.some(f=>f.entry===e.id));
  for(const [label,items] of [["Rascunhos sem fotos",without],["Rascunhos com fotos",withPhotos]]){
    const row=document.createElement("div");row.className="office-task";row.append(text("span",label),text("strong",format(items.length)));
    if(items.length){const b=text("button","Abrir");b.className="office-link";b.onclick=()=>{if(discardPending()){showView("projects",true);edit(items[0].id);renderItems()}};row.append(b)}
    tasks.append(row);
  }
  for(const p of projects.slice(0,5)){
    const row=document.createElement("div"),tag=text("span",p.published?"Publicado":"Rascunho");
    tag.className="office-tag";row.append(text("strong",p.title),tag);
    const button=text("button","Abrir");button.className="office-link";button.onclick=()=>{if(discardPending()){showView("projects",true);edit(p.id);renderItems()}};
    row.append(button);$("recent-projects").append(row);
  }
}
const viewTitles={overview:"Visão geral",crm:"CRM e clientes",proposals:"Propostas comerciais",agenda:"Agenda",works:"Obras e cronogramas",finance:"Fluxo de caixa",receivables:"Contas a receber",payables:"Contas a pagar",taxes:"Impostos",planning:"Planejamento",pricing:"Precificação",contracts:"Contratos",settings:"Configurações",reports:"Relatórios",projects:"Projetos",partners:"Parceiros",audience:"Audiência",customize:"Personalização do site",team:"Equipe e acessos"};
function discardPending(){return !busy&&(!pending.length||confirm("Descartar as fotos ainda não enviadas?"))&&(!cmsDirty||confirm("Descartar as alterações de texto não salvas?"))&&(!proposalDirty||confirm("Descartar as alterações da proposta não salvas?"))}
function showView(next,focus=false){
  if(!data||busy)return;
  if((next==="team"&&data.actor.role!=="owner")||(["partners","audience","crm","works","finance","customize","agenda","proposals","reports","receivables","payables","taxes","planning","pricing","contracts","settings"].includes(next)&&data.actor.role==="editor"))next="overview";
  if(view!==next){$("search-entries").value="";if(next==="crm"){crmSelect();$("crm-search").value="";$("crm-filter").value="";$("crm-source-filter").value=""}}
  if(view!==next){cmsEpoch++;cmsDirty=false;agendaEpoch++;proposalEpoch++;reportEpoch++;proposalDirty=false;$("proposal-preview-panel").hidden=true;}
  view=next;
  closeBell();
  $("reports").hidden=next!=="reports";
  if(next==="reports"){if(!$("report-month").value)$("report-month").value=crmDay().slice(0,7);loadReport().catch(error=>{$("notice").textContent=error.message});}
  $("proposals").hidden=next!=="proposals";
  if(next==="proposals")loadProposals().catch(error=>{$("notice").textContent=error.message});
  $("agenda").hidden=next!=="agenda";
  if(next==="agenda"){if(!agendaDay)agendaDay=crmDay();$("agenda-month").value=agendaDay.slice(0,7);loadAgenda().catch(error=>{$("notice").textContent=error.message});}
  $("customize").hidden=next!=="customize";
  if(next==="customize")loadCms().catch(error=>{$("notice").textContent=error.message});
  $("view-title").textContent=viewTitles[next];
  $("overview").hidden=next!=="overview";
  $("crm").hidden=next!=="crm";
  if(next==="crm")renderCrm();
  $("works").hidden=next!=="works";$("finance").hidden=!financeViews.includes(next);
  showManagement(next);
  if(next==="works"){selectWork(workId);renderWorks()}
  if(financeViews.includes(next)){selectFinance();renderFinance()}
  $("audience").hidden=data.actor.role==="editor"||!["overview","audience"].includes(next);
  $("content").hidden=!["projects","partners"].includes(next);
  $("team").hidden=next!=="team";if(next==="team")$("team").open=true;
  for(const button of document.querySelectorAll("[data-view]")){
    if(button.dataset.view===next)button.setAttribute("aria-current","page");else button.removeAttribute("aria-current");
  }
  if(!($("content").hidden)){edit();renderItems();}
  if(!$("audience").hidden)metrics();
  const activeNav=document.querySelector("[data-view][aria-current=page]");if(activeNav?.closest("details"))activeNav.closest("details").open=true;
  if(focus)$("view-title").focus();
}
for(const button of document.querySelectorAll("[data-view]"))button.onclick=()=>{if(discardPending()){pending=[];showView(button.dataset.view,true)}};
$("quick-new").onclick=()=>{if(discardPending()){showView("projects",true);$("entry").elements.title.focus()}};
$("all-projects").onclick=()=>{if(discardPending())showView("projects",true)};
$("search-entries").oninput=()=>renderItems();
function renderItems(){
  const kind=view==="partners"?"parceiro":"projeto";
  const search=$("search-entries").value.trim().toLocaleLowerCase("pt-BR");
  $("content-heading").textContent=view==="partners"?"Parceiros do escritório":"Projetos do portfólio";
  $("add").textContent=view==="partners"?"+ Novo parceiro":"+ Novo projeto";
  $("items").replaceChildren();
  for(const e of data.entries.filter(e=>e.kind===kind&&e.title.toLocaleLowerCase("pt-BR").includes(search))){
    const b=text("button",e.title);
    b.append(text("small",e.published?"Publicado":"Rascunho"));b.setAttribute("aria-pressed",String(selected?.id===e.id));
    b.onclick=()=>{if(discardPending()){edit(e.id);renderItems();$("entry").scrollIntoView({block:"nearest"})}};
    $("items").append(b);
  }
  if(!$("items").children.length)$("items").append(text("p",search?"Nenhum resultado.":"Nenhum cadastro nesta seção."));
}
function edit(id){
  selected=data.entries.find(e=>e.id===id);
  const form=$("entry");
  form.reset();
  pending=[];
  $("pending-photos").replaceChildren();
  $("upload").reset();
  form.elements.kind.value=view==="partners"?"parceiro":"projeto";
  for(const key of ["kind","title","detail","link"]) if(selected) form.elements[key].value=selected[key];
  form.elements.kind.disabled=true;
  const isProject=form.elements.kind.value==="projeto";
  $("project-category").hidden=!isProject;
  form.elements.category.disabled=!isProject;
  form.elements.category.value=selected?.category||"outros";
  $("save").textContent=selected?"Salvar alterações":"Salvar rascunho";
  $("media").hidden=(selected?.kind||form.elements.kind.value)!=="projeto";
  $("upload").hidden=!!selected?.published;
  $("publish").hidden=!selected || data.actor.role==="editor";
  $("delete-entry").hidden=!selected||!["owner","architect"].includes(data.actor.role);
  $("delete-entry").textContent=selected?.kind==="parceiro"?"Excluir parceiro":"Excluir projeto";
  $("publish").textContent=selected?.published?"Voltar a rascunho":"Publicar no site";
  $("pictures").replaceChildren();
  for(const f of data.photos.filter(f=>f.entry===id)){
    const img=new Image();
    img.src="/api/foto/"+f.id+"?mini=1";
    img.alt=f.alt;
    const card=document.createElement("div");card.className="photo-card";card.append(img,text("p",f.alt));$("pictures").append(card);
    if(!selected.published && data.actor.role!=="editor"){
      const b=text("button","Remover foto");
      b.onclick=run(async()=>{if(confirm("Excluir esta foto do rascunho?")){await request("remover-foto",{id:f.id});await refresh(id)}});
      card.append(b);
    }
  }
  renderPresentation(id);
}
function renderPresentation(id){
  const panel=$("presentation"), form=$("presentation-form"), preview=$("presentation-preview");
  preview.replaceChildren();preview.hidden=true;
  const allowed=selected?.kind==="projeto" && ["owner","architect"].includes(data.actor.role);
  panel.hidden=!allowed;
  if(!allowed)return;
  const photos=data.photos.filter(f=>f.entry===id);
  const settings=(data.presentation||[]).find(p=>p.entry===id);
  const cover=form.elements.cover, order=form.elements.home_order;
  cover.replaceChildren(new Option("Primeira foto do projeto","0"));
  for(const f of photos)cover.add(new Option(f.alt,String(f.id)));
  cover.value=String(settings?.cover||0);
  if(!cover.value)cover.value="0";
  form.elements.featured.value=String(settings?.featured??1);
  for(const option of order.options){
    const n=Number(option.value);
    if(!n)continue;
    const used=(data.presentation||[]).find(p=>p.home_order===n&&p.entry!==id);
    option.disabled=!!used||!photos.length;
    option.textContent=used?n+" — ocupado por "+(data.entries.find(e=>e.id===used.entry)?.title||"outro projeto"):String(n);
  }
  order.value=String(settings?.home_order||0);
  $("presentation-status").textContent=selected.published?"As alterações da apresentação serão visíveis no site após salvar.":"As escolhas só ficarão visíveis depois que o projeto for publicado.";
  const updatePreview=()=>{
    preview.replaceChildren();
    const f=photos.find(p=>p.id===Number(cover.value))||photos[0];
    preview.hidden=!f;
    if(f){
      const img=new Image();img.src="/api/foto/"+f.id+"?mini=1";img.alt="Prévia: "+f.alt;
      const card=document.createElement("div");card.className="photo-card";card.append(img);preview.append(card);
    }
  };
  cover.onchange=updatePreview;updatePreview();
}
$("presentation-form").onsubmit=run(async()=>{
  if(busy||!selected||pending.length){$("notice").textContent="Envie ou remova as fotos pendentes antes de salvar a apresentação.";return}
  const form=$("presentation-form"),id=selected.id;
  busy=true;
  try{
    await request("apresentacao",{id,cover:Number(form.elements.cover.value),featured:form.elements.featured.value==="1",home_order:Number(form.elements.home_order.value)});
    busy=false;await refresh(id);$("notice").textContent="Apresentação salva.";
  }finally{busy=false}
});
async function loadCms(){
  const epoch=++cmsEpoch;
  const state=await request("site-conteudo");
  if(epoch!==cmsEpoch||view!=="customize"||!data)return;
  const form=$("cms-form");
  if(!cmsDirty){form.reset();for(const field of form.elements)if(field.name)field.value=state.content[field.name.slice(4)]||"";}
  for(const mediaForm of document.querySelectorAll(".cms-media-form")){
    const slot=mediaForm.dataset.slot,media=state.media.find(m=>m.slot===slot);
    const preview=mediaForm.querySelector("[data-preview]");preview.replaceChildren();preview.hidden=!media;
    mediaForm.querySelector("[data-restore]").hidden=!media;
    mediaForm.reset();
    if(media){const img=new Image();img.src="/api/site-imagem/"+slot+"?v="+Date.now();img.alt=media.alt;preview.append(img);mediaForm.elements.cmsalt.value=media.alt;}
  }
}
$("cms-form").oninput=()=>{cmsDirty=true};
$("cms-form").onsubmit=run(async()=>{
  if(busy)return;busy=true;
  try{await request("site-conteudo",Object.fromEntries([...new FormData($("cms-form"))].map(([k,v])=>[k.slice(4),v])));cmsDirty=false;await loadCms();$("notice").textContent="Conteúdo do site salvo.";}finally{busy=false}
});
$("cms-reset").onclick=run(async()=>{
  if(busy||!confirm("Restaurar todos os textos e contatos originais?"))return;
  busy=true;
  try{const fields=Object.fromEntries([...new FormData($("cms-form")).keys()].map(k=>[k.slice(4),""]));await request("site-conteudo",fields);cmsDirty=false;await loadCms();$("notice").textContent="Textos originais restaurados.";}finally{busy=false}
});
for(const form of document.querySelectorAll(".cms-media-form")){
  const slot=form.dataset.slot;
  form.onsubmit=run(async()=>{
    if(busy)return;const file=form.elements.cmsfile.files[0],alt=form.elements.cmsalt.value.trim();
    if(!file||!alt||file.size>15000000||!["image/jpeg","image/png","image/webp"].includes(file.type))throw Error("Selecione uma imagem válida de até 15 MB e descreva seu conteúdo.");
    busy=true;
    try{
      const bitmap=await createImageBitmap(file);
      try{
        if(bitmap.width*bitmap.height>60000000)throw Error("Imagem acima de 60 megapixels.");
        const result=await optimizePhoto(bitmap,slot==="logo"?600:1920,700000,[.94,.9,.86,.82]);
        await request("site-imagem?slot="+slot+"&alt="+encodeURIComponent(alt),result.blob);
      }finally{bitmap.close()}
      await loadCms();$("notice").textContent="Imagem do site salva.";
    }finally{busy=false}
  });
  form.querySelector("[data-restore]").onclick=run(async()=>{
    if(busy||!confirm("Restaurar a imagem original?"))return;
    busy=true;try{await request("site-restaurar-imagem",{slot});await loadCms();$("notice").textContent="Imagem original restaurada.";}finally{busy=false}
  });
}

async function refresh(id){
  data=await request("painel");
  $("access").hidden=true;
  $("office").hidden=false;
  clearTimeout(idleTimer);
  idleTimer=setTimeout(()=>{signedOut();accessMode("login","Sessão encerrada por inatividade.")},1800000);
  const editor=data.actor.role==="editor";
  $("identity").textContent=data.actor.name+" · "+roles[data.actor.role];
  $("nav-partners").hidden=editor;$("nav-audience").hidden=editor;$("nav-crm").hidden=editor;
  $("crm-overview").hidden=editor;
  $("lead-notifications").hidden=editor;bellState=null;closeBell();renderBell();
  $("nav-reports").hidden=editor;$("nav-proposals").hidden=editor;$("nav-agenda").hidden=editor;$("nav-customize").hidden=editor;$("nav-works").hidden=editor;$("nav-finance").hidden=editor;$("operations-overview").hidden=editor;
  if(!editor){try{await loadCrm()}catch(error){crmContacts=null;$("notice").textContent=error.message;if(!data)return}}else crmContacts=null;
  if(!data)return;
  if(!editor){try{await loadOperations()}catch(error){ops=null;$("notice").textContent=error.message}}else clearOperations();
  if(!data)return;
  summarizeOperations();
  renderCrmSummary();
  $("nav-team").hidden=data.actor.role!=="owner";$("nav-admin").hidden=data.actor.role!=="owner";
  for(const id of ["pricing","contracts","receivables","payables","taxes","planning","settings"])$("nav-"+id).hidden=editor;
  for(const id of ["commercial","operations","finance","settings"])$("group-"+id).hidden=editor;
  renderTeam();
  renderOverview();
  showView(view);
  if(id){edit(id);renderItems()}

}
$("login").onsubmit=run(async()=>{
  const credentials=Object.fromEntries(new FormData($("login")));
  await request("login",{email:credentials.email,password:credentials.password,otp:credentials.otp});
  $("login").reset();
  await refresh();
});
$("days").onchange=metrics;
$("exit").onclick=run(async()=>{await request("sair",{});signedOut()});
$("add").onclick=()=>{if(discardPending()){edit();renderItems();$("entry").elements.title.focus()}};
$("entry").onsubmit=run(async()=>{
  if(busy)return;
  if(!validatePending())return;
  busy=true;
  const fields=Object.fromEntries(new FormData($("entry")));
  try{
    const result=await request("salvar",{...fields,id:selected?.id,kind:selected?.kind||$("entry").elements.kind.value});
    const id=result.id||selected?.id;
    // Preserve the saved id and queued photos if an upload fails. Retry never creates a second draft.
    selected={id,kind:$("entry").elements.kind.value,title:fields.title,published:selected?.published||0};
    await sendPending(id);
    busy=false;
    await refresh(id);
    $("notice").textContent="Cadastro salvo.";
  }catch(error){
    if(data && selected?.id){$("upload-now").hidden=!pending.length;$("save").textContent="Salvar alterações";$("delete-entry").hidden=!["owner","architect"].includes(data.actor.role);$("delete-entry").textContent=selected.kind==="parceiro"?"Excluir parceiro":"Excluir projeto"}
    throw error;
  }finally{busy=false}
});
$("publish").onclick=run(async()=>{
  if(busy||!discardPending())return;
  await request("visibilidade",{id:selected.id,publicar:!selected.published});
  await refresh(selected.id);
  $("notice").textContent=selected.published?"Publicado.":"Retirado do site.";
});
$("delete-entry").onclick=run(async()=>{
  if(busy||!selected||!data||!["owner","architect"].includes(data.actor.role))return;
  const {id,kind,title,published}=selected;
  const photoWarning=kind==="projeto"?" Todas as fotos associadas também serão excluídas.":"";
  const publicWarning=published?" O cadastro publicado será retirado do site.":"";
  const pendingWarning=pending.length?" As fotos ainda não enviadas serão descartadas.":"";
  if(!confirm("Excluir "+kind+' "'+title+'" permanentemente?'+photoWarning+publicWarning+pendingWarning+" Esta ação não pode ser desfeita pelo painel."))return;
  busy=true;
  try{
    await request("excluir-cadastro",{id});
    if(!data)return;
    data.entries=data.entries.filter(e=>e.id!==id);
    data.photos=data.photos.filter(f=>f.entry!==id);
    edit();renderItems();renderOverview();
    busy=false;
    await refresh();
    $("add").focus();
    $("notice").textContent=kind==="projeto"?"Projeto excluído.":"Parceiro excluído.";
  }finally{busy=false}
});
function validatePending(){
  for(const item of pending) if(!item.alt.value.trim()){item.alt.focus();$("notice").textContent="Descreva cada foto antes de salvar.";return false}
  return true;
}
function renderPending(){
  $("pending-photos").replaceChildren();
  pending.forEach((item,i)=>{
    const card=document.createElement("div");card.className="photo-card";
    const label=text("label","Descrição da imagem");label.append(item.alt);
    const cover=text("p",i===0&&!data.photos.some(f=>f.entry===selected?.id)?"Primeira foto · Capa":"Foto "+(i+1));
    const move=text("button","Mover para cima");move.type="button";move.disabled=i===0;
    move.onclick=()=>{if(!busy&&i){[pending[i-1],pending[i]]=[pending[i],pending[i-1]];renderPending()}};
    const remove=text("button","Retirar");remove.type="button";remove.onclick=()=>{if(!busy){pending.splice(i,1);renderPending()}};
    card.append(item.preview,cover,text("p",item.info),label,move,remove);
    if(item.small)card.append(text("p","A imagem original tem resolução baixa; envie um arquivo maior para uma ampliação mais nítida."));$("pending-photos").append(card);
  });
  $("upload-now").hidden=!selected||!pending.length;
}
async function optimizePhoto(bitmap,maxEdge,maxBytes,qualities){
  const canvas=document.createElement("canvas");
  let edge=Math.min(maxEdge,Math.max(bitmap.width,bitmap.height));
  try{
    for(;;){
      const scale=edge/Math.max(bitmap.width,bitmap.height);
      canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      const ctx=canvas.getContext("2d");
      ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality="high";
      ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
      for(const quality of qualities){
        const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/webp",quality));
        if(blob?.type==="image/webp"&&blob.size<=maxBytes)return {blob,width:canvas.width,height:canvas.height};
      }
      if(edge<=320)throw Error("Não foi possível otimizar esta imagem. Exporte um JPEG, PNG ou WebP.");
      edge=Math.max(320,Math.floor(edge*.85));
    }
  }finally{canvas.width=canvas.height=1}
}
$("upload").elements.file.onchange=run(async()=>{
  if(busy)return;
  busy=true;
  const files=Array.from($("upload").elements.file.files);
  try{
    if(data.photos.filter(f=>f.entry===selected?.id).length+pending.length+files.length>20)throw Error("O limite do projeto é de 20 fotos.");
    for(const file of files){
      if(!data)break;
      if(file.size>15000000||!["image/jpeg","image/png","image/webp"].includes(file.type))throw Error("Escolha imagens JPEG, PNG ou WebP de até 15 MB.");
      const bitmap=await createImageBitmap(file);
      try{
        if(bitmap.width*bitmap.height>60000000)throw Error("Imagem acima de 60 megapixels. Exporte uma versão menor.");
        const full=await optimizePhoto(bitmap,3200,1500000,[.94,.9,.86,.82]);
        const thumb=await optimizePhoto(bitmap,900,160000,[.88,.84,.8]);
        const preview=document.createElement("canvas");
        preview.width=thumb.width;preview.height=thumb.height;
        preview.getContext("2d").drawImage(bitmap,0,0,preview.width,preview.height);
        preview.setAttribute("aria-label","Prévia da imagem selecionada");
        const alt=document.createElement("input");alt.name="alt";alt.maxLength=180;alt.required=true;alt.placeholder="Ex.: fachada principal";
        const prefix=new ArrayBuffer(4);new DataView(prefix).setUint32(0,full.blob.size,true);
        const blob=new Blob([prefix,full.blob,thumb.blob],{type:"application/octet-stream"});
        const info=full.width+" × "+full.height+" px · "+Math.ceil(full.blob.size/1000)+" KB";
        const small=Math.max(bitmap.width,bitmap.height)<1200||Math.min(bitmap.width,bitmap.height)<600;
        if(data)pending.push({preview,alt,blob,info,small});
      }finally{bitmap.close()}
    }
  }finally{busy=false;$("upload").elements.file.value="";if(data)renderPending()}
});
async function sendPending(id){
  while(pending.length){
    const item=pending[0];
    await request("foto?id="+id+"&variantes=1&alt="+encodeURIComponent(item.alt.value.trim()),item.blob);
    if(!data)return;
    pending.shift();
    renderPending();
  }
}
$("upload").onsubmit=run(async()=>{
  if(busy||!selected||!validatePending())return;
  busy=true;const id=selected.id;
  try{await sendPending(id);busy=false;await refresh(id);$("notice").textContent="Fotos salvas no rascunho."}
  finally{busy=false}
});
window.addEventListener("pageshow",run(async()=>{
  signedOut();
  const state=await request("estado");
  if(!state.ready) throw Error("A ativação ainda depende da configuração da hospedagem.");
  recoveryEnabled=!!state.recovery;
  mfa=!!state.mfa;
  $("otp-label").hidden=!mfa;
  $("login").elements.otp.required=mfa;
  if(resetToken===null) configureCheck(state.siteKey);
  else siteKey=state.siteKey;
  $("forgot").hidden=!recoveryEnabled;
  $("login").elements.password.minLength=14;
  if (resetToken !== null) return openReset();
  if ($("login").hidden) accessMode("login");
  await refresh().catch(e=>{if(!e.message.startsWith("Entre")) throw e});
}));

const roles={owner:"Administrador",architect:"Arquiteta",editor:"Colaborador"};
function renderTeam(){
  $("team").hidden=data.actor.role!=="owner"||view!=="team";
  $("members").replaceChildren();
  $("events").replaceChildren();
  if(data.actor.role!=="owner") return;
  if(!data.team.length) $("members").append(text("p","Nenhum convite enviado."));
  for(const member of data.team){
    const row=document.createElement("div");
    row.className="bar";
    row.append(text("span",[member.name,member.email,roles[member.role],member.status].join(" · ")));
    const active=["Pendente","Ativo"].includes(member.status);
    const button=text("button",active?(member.status==="Ativo"?"Desativar":"Cancelar convite"):"Preparar novo convite");
    button.onclick=run(async()=>{
      if(!active){
        const fields=$("invite").elements;
        fields.namedItem("name").value=member.name;
        fields.address.value=member.email;
        fields.role.value=member.role;
        fields.address.focus();
        return;
      }
      if(!confirm("Revogar o acesso de "+member.email+" e encerrar as sessões desta conta?")) return;
      await request("desativar",{email:member.email});
      await refresh();
      $("notice").textContent="Acesso revogado.";
    });
    row.append(button);
    $("members").append(row);
  }
  for(const event of data.events){
    const when=new Date(event.at*1000).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"});
    $("events").append(text("li",[when,event.actor,event.action,event.target].join(" · ")));
  }
}
$("invite").onsubmit=run(async()=>{
  const {name,address,role}=Object.fromEntries(new FormData($("invite")));
  if(!confirm("Enviar convite para "+address+" com o perfil "+roles[role]+"?")) return;
  await request("convidar",{name,email:address,role});
  $("invite").reset();
  await refresh();
  $("notice").textContent="Convite enviado. Validade de 24 horas.";
});

const crmStages={novo:"Novo contato",atendimento:"Em atendimento",reuniao:"Reunião agendada",proposta:"Proposta enviada",negociacao:"Em negociação",fechado:"Contrato fechado",perdido:"Perdido"};
const crmMoney=cents=>new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"}).format(cents/100);
const crmDay=()=>new Date(Date.now()-10800000).toISOString().slice(0,10);
const crmOpen=c=>!["fechado","perdido"].includes(c.stage);
async function loadCrm(){
  const active=data;
  const result=await request("crm");
  if(data!==active)return;
  crmContacts=result.contacts;
  await refreshNotifications();
}
const bellLabels={appointment:"Compromisso",lead:"Novo orçamento",return:"Retorno de cliente",work:"Prazo da obra",task:"Etapa da obra",receive:"Valor a receber",pay:"Conta a pagar"};
function closeBell(focus=false){
  $("bell-panel").hidden=true;
  $("lead-notifications").setAttribute("aria-expanded","false");
  if(focus&&!$("lead-notifications").hidden)$("lead-notifications").focus();
}
function renderBell(){
  const count=bellState?.total,badge=$("lead-count"),button=$("lead-notifications");
  const valid=Number.isSafeInteger(count)&&count>=0;
  badge.textContent=valid?format(count):"—";badge.hidden=valid&&count===0;
  button.classList.toggle("has-new",valid&&count>0);
  button.setAttribute("aria-label",valid?"Notificações pendentes: "+format(count):"Notificações: contagem indisponível");
  const list=$("bell-list");list.replaceChildren();
  $("bell-status").textContent=!valid?"Não foi possível carregar as pendências.":count===0?"Nenhuma pendência.":count>bellState.items.length?"Mostrando "+bellState.items.length+" de "+format(count)+" pendências.":"Prazos vencidos e dos próximos 7 dias.";
  for(const item of bellState?.items||[]){
    const row=text("button",bellLabels[item.kind]+" — "+item.title);row.type="button";row.className="bell-item";
    if(item.due){const late=item.due<crmDay();row.append(text("small",(late?"Vencido em ":item.due===crmDay()?"Hoje · ":"Prazo: ")+dateLabel(item.due)));row.classList.toggle("is-late",late)}
    row.onclick=run(()=>openNotification(item));list.append(row);
  }
}
async function refreshNotifications(){
  if(!data||data.actor.role==="editor")return;
  const session=data,epoch=++bellEpoch;
  try{
    const next=await request("notificacoes");
    if(data===session&&epoch===bellEpoch&&JSON.stringify(bellState)!==JSON.stringify(next)){
      bellState=next;renderBell();
    }
  }catch{if(data===session&&epoch===bellEpoch){bellState=null;renderBell()}}
}
const reportSources={instagram:"Instagram",whatsapp:"WhatsApp",indicacao:"Indicação",site:"Site",outro:"Outro","nao-informado":"Não informado"};
const reportAudience={visita:"Visitas estimadas",pagina:"Páginas vistas",whatsapp:"Cliques WhatsApp",instagram:"Cliques Instagram",mapa:"Cliques no mapa"};
function reportButtons(enabled){
  for(const id of ["report-csv","report-finance-csv","report-print"])$(id).disabled=!enabled;
}
async function loadReport(){
  const month=$("report-month").value,active=data,epoch=++reportEpoch;
  reportData=null;reportButtons(false);$("report-document").hidden=true;$("report-status").textContent="Carregando relatório…";
  if(!month){$("report-status").textContent="Escolha um mês.";return}
  try{
    const result=await request("relatorios?mes="+encodeURIComponent(month));
    if(data!==active||epoch!==reportEpoch||view!=="reports")return;
    reportData=result;renderReport();reportButtons(true);$("report-status").textContent="Relatório atualizado.";
  }catch(error){if(data===active&&epoch===reportEpoch)$("report-status").textContent=error.message}
}
function reportMetrics(r){
  const m=r.metrics;
  return {financial:[["Receitas realizadas",m.received,"BRL"],["Despesas realizadas",m.spent,"BRL"],["Saldo realizado",m.balance,"BRL"],["A receber em aberto",m.receivable,"BRL"],["A pagar em aberto",m.payable,"BRL"]],operational:[["Novos contatos",m.contacts,"un"],["Propostas criadas",m.proposals,"un"],["Propostas aceitas (valor)",m.accepted,"BRL"],["Obras com prazo no mês",m.works,"un"],["Etapas com prazo no mês",m.tasks,"un"],["Etapas concluídas",m.completedTasks,"un"]]};
}
function reportGroups(r){
  return [
    ["Contatos por origem",r.contacts.map(x=>[reportSources[x.source]||x.source,x.n])],
    ["Propostas por situação",r.proposals.map(x=>[proposalLabels[x.status]||x.status,x.n])],
    ["Obras por situação",r.works.map(x=>[workLabels[x.status]||x.status,x.n])],
    ["Compromissos",r.appointments.map(x=>[x.done?"Concluídos":"Pendentes",x.n])],
    ["Audiência do site",r.audience.map(x=>[reportAudience[x.kind]||x.kind,x.n])]
  ];
}
function renderReport(){
  const r=reportData;if(!r)return;
  $("report-period").textContent=r.month.split("-").reverse().join("/");
  const sections=reportMetrics(r);
  const cards=entries=>entries.map(([label,n,unit])=>[label,unit==="BRL"?crmMoney(n):format(n)]);
  operationKpis("report-finance-kpis",cards(sections.financial));operationKpis("report-operation-kpis",cards(sections.operational));
  const details=$("report-details");details.replaceChildren();
  for(const [title,rows] of reportGroups(r)){
    const section=document.createElement("section");section.className="report-group";section.append(text("h3",title));
    if(!rows.length)section.append(text("p","Sem registros no mês."));
    else{
      const dl=document.createElement("dl");
      for(const [label,n] of rows){const div=document.createElement("div");div.append(text("dt",label),text("dd",format(n)));dl.append(div)}section.append(dl);
    }
    details.append(section);
  }
  $("report-document").hidden=false;
}
function csvCell(value){
  if(typeof value==="number")return String(value).replace(".",",");
  let raw=String(value??"");
  // Neutraliza fórmulas injetadas por textos cadastrados antes de abrir no Excel.
  if(/^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(raw))raw="'"+raw;
  return '"'+raw.replaceAll('"','""')+'"';
}
function downloadReport(filename,rows){
  const csv="\uFEFF"+rows.map(row=>row.map(csvCell).join(";")).join("\r\n")+"\r\n";
  const href=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
  const link=document.createElement("a");link.href=href;link.download=filename;document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(href),1500);
}
$("report-refresh").onclick=run(loadReport);
$("report-month").onchange=run(loadReport);
$("report-csv").onclick=()=>{
  const r=reportData;if(!r)return;
  const rows=[["Competência","Grupo","Indicador","Valor","Unidade"]];
  const m=reportMetrics(r);
  for(const [group,metrics] of [["Financeiro",m.financial],["Operações",m.operational]])
    for(const [label,n,unit] of metrics)rows.push([r.month,group,label,unit==="BRL"?n/100:n,unit]);
  for(const [group,items] of reportGroups(r))for(const [label,n] of items)rows.push([r.month,group,label,n,"un"]);
  downloadReport("nayara-indicadores-"+r.month+".csv",rows);
};
$("report-finance-csv").onclick=()=>{
  const r=reportData;if(!r)return;
  const rows=[["Competência","Tipo","Descrição","Categoria","Valor (R$)","Vencimento","Pagamento","Situação atual","Realizado no mês"]];
  for(const e of r.finance)rows.push([r.month,e.kind==="receita"?"Receita":"Despesa",e.description,e.category,e.amount_cents/100,e.due_date,e.paid_date,e.paid_date?"Quitado":e.due_date<crmDay()?"Vencido":"Em aberto",e.paid_date.startsWith(r.month)?"Sim":"Não"]);
  downloadReport("nayara-financeiro-"+r.month+".csv",rows);
};
$("report-print").onclick=()=>{
  if(!reportData||$("report-document").hidden)return;
  document.body.classList.add("print-report");window.print();
};
window.addEventListener("afterprint",()=>document.body.classList.remove("print-report"));

const proposalLabels={rascunho:"Rascunho",enviada:"Enviada",aceita:"Aceita",recusada:"Recusada"};
async function loadProposals(id){
  const epoch=++proposalEpoch,active=data;
  proposalLoaded=false;$("proposal-save").disabled=true;$("proposal-preview").disabled=true;
  $("proposal-list").replaceChildren(text("p","Carregando propostas…"));
  const result=await request("propostas");
  if(epoch!==proposalEpoch||data!==active||view!=="proposals")return;
  proposalItems=result.proposals;proposalLoaded=true;
  selectProposal(id);renderProposalList();
  if(quoteForProposal!==null&&!id){const field=$("proposal-services").querySelector("[data-amount]");field.value=(quoteForProposal/100).toFixed(2);$("proposal-services").querySelector("[data-description]").value="Honorários de arquitetura";quoteForProposal=null;proposalChanged();proposalTotal();}
}
function renderProposalList(){
  const target=$("proposal-list");target.replaceChildren();
  const query=$("proposal-search").value.trim().toLocaleLowerCase("pt-BR");
  for(const p of proposalItems){
    if(![p.client_name,p.title,proposalLabels[p.status]].join(" ").toLocaleLowerCase("pt-BR").includes(query))continue;
    const button=text("button",p.title);button.type="button";button.setAttribute("aria-pressed",String(p.id===proposalId));
    button.append(text("small",p.client_name+" · "+crmMoney(p.total_cents)+" · "+proposalLabels[p.status]));
    button.onclick=()=>{if(!busy&&(!proposalDirty||confirm("Descartar as alterações não salvas?"))){selectProposal(p.id);renderProposalList()}};
    target.append(button);
  }
  if(!target.children.length)target.append(text("p","Nenhuma proposta encontrada."));
}
function proposalTotal(){
  let sum=0;
  for(const input of $("proposal-services").querySelectorAll("[data-amount]"))sum+=Math.round((Number(input.value)||0)*100);
  $("proposal-total").textContent=crmMoney(sum);
}
function proposalChanged(){
  proposalDirty=true;$("proposal-convert-panel").hidden=true;$("proposal-preview").disabled=true;$("proposal-preview-panel").hidden=true;
}
function addProposalService(service={}){
  const target=$("proposal-services");if(target.children.length>=20)return;
  const row=document.createElement("div");row.className="proposal-service";
  const desc=text("label","Serviço"),input=document.createElement("input");input.dataset.description="";input.required=true;input.maxLength=150;input.value=service.description||"";desc.append(input);
  const price=text("label","Valor (R$)"),amount=document.createElement("input");amount.type="number";amount.min="0";amount.max="100000000";amount.step=".01";amount.required=true;amount.dataset.amount="";amount.value=service.amount_cents==null?"":(service.amount_cents/100).toFixed(2);price.append(amount);
  const remove=text("button","Retirar");remove.type="button";remove.className="office-danger";
  remove.onclick=()=>{if(!busy&&target.children.length>1){row.remove();proposalChanged();proposalTotal()}};
  row.append(desc,price,remove);target.append(row);proposalTotal();
}
function selectProposal(id){
  const p=proposalItems.find(x=>x.id===id),f=$("proposal-form").elements;
  proposalId=p?.id||null;proposalDirty=false;$("proposal-form").reset();$("proposal-services").replaceChildren();$("proposal-preview-panel").hidden=true;$("proposal-document").replaceChildren();
  optionList(f.prop_client,(crmContacts||[]).map(c=>[c.id,c.name]),"Sem vínculo",p?.client||"");
  f.prop_client_name.value=p?.client_name||"";f.prop_title.value=p?.title||"";f.prop_status.value=p?.status||"rascunho";f.prop_conditions.value=p?.conditions||"";f.prop_delivery.value=p?.delivery||"";
  f.prop_valid_until.value=p?.valid_until||new Date(Date.now()-10800000+15*86400000).toISOString().slice(0,10);
  for(const service of p?.services||[{}])addProposalService(service);
  $("proposal-form-title").textContent=p?"Editar proposta":"Nova proposta";
  for(const field of $("proposal-form").querySelectorAll("input,select,textarea,button"))field.disabled=!!p?.converted;
  $("proposal-save").disabled=!proposalLoaded||!!p?.converted;$("proposal-preview").disabled=!p;$("proposal-delete").hidden=!p||!!p?.converted;$("proposal-convert-panel").hidden=!p||p.status!=="aceita"||!!p.converted;$("proposal-convert").reset();$("proposal-convert").elements.first_due.value=crmDay();
}
$("proposal-form").oninput=()=>{proposalChanged();proposalTotal()};
$("proposal-form").elements.prop_client.onchange=()=>{
  const c=crmContacts?.find(c=>c.id===$("proposal-form").elements.prop_client.value);
  if(c)$("proposal-form").elements.prop_client_name.value=c.name;
  proposalChanged();
};
$("proposal-search").oninput=renderProposalList;
$("proposal-new").onclick=()=>{if(!busy&&(!proposalDirty||confirm("Descartar as alterações não salvas?"))){selectProposal();renderProposalList();$("proposal-form").elements.prop_title.focus()}};
$("proposal-add-service").onclick=()=>{if(!busy){if($("proposal-services").children.length>=20){$("notice").textContent="Limite de 20 serviços por proposta.";return}addProposalService();proposalChanged();}};
$("proposal-form").onsubmit=run(async()=>{
  if(busy||!proposalLoaded)return;busy=true;
  const f=$("proposal-form").elements;
  try{
    const services=[...$("proposal-services").children].map(row=>({description:row.querySelector("[data-description]").value,amount_cents:Math.round(Number(row.querySelector("[data-amount]").value)*100)}));
    const result=await request("propostas-salvar",{id:proposalId,client:f.prop_client.value,client_name:f.prop_client_name.value,title:f.prop_title.value,services,conditions:f.prop_conditions.value,delivery:f.prop_delivery.value,valid_until:f.prop_valid_until.value,status:f.prop_status.value});
    if(data){await loadProposals(result.id);$("notice").textContent="Proposta salva."}
  }finally{busy=false}
});
$("proposal-delete").onclick=run(async()=>{
  if(busy||!proposalId||!confirm("Excluir permanentemente esta proposta?"))return;busy=true;
  try{await request("propostas-excluir",{id:proposalId});if(data){await loadProposals();$("notice").textContent="Proposta excluída."}}finally{busy=false}
});
function renderProposalDocument(p){
  const doc=$("proposal-document");doc.replaceChildren();
  const header=document.createElement("header");header.className="proposal-doc-header";
  const logo=new Image();logo.src="/favicon.svg";logo.alt="Monograma Nayara Leal";logo.width=48;logo.height=48;
  const brand=document.createElement("div");brand.append(text("strong","Nayara Leal"),text("p","Arquitetura e Interiores"));header.append(logo,brand);doc.append(header);
  doc.append(text("h2","Proposta comercial"),text("p",p.title),text("p","Cliente: "+p.client_name),text("p","Referência: "+p.id.slice(0,8).toUpperCase()),text("p","Validade: "+dateLabel(p.valid_until)));
  if(p.status==="rascunho")doc.append(text("p","RASCUNHO"));
  const table=document.createElement("table"),head=document.createElement("thead"),row=document.createElement("tr");
  for(const label of ["Serviços","Honorários"]){const th=text("th",label);th.scope="col";row.append(th)}head.append(row);table.append(head);
  const body=document.createElement("tbody");for(const s of p.services){const r=document.createElement("tr");r.append(text("td",s.description),text("td",crmMoney(s.amount_cents)));body.append(r)}table.append(body);doc.append(table);
  const total=text("p","Investimento total: ");total.className="proposal-doc-total";total.append(text("strong",crmMoney(p.total_cents)));doc.append(total);
  doc.append(text("h3","Condições de pagamento"),text("p",p.conditions),text("h3","Prazo de entrega"),text("p",p.delivery));
  doc.append(text("p","Proposta comercial, sujeita à confirmação das partes."));
}
$("proposal-preview").onclick=()=>{
  const p=proposalItems.find(x=>x.id===proposalId);if(!p||proposalDirty)return;
  renderProposalDocument(p);$("proposal-preview-panel").hidden=false;$("proposal-print-btn").focus();
};
$("proposal-close-preview").onclick=()=>{$("proposal-preview-panel").hidden=true;$("proposal-preview").focus()};
$("proposal-print-btn").onclick=()=>{
  if(!proposalId||proposalDirty||$("proposal-preview-panel").hidden)return;
  document.body.classList.add("print-proposal");window.print();
};
window.addEventListener("afterprint",()=>document.body.classList.remove("print-proposal"));

async function loadAgenda(id){
  const epoch=++agendaEpoch,active=data,month=$("agenda-month").value;
  agendaLoaded=false;$("agenda-save").disabled=true;$("agenda-delete").disabled=true;
  $("agenda-grid").replaceChildren();$("agenda-list").replaceChildren(text("p","Carregando compromissos…"));$("agenda-month-summary").textContent="Carregando…";
  const result=await request("agenda?mes="+encodeURIComponent(month));
  if(epoch!==agendaEpoch||data!==active||view!=="agenda")return;
  agendaItems=result.items;agendaLoaded=true;
  $("agenda-month-summary").textContent=result.truncated?"Mostrando os primeiros 1.000 registros.":format(agendaItems.length)+" registros no mês";
  if(!agendaDay.startsWith(month+"-"))agendaDay=month+"-01";
  selectAppointment(id);renderAgenda();
}
function selectAppointment(id){
  const item=agendaItems.find(r=>r.kind==="appointment"&&r.id===id),form=$("agenda-form");
  agendaId=item?.id||null;form.reset();
  form.elements.agenda_day.value=item?.due||agendaDay;
  if(item){form.elements.agenda_title.value=item.title;form.elements.agenda_time.value=item.time;form.elements.agenda_notes.value=item.notes;form.elements.agenda_done.checked=!!item.done;}
  $("agenda-form-title").textContent=item?"Editar compromisso":"Novo compromisso";
  $("agenda-save").disabled=!agendaLoaded;$("agenda-delete").disabled=!agendaLoaded;$("agenda-delete").hidden=!item;
}
function renderAgenda(){
  const month=$("agenda-month").value,grid=$("agenda-grid"),list=$("agenda-list");
  grid.replaceChildren();list.replaceChildren();
  const first=new Date(month+"-01T12:00:00Z"),count=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate();
  const byDay=new Map();
  for(const event of agendaItems){if(!byDay.has(event.due))byDay.set(event.due,[]);byDay.get(event.due).push(event)}
  for(let i=0;i<first.getUTCDay();i++){const blank=document.createElement("span");blank.setAttribute("aria-hidden","true");grid.append(blank)}
  for(let day=1;day<=count;day++){
    const date=month+"-"+String(day).padStart(2,"0"),events=byDay.get(date)||[],pending=events.filter(e=>!e.done).length;
    const button=text("button",String(day));button.type="button";button.setAttribute("aria-pressed",String(date===agendaDay));
    button.setAttribute("aria-label",dateLabel(date)+", "+events.length+" registros");
    if(date===crmDay())button.setAttribute("aria-current","date");
    if(events.length)button.append(text("small",String(events.length)));
    if(pending)button.classList.add("has-pending");
    button.onclick=()=>{if(!busy){agendaDay=date;selectAppointment();renderAgenda();$("agenda-grid").querySelector('[aria-pressed="true"]')?.focus()}};
    grid.append(button);
  }
  $("agenda-day-title").textContent=dateLabel(agendaDay);
  for(const item of byDay.get(agendaDay)||[]){
    const button=text("button",item.title);button.type="button";
    button.append(text("small",[bellLabels[item.kind],item.time,item.done?"Concluído":"Pendente"].filter(Boolean).join(" · ")));
    if(item.kind==="appointment"){button.setAttribute("aria-pressed",String(item.id===agendaId));button.onclick=()=>{if(!busy){selectAppointment(item.id);renderAgenda();$("agenda-form").elements.agenda_title.focus()}}}
    else button.onclick=run(()=>openNotification(item));
    list.append(button);
  }
  if(!list.children.length)list.append(text("p","Nenhum compromisso neste dia."));
}
$("agenda-month").onchange=run(async()=>{if(!busy&&$("agenda-month").value){agendaDay=$("agenda-month").value+"-01";await loadAgenda()}});
$("agenda-today").onclick=run(async()=>{if(!busy){agendaDay=crmDay();$("agenda-month").value=agendaDay.slice(0,7);await loadAgenda()}});
$("agenda-new").onclick=()=>{if(!busy&&agendaLoaded){selectAppointment();renderAgenda();$("agenda-form").elements.agenda_title.focus()}};
$("agenda-form").onsubmit=run(async()=>{
  if(busy||!agendaLoaded||!data)return;busy=true;
  const f=$("agenda-form").elements;
  try{
    const result=await request("agenda-salvar",{id:agendaId,title:f.agenda_title.value,day:f.agenda_day.value,time:f.agenda_time.value,notes:f.agenda_notes.value,done:f.agenda_done.checked});
    if(!data)return;
    agendaDay=f.agenda_day.value;$("agenda-month").value=agendaDay.slice(0,7);
    await loadAgenda(result.id);await refreshNotifications();$("notice").textContent="Compromisso salvo.";
  }finally{busy=false}
});
$("agenda-delete").onclick=run(async()=>{
  if(busy||!agendaId||!confirm("Excluir este compromisso?"))return;busy=true;
  try{await request("agenda-excluir",{id:agendaId});if(data){await loadAgenda();await refreshNotifications();$("notice").textContent="Compromisso excluído."}}finally{busy=false}
});

async function openNotification(item){
  if(!data||busy||!discardPending())return;
  const active=data;
  if(item.kind==="appointment"){
    agendaDay=item.due;showView("agenda",true);await loadAgenda(item.id);return;
  }
  if(["lead","return"].includes(item.kind)){
    await loadCrm();if(data!==active||busy)return;
    renderCrmSummary();showView("crm",true);
    $("crm-search").value="";$("crm-filter").value=item.kind==="lead"?"novo":"";$("crm-source-filter").value=item.kind==="lead"?"site":"";
    crmSelect(item.id);renderCrm();
  }else{
    await loadOperations();if(data!==active||busy)return;
    summarizeOperations();
    if(["work","task"].includes(item.kind)){
      showView("works",true);$("work-search").value="";selectWork(item.kind==="task"?item.target:item.id);renderWorks();
    }else{
      showView("finance",true);$("finance-month").value=item.due.slice(0,7);$("finance-filter").value="";selectFinance(item.id);renderFinance();
    }
  }
  closeBell();
}
setInterval(()=>{if(!busy&&!document.hidden)refreshNotifications()},60000);
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&!busy)refreshNotifications()});
$("lead-notifications").onclick=()=>{
  if(!data||busy||data.actor.role==="editor")return;
  if(!$("bell-panel").hidden){closeBell();return}
  $("bell-panel").hidden=false;$("lead-notifications").setAttribute("aria-expanded","true");
  renderBell();refreshNotifications();
};
$("bell-close").onclick=()=>closeBell(true);
document.addEventListener("keydown",event=>{if(event.key==="Escape"&&!$("bell-panel").hidden){event.preventDefault();closeBell(true)}});
document.addEventListener("click",event=>{if(!$("bell-panel").hidden&&!event.target.closest(".office-bell"))closeBell()});
function renderCrmSummary(){
  const target=$("crm-numbers");target.replaceChildren();
  if(!crmContacts){target.append(text("p","Dados comerciais indisponíveis. Recarregue a página."));return}
  const contacts=crmContacts,open=contacts.filter(crmOpen),closed=contacts.filter(c=>c.stage==="fechado").length,lost=contacts.filter(c=>c.stage==="perdido").length;
  const numbers=[
    ["Novos contatos",format(contacts.filter(c=>c.stage==="novo").length)],
    ["Propostas e negociações",format(contacts.filter(c=>["proposta","negociacao"].includes(c.stage)).length)],
    ["Clientes com contrato fechado",format(closed)],
    ["Valor estimado em aberto",crmMoney(open.reduce((sum,c)=>sum+(c.value_cents??0),0))],
    ["Taxa de conversão",closed+lost?new Intl.NumberFormat("pt-BR",{style:"percent",maximumFractionDigits:1}).format(closed/(closed+lost)):"—"],
    ["Retornos para hoje ou atrasados",format(open.filter(c=>c.next_contact&&c.next_contact<=crmDay()).length)]
  ];
  for(const [label,value] of numbers){const card=text("div",label);card.className="kpi";card.append(text("strong",value));target.append(card)}
}
function renderCrm(){
  const list=$("crm-list"),funnel=$("crm-funnel");list.replaceChildren();funnel.replaceChildren();
  if(!crmContacts){list.append(text("p","Dados indisponíveis. Recarregue a página."));$("crm-list-count").textContent="";$("crm-save").disabled=true;return}
  $("crm-save").disabled=false;
  const filter=$("crm-filter").value,search=$("crm-search").value.trim().toLocaleLowerCase("pt-BR");
  const source=$("crm-source-filter").value;
  const contacts=crmContacts.filter(c=>(!source||c.source===source)&&(!filter||c.stage===filter)&&[c.name,c.city,c.state,c.email,c.phone,c.project].join(" ").toLocaleLowerCase("pt-BR").includes(search));
  for(const [key,label] of Object.entries(crmStages)){
    const button=text("button",label);button.type="button";button.setAttribute("aria-pressed",String(filter===key));
    button.append(text("strong",format(crmContacts.filter(c=>(!source||c.source===source)&&c.stage===key).length)));
    button.onclick=()=>{if(!busy){$("crm-filter").value=filter===key?"":key;renderCrm()}};
    funnel.append(button);
  }
  $("crm-list-count").textContent=format(contacts.length)+(contacts.length===1?" contato":" contatos");
  for(const c of contacts){
    const button=text("button",c.name);button.type="button";button.setAttribute("aria-pressed",String(c.id===crmId));
    const place=[c.city,c.state].filter(Boolean).join(" / ");
    button.append(text("small",[crmStages[c.stage],place,c.project].filter(Boolean).join(" · ")));
    if(crmOpen(c)&&c.next_contact&&c.next_contact<=crmDay())button.append(text("small","Retorno pendente · "+c.next_contact.split("-").reverse().join("/")));
    button.onclick=()=>{if(!busy){crmSelect(c.id);renderCrm();$("crm-form-title").scrollIntoView({block:"nearest"})}};
    list.append(button);
  }
  if(!contacts.length)list.append(text("p",search||filter||source?"Nenhum contato encontrado.":"Nenhum contato cadastrado."));
}
async function crmHistory(id){
  const seq=++crmEpoch,history=$("crm-history");history.replaceChildren(text("li","Carregando histórico…"));
  try{
    const result=await request("crm-historico?id="+encodeURIComponent(id));
    if(seq!==crmEpoch||!data||crmId!==id)return;
    history.replaceChildren();
    for(const event of result.history){
      let detail=event.detail;
      if(event.kind==="criado")detail="Cadastro criado · "+(crmStages[detail]||detail);
      if(event.kind==="etapa"){const [from,to]=detail.split("|");detail="Etapa: "+crmStages[from]+" → "+crmStages[to]}
      const li=document.createElement("li");
      li.append(text("small",new Intl.DateTimeFormat("pt-BR",{dateStyle:"short",timeStyle:"short",timeZone:"America/Sao_Paulo"}).format(new Date(event.at*1000))+" · "+event.actor),text("div",detail));
      history.append(li);
    }
  }catch(error){if(seq===crmEpoch&&data)history.replaceChildren(text("li",error.message))}
}
function crmSelect(id){
  crmEpoch++;crmId=null;
  const contact=crmContacts?.find(c=>c.id===id),form=$("crm-form");
  form.reset();$("crm-note-form").reset();$("crm-history").replaceChildren();
  if(contact){
    crmId=contact.id;
    for(const key of ["name","phone","email","city","state","project","source","stage","next_contact"])form.elements[key].value=contact[key];
    form.elements.value.value=contact.value_cents===null?"":(contact.value_cents/100).toFixed(2);
  }
  $("crm-form-title").textContent=contact?"Editar contato":"Novo contato";
  $("crm-save").textContent=contact?"Salvar alterações":"Salvar contato";
  $("crm-delete").hidden=!contact;
  $("crm-history-panel").hidden=!contact;
  if(contact)crmHistory(contact.id);
}
$("crm-search").oninput=renderCrm;
$("crm-filter").onchange=renderCrm;
$("crm-source-filter").onchange=renderCrm;
$("open-crm").onclick=()=>{if(discardPending())showView("crm",true)};
$("crm-new").onclick=()=>{if(!busy){crmSelect();renderCrm();$("crm-form").elements.name.focus()}};
$("crm-form").onsubmit=run(async()=>{
  if(busy||!data||!crmContacts)return;
  busy=true;
  try {
    const fields=Object.fromEntries(new FormData($("crm-form")));
    fields.value_cents=fields.value===""?null:Math.round(Number(fields.value)*100);
    delete fields.value;
    if(crmId)fields.id=crmId;
    const result=await request("crm-salvar",fields);
    if(!data)return;
    crmId=result.id;
    $("crm-save").textContent="Salvar alterações";
    await loadCrm();
    if(!data)return;
    $("crm-filter").value="";$("crm-source-filter").value="";$("crm-search").value="";
    crmSelect(result.id);renderCrm();renderCrmSummary();
    $("notice").textContent="Contato salvo.";
  }finally{busy=false}
});
$("crm-note-form").onsubmit=run(async()=>{
  if(busy||!crmId||!data)return;
  busy=true;const id=crmId;
  try{
    await request("crm-anotar",{id,note:$("crm-note-form").elements.note.value});
    if(!data)return;
    $("crm-note-form").reset();await crmHistory(id);
    $("notice").textContent="Atendimento registrado.";
  }finally{busy=false}
});
$("crm-delete").onclick=run(async()=>{
  if(busy||!crmId||!data)return;
  const contact=crmContacts.find(c=>c.id===crmId);
  if(!contact||!confirm('Excluir permanentemente "'+contact.name+'" e seu histórico de atendimento? Esta ação não pode ser desfeita.'))return;
  busy=true;
  try{
    await request("crm-excluir",{id:contact.id});
    if(!data)return;
    crmContacts=crmContacts.filter(c=>c.id!==contact.id);
    crmSelect();renderCrm();renderCrmSummary();
    await loadCrm();
    if(!data)return;
    renderCrm();renderCrmSummary();$("crm-new").focus();
    $("notice").textContent="Contato excluído.";
  }finally{busy=false}
});


// Private works and financial records. This state is cleared when the session ends.
let ops=null,workId=null,financeId=null;
const workLabels={planejamento:"Planejamento","em-andamento":"Em andamento",pausada:"Pausada",concluida:"Concluída",arquivada:"Arquivada"};
const dateLabel=value=>value?value.split("-").reverse().join("/"):"Sem data";
function clearOperations(){
  ops=null;workId=null;financeId=null;$("finance-capacity").hidden=true;$("finance-capacity").textContent="";
  for(const item of ["work-list","task-list","work-kpis","finance-list","finance-kpis","operations-kpis"])$(item).replaceChildren();
  for(const form of ["work-form","task-form","finance-form"])$(form).reset();
  $("work-form").elements.client.replaceChildren(new Option("Sem vínculo",""));
  $("finance-form").elements.work.replaceChildren(new Option("Sem vínculo",""));
  $("work-search").value="";$("work-tasks").hidden=true;
}
async function loadOperations(){
  const session=data;
  const [works,finance]=await Promise.all([request("obras"),request("financeiro")]);
  if(data!==session||!data)return;
  ops={...works,entries:finance.entries};
  await refreshNotifications();
}
function optionList(select,items,empty,selected=""){
  select.replaceChildren(new Option(empty,""));
  for(const [value,label] of items)select.append(new Option(label,value));
  if(selected&&!items.some(([key])=>key===selected))select.append(new Option("Vínculo não disponível",selected));
  select.value=selected;
}
function operationKpis(target,values){
  $(target).replaceChildren();
  for(const [label,value] of values){const card=text("div",label);card.className="kpi";card.append(text("strong",value));$(target).append(card)}
}
function summarizeOperations(){
  if(!ops){$("operations-kpis").replaceChildren(text("p","Dados de gestão indisponíveis."));return}
  const today=crmDay(),month=today.slice(0,7);
  const paid=ops.entries.filter(e=>e.paid_date.startsWith(month));
  const balance=paid.reduce((s,e)=>s+(e.kind==="receita"?1:-1)*e.amount_cents,0);
  operationKpis("operations-kpis",[
    ["Obras em andamento",format(ops.works.filter(w=>w.status==="em-andamento").length)],
    ["Etapas atrasadas",format(ops.tasks.filter(t=>!t.done&&t.due_date&&t.due_date<today&&ops.works.some(w=>w.id===t.work&&!["concluida","arquivada"].includes(w.status))).length)],
    ["Saldo realizado do mês",crmMoney(balance)],
    ["Receitas em aberto",crmMoney(ops.entries.filter(e=>e.kind==="receita"&&!e.paid_date).reduce((s,e)=>s+e.amount_cents,0))]
  ]);
}
function selectWork(id){
  const item=ops?.works.find(w=>w.id===id),form=$("work-form");workId=item?.id||null;
  form.reset();
  optionList(form.elements.client,(crmContacts||[]).map(c=>[c.id,c.name]),"Sem vínculo",item?.client||"");
  if(item)for(const key of ["title","city","status","start_date","due_date","notes"])form.elements[key].value=item[key];
  $("work-form-title").textContent=item?"Editar obra":"Nova obra";
  $("work-tasks").hidden=!item;$("task-form").reset();$("task-form").hidden=item?.status==="arquivada";
  renderTasks();
}
function renderTasks(){
  const list=$("task-list");list.replaceChildren();
  const tasks=ops?.tasks.filter(t=>t.work===workId)||[],work=ops?.works.find(w=>w.id===workId);
  const complete=tasks.filter(t=>t.done).length;
  $("work-progress").textContent=complete+" de "+tasks.length+" etapas concluídas";
  $("work-progress-bar").value=tasks.length?complete/tasks.length*100:0;
  for(const task of tasks){
    const row=document.createElement("div");row.className="management-row";
    const label=document.createElement("label"),box=document.createElement("input");box.type="checkbox";box.checked=!!task.done;box.disabled=work?.status==="arquivada";
    label.append(box,text("span",task.title+" · "+dateLabel(task.due_date)));
    box.onchange=async()=>{if(busy){box.checked=!!task.done;return}box.disabled=true;busy=true;try{await request("obras-etapa",{id:task.id,done:box.checked});await loadOperations();if(data){renderWorks();summarizeOperations()}}catch(e){box.checked=!!task.done;$("notice").textContent=e.message}finally{busy=false;box.disabled=false}};
    const remove=text("button","Excluir etapa");remove.type="button";remove.className="office-danger";remove.disabled=work?.status==="arquivada";
    remove.onclick=run(async()=>{if(busy||!confirm("Excluir esta etapa?"))return;busy=true;try{await request("obras-remover-etapa",{id:task.id});await loadOperations();if(data){renderWorks();summarizeOperations()}}finally{busy=false}});
    row.append(label,remove);list.append(row);
  }
}
function renderWorks(){
  const list=$("work-list");list.replaceChildren();$("work-save").disabled=!ops;
  if(!ops){list.append(text("p","Não foi possível carregar as obras."));return}
  const today=crmDay();
  operationKpis("work-kpis",[["Obras ativas",format(ops.works.filter(w=>!["concluida","arquivada"].includes(w.status)).length)],["Em andamento",format(ops.works.filter(w=>w.status==="em-andamento").length)],["Prazos vencidos",format(ops.works.filter(w=>w.due_date&&w.due_date<today&&!["concluida","arquivada"].includes(w.status)).length)],["Concluídas",format(ops.works.filter(w=>w.status==="concluida").length)]]);
  const search=$("work-search").value.trim().toLocaleLowerCase("pt-BR");
  for(const w of ops.works){
    const client=crmContacts?.find(c=>c.id===w.client)?.name||"";
    if(![w.title,w.city,client].join(" ").toLocaleLowerCase("pt-BR").includes(search))continue;
    const tasks=ops.tasks.filter(t=>t.work===w.id),button=text("button",w.title);button.type="button";button.setAttribute("aria-pressed",String(w.id===workId));
    button.append(text("small",[workLabels[w.status],client,w.city,dateLabel(w.due_date),tasks.filter(t=>t.done).length+"/"+tasks.length+" etapas"].filter(Boolean).join(" · ")));
    button.onclick=()=>{if(!busy){selectWork(w.id);renderWorks()}};list.append(button);
  }
  if(!list.children.length)list.append(text("p","Nenhuma obra encontrada."));
  renderTasks();
}
function selectFinance(id){
  const item=ops?.entries.find(e=>e.id===id),form=$("finance-form");financeId=item?.id||null;
  form.reset();optionList(form.elements.work,(ops?.works||[]).map(w=>[w.id,w.title]),"Sem vínculo",item?.work||"");
  if(item){for(const key of ["kind","description","category","due_date","paid_date"])form.elements[key].value=item[key];form.elements.amount.value=(item.amount_cents/100).toFixed(2)}
  const kind=form.elements.kind;kind.disabled=false;
  if(["receivables","payables","taxes"].includes(view)){kind.value=view==="receivables"?"receita":"despesa";kind.disabled=true;}
  if(view==="taxes"){form.elements.category.value="Impostos";form.elements.category.readOnly=true}else form.elements.category.readOnly=false;
  $("finance-form-title").textContent=item?"Editar lançamento":"Novo lançamento";$("finance-delete").hidden=!item;
}
function renderFinance(){
  const list=$("finance-list"),month=$("finance-month").value||crmDay().slice(0,7),filter=$("finance-filter").value,today=crmDay();list.replaceChildren();$("finance-save").disabled=!ops;
  if(!ops){$("finance-capacity").hidden=true;list.append(text("p","Não foi possível carregar lançamentos."));return}
  const used=ops.entries.length;const capacity=$("finance-capacity");capacity.hidden=used<1600;capacity.textContent=used>=1600?`Atenção: ${format(used)} de 2.000 lançamentos cadastrados. Solicite ampliação da capacidade antes de chegar ao limite; não exclua o histórico para liberar espaço.`:"";
  const rows=ops.entries.filter(financeMatch);
  const due=rows.filter(e=>e.due_date.startsWith(month)),paid=rows.filter(e=>e.paid_date.startsWith(month));
  const total=(rows,kind)=>rows.filter(e=>e.kind===kind).reduce((sum,e)=>sum+e.amount_cents,0);
  const open=due.filter(e=>!e.paid_date);
  operationKpis("finance-kpis",[["Recebido",crmMoney(total(paid,"receita"))],["Pago",crmMoney(total(paid,"despesa"))],["Saldo realizado",crmMoney(total(paid,"receita")-total(paid,"despesa"))],["A receber",crmMoney(total(open,"receita"))],["A pagar",crmMoney(total(open,"despesa"))]]);
  for(const e of rows.filter(e=>e.due_date.startsWith(month)||e.paid_date.startsWith(month))){
    const state=e.paid_date?"paid":e.due_date<today?"late":"open";
    if(filter&&state!==filter)continue;
    const button=text("button",e.description+" · "+crmMoney(e.amount_cents));button.type="button";button.setAttribute("aria-pressed",String(e.id===financeId));
    button.append(text("small",[e.kind==="receita"?"Receita":"Despesa",e.category,state==="paid"?"Quitado "+dateLabel(e.paid_date):state==="late"?"Vencido "+dateLabel(e.due_date):"Vence "+dateLabel(e.due_date)].join(" · ")));
    button.onclick=()=>{if(!busy){selectFinance(e.id);renderFinance()}};list.append(button);
  }
  if(!list.children.length)list.append(text("p","Nenhum lançamento neste período."));
}
$("work-search").oninput=renderWorks;
$("work-new").onclick=()=>{if(!busy){selectWork();renderWorks();$("work-form").elements.title.focus()}};
$("work-form").onsubmit=run(async()=>{if(busy||!ops||!data)return;busy=true;try{const fields=Object.fromEntries(new FormData($("work-form")));if(workId)fields.id=workId;const result=await request("obras-salvar",fields);await loadOperations();if(data){selectWork(result.id);renderWorks();summarizeOperations();$("notice").textContent="Obra salva."}}finally{busy=false}});
$("task-form").onsubmit=run(async()=>{if(busy||!workId||!data)return;busy=true;try{await request("obras-tarefa",{...Object.fromEntries(new FormData($("task-form"))),work:workId});await loadOperations();if(data){$("task-form").reset();renderWorks();summarizeOperations();$("notice").textContent="Etapa adicionada."}}finally{busy=false}});
$("finance-month").value=crmDay().slice(0,7);
$("finance-month").onchange=renderFinance;$("finance-filter").onchange=renderFinance;
$("finance-new").onclick=()=>{if(!busy){selectFinance();renderFinance();$("finance-form").elements.description.focus()}};
$("finance-form").onsubmit=run(async()=>{if(busy||!ops||!data)return;busy=true;try{const fields=Object.fromEntries(new FormData($("finance-form")));fields.kind=$("finance-form").elements.kind.value;fields.amount_cents=Math.round(Number(fields.amount)*100);delete fields.amount;if(financeId)fields.id=financeId;const result=await request("financeiro-salvar",fields);await loadOperations();if(data){$("finance-month").value=fields.due_date.slice(0,7);selectFinance(result.id);renderFinance();summarizeOperations();$("notice").textContent="Lançamento salvo."}}finally{busy=false}});
$("finance-delete").onclick=run(async()=>{if(busy||!financeId||!data||!confirm("Excluir permanentemente este lançamento?"))return;busy=true;try{await request("financeiro-excluir",{id:financeId});await loadOperations();if(data){selectFinance();renderFinance();summarizeOperations();$("notice").textContent="Lançamento excluído."}}finally{busy=false}});

$("open-works").onclick=()=>{if(discardPending())showView("works",true)};
$("open-finance").onclick=()=>{if(discardPending())showView("finance",true)};

// Private management tools; uses the same session and finance ledger as the office.
const financeViews=["finance","receivables","payables","taxes"];
const managementViews=["settings","planning","contracts","pricing"];
let management=null,managementEpoch=0,quoteForProposal=null,quotedPrice=null;
const asCents=value=>Math.round(Number(value)*100);
const decimal=value=>value==null?"":(value/100).toFixed(2);
function financeMatch(e){
  if(view==="receivables")return e.kind==="receita";
  if(view==="payables")return e.kind==="despesa";
  if(view==="taxes")return e.kind==="despesa"&&e.category.trim().toLocaleLowerCase("pt-BR")==="impostos";
  return true;
}
function clearManagement(){
  managementEpoch++;management=null;quoteForProposal=null;quotedPrice=null;setManagementLoading(true);
  for(const name of managementViews)$(name).hidden=true;
  for(const id of ["management-settings","planning-form","pricing-form","proposal-convert"])$(id).reset();
  for(const id of ["planning-table","planning-balance","pricing-result","contract-list"])$(id).replaceChildren();
  $("proposal-convert-panel").hidden=true;$("pricing-proposal").disabled=true;
}
function showManagement(next){
  managementEpoch++;
  for(const name of managementViews)$(name).hidden=name!==next;
  if(financeViews.includes(next)){
    $("finance-heading").textContent=viewTitles[next];
    $("finance-description").textContent=next==="taxes"?"Registre obrigações tributárias confirmadas e seus pagamentos. A categoria Impostos é compartilhada com o caixa e o sino; nenhuma apuração é automática.":"Receitas e despesas registradas manualmente. Não movimenta contas bancárias.";
  }
  if(managementViews.includes(next))loadManagement().catch(e=>{$("notice").textContent=e.message});
}
async function loadManagement(){
  const epoch=++managementEpoch,session=data;
  if(!session||session.actor.role==="editor")return;
  management=null;setManagementLoading(true);
  try{
    const result=await request("gestao");
    if(epoch!==managementEpoch||data!==session)return;
    management=result;renderManagement();setManagementLoading(false);
  }catch(error){
    if(epoch!==managementEpoch||data!==session)return;
    for(const id of ["settings","planning","pricing","contracts"])$(id).setAttribute("aria-busy","false");
    throw error;
  }
}
function setManagementLoading(loading){
  for(const id of ["settings","planning","pricing","contracts"])$(id).setAttribute("aria-busy",String(loading));
  for(const id of ["management-settings","planning-form","pricing-form"]){
    for(const field of $(id).querySelectorAll("input,select,textarea,button"))field.disabled=loading;
  }
  if(loading){quotedPrice=null;$("pricing-proposal").disabled=true;}
}
function renderManagement(){
  if(!management)return;
  const c=management.settings,f=$("management-settings").elements;
  for(const name of ["office_name","tax_regime","tax_note","opening_date"])f[name].value=c[name];
  for(const [field,value] of [["opening",c.opening_cents],["hour",c.hour_cents],["margin",c.margin_bps],["tax",c.tax_bps]])f[field].value=decimal(value);
  const p=$("pricing-form").elements;
  if(view==="pricing"){
    p.rate.value=decimal(c.hour_cents);p.margin.value=decimal(c.margin_bps);p.tax.value=decimal(c.tax_bps);
    $("pricing-result").replaceChildren();$("pricing-proposal").disabled=true;quotedPrice=null;
  }
  if(!$("planning-form").elements.month.value)$("planning-form").elements.month.value=crmDay().slice(0,7);
  fillPlan();renderPlanning();
  const list=$("contract-list");list.replaceChildren();
  for(const item of management.contracts){
    const node=text("div",item.title);node.className="office-panel";
    node.append(text("p",item.client_name+" · "+crmMoney(item.total_cents)+" · "+item.installments+" parcela(s)"),text("small","Primeiro vencimento: "+dateLabel(item.first_due)));
    list.append(node);
  }
  if(!list.children.length)list.append(text("p","Nenhum contrato gerado."));
}
$("management-settings").onsubmit=run(async()=>{
  if(!management||busy)return;busy=true;
  const f=$("management-settings").elements,optional=name=>f[name].value===""?null:asCents(f[name].value);
  try{await request("gestao-configurar",{office_name:f.office_name.value,tax_regime:f.tax_regime.value,tax_note:f.tax_note.value,opening_date:f.opening_date.value,opening_cents:asCents(f.opening.value),hour_cents:optional("hour"),margin_bps:optional("margin"),tax_bps:optional("tax")});await loadManagement();$("notice").textContent="Configurações salvas."}finally{busy=false}
});
function fillPlan(){
  if(!management)return;
  const f=$("planning-form").elements,p=management.budget.find(b=>b.month===f.month.value);
  for(const [k,v] of [["income",p?.income_cents],["expense",p?.expense_cents],["reserve",p?.reserve_cents]])f[k].value=decimal(v??0);
  $("planning-delete").hidden=!p;
}
$("planning-form").elements.month.onchange=fillPlan;
$("planning-form").onsubmit=run(async()=>{
  if(!management||busy)return;busy=true;
  const f=$("planning-form").elements;
  try{await request("gestao-planejar",{month:f.month.value,income_cents:asCents(f.income.value),expense_cents:asCents(f.expense.value),reserve_cents:asCents(f.reserve.value)});await loadManagement();$("notice").textContent="Planejamento salvo."}finally{busy=false}
});
$("planning-delete").onclick=run(async()=>{
  if(!management||busy||!confirm("Excluir somente o planejamento deste mês?"))return;busy=true;
  try{await request("gestao-excluir-plano",{month:$("planning-form").elements.month.value});await loadManagement();$("notice").textContent="Planejamento excluído."}finally{busy=false}
});
function renderPlanning(){
  if(!management)return;
  const target=$("planning-table");target.replaceChildren();
  if(!ops){$("planning-balance").textContent="Lançamentos indisponíveis.";return}
  const c=management.settings,today=crmDay(),current=today.slice(0,7),rows=ops.entries;
  const sum=(items,kind)=>items.filter(e=>e.kind===kind).reduce((n,e)=>n+e.amount_cents,0);
  const actual=rows.filter(e=>e.paid_date&&e.paid_date>=c.opening_date&&e.paid_date<=today);
  let balance=c.opening_date&&c.opening_date<=today?c.opening_cents+sum(actual,"receita")-sum(actual,"despesa"):null;
  $("planning-balance").textContent=balance===null?"Configure a data e o saldo inicial para calcular a projeção de caixa.":"Saldo gerencial até hoje: "+crmMoney(balance)+" (não é saldo bancário confirmado).";
  const table=document.createElement("table"),head=document.createElement("thead"),body=document.createElement("tbody"),hr=document.createElement("tr");
  for(const title of ["Mês","Meta entradas","Meta saídas","Realizado líquido","Em aberto líquido","Saldo projetado","Reserva desejada"])hr.append(text("th",title));
  head.append(hr);table.append(head,body);
  for(let index=0;index<12;index++){
    const date=new Date(current+"-01T12:00:00Z");date.setUTCMonth(date.getUTCMonth()+index);const m=date.toISOString().slice(0,7);
    const actual=rows.filter(e=>e.paid_date.startsWith(m)&&e.paid_date<=today);
    const open=rows.filter(e=>!e.paid_date&&(e.due_date.startsWith(m)||index===0&&e.due_date<current+"-01"));
    const scheduled=rows.filter(e=>e.paid_date.startsWith(m)&&e.paid_date>today);
    const net=sum(open,"receita")-sum(open,"despesa")+sum(scheduled,"receita")-sum(scheduled,"despesa");
    if(balance!==null)balance+=net;
    const plan=management.budget.find(b=>b.month===m),tr=document.createElement("tr");
    for(const val of [m,plan?crmMoney(plan.income_cents):"—",plan?crmMoney(plan.expense_cents):"—",crmMoney(sum(actual,"receita")-sum(actual,"despesa")),crmMoney(net),balance===null?"—":crmMoney(balance),plan?crmMoney(plan.reserve_cents):"—"])tr.append(text("td",val));
    if(balance!==null&&(balance<0||plan&&balance<plan.reserve_cents))tr.children[5].className="negative";
    body.append(tr);
  }
  target.append(table);
}
$("derive-hour").onclick=()=>{
  const f=$("pricing-form").elements,productive=Number(f.productive.value),total=["fixed","variable","investment"].reduce((n,k)=>n+Number(f[k].value),0);
  if(!(productive>0&&total>0&&Number.isFinite(total))||["fixed","variable","investment"].some(k=>Number(f[k].value)<0)){$("notice").textContent="Informe custos e horas produtivas válidos.";return}
  f.rate.value=(total/productive).toFixed(2);$("pricing-proposal").disabled=true;quotedPrice=null;
};
$("pricing-form").oninput=()=>{$("pricing-result").replaceChildren();$("pricing-proposal").disabled=true;quotedPrice=null};
$("pricing-form").onsubmit=event=>{
  event.preventDefault();if(!management)return;const f=event.currentTarget.elements,cost=Math.round(asCents(f.rate.value)*Number(f.hours.value))+asCents(f.extra.value),margin=asCents(f.margin.value),tax=asCents(f.tax.value);
  if(!Number.isSafeInteger(cost)||cost<1||margin<0||tax<0||margin+tax>=10000){$("notice").textContent="Confira os custos e percentuais; margem e tributos devem somar menos de 100%.";return}
  const price=Math.ceil(cost*10000/(10000-margin-tax));
  if(!Number.isSafeInteger(price)||price>10000000000){$("notice").textContent="Valor acima do limite.";return}
  quotedPrice=price;operationKpis("pricing-result",[["Custo estimado",crmMoney(cost)],["Preço sugerido",crmMoney(price)],["Tributos estimados",crmMoney(Math.round(price*tax/10000))],["Lucro estimado",crmMoney(price-cost-Math.round(price*tax/10000))]]);
  $("pricing-proposal").disabled=false;
};
$("pricing-proposal").onclick=()=>{if(quotedPrice!==null&&discardPending()){quoteForProposal=quotedPrice;showView("proposals",true)}};
$("proposal-convert").onsubmit=run(async()=>{
  const p=proposalItems.find(item=>item.id===proposalId),f=$("proposal-convert").elements;
  if(busy||!p||proposalDirty||p.status!=="aceita")return;
  if(!confirm("Criar obra privada e "+f.installments.value+" parcela(s) totalizando "+crmMoney(p.total_cents)+"? Confira se ainda não foram cadastradas manualmente."))return;
  busy=true;try{await request("gestao-contratar",{proposal:p.id,total_cents:p.total_cents,installments:Number(f.installments.value),first_due:f.first_due.value});await loadOperations();summarizeOperations();await loadProposals(p.id);$("proposal-convert-panel").hidden=true;$("notice").textContent="Contrato registrado, obra e parcelas criadas."}finally{busy=false}
});
$("work-template").onclick=run(async()=>{
  if(busy||!workId||!ops)return;
  const names=["Briefing","Medição","Desenvolvimento criativo","Projeto em 3D","Modelagem de interiores","Renderização","Apresentação","Alterações","Detalhamento","Correções","Apresentação final","Caderno técnico"];
  const existing=ops.tasks.filter(t=>t.work===workId),missing=names.filter(n=>!existing.some(t=>t.title===n));
  if(existing.length+missing.length>20){$("notice").textContent="O modelo excede o limite de 20 etapas.";return}
  if(!missing.length||!confirm("Adicionar "+missing.length+" etapas padrão sem datas?"))return;
  busy=true;try{for(const title of missing)await request("obras-tarefa",{work:workId,title,due_date:""});$("notice").textContent="Etapas adicionadas."}finally{try{await loadOperations();if(data){renderWorks();summarizeOperations()}}finally{busy=false}}
});
