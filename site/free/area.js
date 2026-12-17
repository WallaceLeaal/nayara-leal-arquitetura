const $=id=>document.getElementById(id);
let data, selected, recoveryEnabled = false;
function readResetToken() {
  const prefix = "#redefinir=";
  if (!location.hash.startsWith(prefix)) return null;
  const value = location.hash.slice(prefix.length);
  history.replaceState(null, "", location.pathname);
  return value;
}
let resetToken = readResetToken();
function openReset() {
  signedOut();
  if (!recoveryEnabled || !/^[0-9a-f]{64}$/.test(resetToken)) {
    accessMode("login","Link inválido ou indisponível. Solicite um novo link.");
  } else accessMode("reset");
}
window.addEventListener("hashchange",()=>{
  resetToken = readResetToken();
  if (resetToken !== null) openReset();
});

function accessMode(mode, message = "") {
  const titles = {login:"Área da Nayara",recover:"Recuperar senha",reset:"Nova senha"};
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
  await request("redefinir-senha",{token:resetToken,password});
  accessMode("login","Senha alterada. Entre com sua nova senha.");
  $("login").elements.email.focus();
});
window.addEventListener("pagehide",()=>{
  resetToken = null;
  for (const form of ["login","recover","reset"]) $(form).reset();
});
function text(tag,value) {
  const node=document.createElement(tag);
  node.textContent=value;
  return node;
}
function signedOut() {
  $("access").hidden=false;
  $("office").hidden=true;
  data=null;
  selected=null;
  $("entry").reset();
  $("upload").reset();
  for(const id of ["numbers","daily","items","pictures"]) $(id).replaceChildren();
}
async function request(route,body) {
  const options=body ? {method:"POST",body:body instanceof Blob?body:JSON.stringify(body)}:{};
  const response=await fetch("/api/"+route,options);
  if(response.status===401) signedOut();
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
  form.elements.kind.disabled=!!selected;
  $("save").textContent=selected?"Salvar alterações":"Salvar rascunho";
  $("media").hidden=selected?.kind!=="projeto";
  $("upload").hidden=!!selected?.published;
  $("publish").hidden=!selected;
  $("publish").textContent=selected?.published?"Voltar a rascunho":"Publicar no site";
  $("pictures").replaceChildren();
  for(const f of data.photos.filter(f=>f.entry===id)){
    const img=new Image();
    img.src="/api/foto/"+f.id;
    img.alt=f.alt;
    $("pictures").append(img,text("p",f.alt));
    if(!selected.published){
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
  if(!$("activation").hidden) {
    await request("ativar",credentials);
    $("activation").hidden=true;
    $("login").elements.code.required=false;
    $("enter").textContent="Entrar no painel";
  }
  await request("login",{email:credentials.email,password:credentials.password});
  $("login").reset();
  await refresh();
});
$("days").onchange=metrics;
$("exit").onclick=run(async()=>{await request("sair",{});signedOut()});
$("add").onclick=()=>{edit();$("entry").elements.title.focus()};
$("entry").onsubmit=run(async()=>{
  const fields=Object.fromEntries(new FormData($("entry")));
  const result=await request("salvar",{...fields,id:selected?.id,kind:selected?.kind||fields.kind});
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
  $("forgot").hidden=!recoveryEnabled;
  $("activation").hidden=state.active;
  $("login").elements.code.required=!state.active;
  $("login").elements.password.minLength=14;
  $("login").elements.password.autocomplete=state.active?"current-password":"new-password";
  $("enter").textContent=state.active?"Entrar no painel":"Criar acesso do escritório";
  if (resetToken !== null) return openReset();
  if ($("login").hidden) accessMode("login");
  if(!state.active) $("notice").textContent="Primeiro acesso. Escolha o e-mail e uma senha de 14 a 128 caracteres.";
  else await refresh().catch(e=>{if(!e.message.startsWith("Entre")) throw e});
}));
