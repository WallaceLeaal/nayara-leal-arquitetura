const $=id=>document.getElementById(id);
let data, selected, recoveryEnabled = false;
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
  selected=null;
  $("team").open=false;
  $("team").hidden=true;
  $("identity").textContent="";
  $("invite").reset();
  $("entry").reset();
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
function metrics(){
  const cutoff=new Date(Date.now()-10800000-86400000*(Number($("days").value)-1)).toISOString().slice(0,10);
  const rows=data.stats.filter(r=>r.day>=cutoff);
  const labels={visita:"Visitas",pagina:"Páginas vistas",whatsapp:"WhatsApp",instagram:"Instagram",mapa:"Mapa"};
  $("numbers").replaceChildren();
  $("daily").replaceChildren();
  for(const [key,label] of Object.entries(labels)){
    const n=rows.filter(r=>r.kind===key).reduce((a,r)=>a+r.n,0);
    const card=text("div",label);
    card.append(text("strong",n));
    $("numbers").append(card);
  }
  for(const day of new Set(rows.map(r=>r.day))){
    $("daily").append(text("p",day.split("-").reverse().join("/")+" · "+rows.filter(r=>r.day===day).map(r=>labels[r.kind]+" "+r.n).join(" · ")));
  }
}
function edit(id){
  selected=data.entries.find(e=>e.id===id);
  const form=$("entry");
  form.reset();
  $("upload").reset();
  for(const key of ["kind","title","detail","link"]) if(selected) form.elements[key].value=selected[key];
  form.elements.kind.disabled=!!selected || data.actor.role==="editor";
  $("save").textContent=selected?"Salvar alterações":"Salvar rascunho";
  $("media").hidden=selected?.kind!=="projeto";
  $("upload").hidden=!!selected?.published;
  $("publish").hidden=!selected || data.actor.role==="editor";
  $("publish").textContent=selected?.published?"Voltar a rascunho":"Publicar no site";
  $("pictures").replaceChildren();
  for(const f of data.photos.filter(f=>f.entry===id)){
    const img=new Image();
    img.src="/api/foto/"+f.id;
    img.alt=f.alt;
    $("pictures").append(img,text("p",f.alt));
    if(!selected.published && data.actor.role!=="editor"){
      const b=text("button","Remover foto");
      b.onclick=run(async()=>{if(confirm("Excluir esta foto do rascunho?")){await request("remover-foto",{id:f.id});await refresh(id)}});
      $("pictures").append(b);
    }
  }
}
async function refresh(id){
  data=await request("painel");
  $("access").hidden=true;
  $("office").hidden=false;
  clearTimeout(idleTimer);
  idleTimer=setTimeout(()=>{signedOut();accessMode("login","Sessão encerrada por inatividade.")},1800000);
  const editor=data.actor.role==="editor";
  $("identity").textContent=data.actor.name+" · "+roles[data.actor.role];
  $("audience").hidden=editor;
  $("content-heading").textContent=editor?"Rascunhos de projetos":"Projetos e parceiros";
  $("add").textContent=editor?"+ Novo rascunho":"+ Novo cadastro";
  renderTeam();
  metrics();
  $("items").replaceChildren();
  for(const e of data.entries){
    const b=text("button",e.title);
    b.append(text("small",e.kind+" · "+(e.published?"Publicado":"Rascunho")));
    b.onclick=()=>{edit(e.id);$("entry").scrollIntoView({block:"nearest"})};
    $("items").append(b);
  }
  edit(id);
}
$("login").onsubmit=run(async()=>{
  const credentials=Object.fromEntries(new FormData($("login")));
  await request("login",{email:credentials.email,password:credentials.password,otp:credentials.otp});
  $("login").reset();
  await refresh();
});
$("days").onchange=metrics;
$("exit").onclick=run(async()=>{await request("sair",{});signedOut()});
$("add").onclick=()=>{edit();$("entry").elements.title.focus()};
$("entry").onsubmit=run(async()=>{
  const fields=Object.fromEntries(new FormData($("entry")));
  const result=await request("salvar",{...fields,id:selected?.id,kind:selected?.kind||$("entry").elements.kind.value});
  await refresh(result.id||selected?.id);
  $("notice").textContent="Cadastro salvo.";
});
$("publish").onclick=run(async()=>{
  await request("visibilidade",{id:selected.id,publicar:!selected.published});
  await refresh(selected.id);
  $("notice").textContent=selected.published?"Publicado.":"Retirado do site.";
});
$("upload").onsubmit=run(async()=>{
  const fields=new FormData($("upload"));
  const file=fields.get("file");
  if(file.size>15000000 || !["image/jpeg","image/png","image/webp"].includes(file.type)) throw Error("Escolha uma imagem JPEG, PNG ou WebP de até 15 MB.");
  const bitmap=await createImageBitmap(file);
  const canvas=document.createElement("canvas");
  const scale=Math.min(1,1800/Math.max(bitmap.width,bitmap.height));
  canvas.width=Math.round(bitmap.width*scale);
  canvas.height=Math.round(bitmap.height*scale);
  canvas.getContext("2d").drawImage(bitmap,0,0,canvas.width,canvas.height);
  bitmap.close();
  let blob;
  for(const q of [.87,.74,.6,.45]){
    blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/webp",q));
    if(blob && blob.size<=700000) break;
  }
  if(!blob || blob.size>700000) throw Error("Use uma imagem menor.");
  await request("foto?id="+selected.id+"&alt="+encodeURIComponent(fields.get("alt")),blob);
  await refresh(selected.id);
  $("notice").textContent="Foto salva no rascunho.";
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
  $("team").hidden=data.actor.role!=="owner";
  $("members").replaceChildren();
  $("events").replaceChildren();
  if($("team").hidden) return;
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
