"use strict";
const C=window.NiralaCore;
const $=id=>document.getElementById(id);
let state=null, passphrase=null, demo=false, pendingRestore=null, currentQuestion=null, lastActivity=Date.now();
let deviceWebGPU=null, llmBusy=false;

function esc(s){return String(s||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function setError(m){$("lock-error").textContent=m||"";}

async function persist(){
  if(!state||demo) return;
  const vault=await C.encryptVault(state,passphrase);
  localStorage.setItem("nirala-brain",JSON.stringify(vault));
}
function enterApp(){
  $("lock").hidden=true;$("app").hidden=false;
  document.documentElement.dataset.theme=state.profile.theme||"dark";
  renderAll();
}
function showPass(label,hint){
  $("lock-new").hidden=true;$("lock-pass").hidden=false;
  $("pass-label").textContent=label; if(hint)$("pass-hint").textContent=hint; $("pass").focus();
}
let passMode="create";
$("btn-create").onclick=()=>{passMode="create";showPass("Choose a passphrase for your new brain");};
$("btn-demo").onclick=()=>{demo=true;state=C.demoState();enterApp();};
$("btn-restore").onclick=()=>$("restore-file").click();
$("btn-back").onclick=()=>{$("lock-pass").hidden=true;$("lock-new").hidden=false;setError("");};
async function handleRestoreFile(file){
  try{
    const vault=JSON.parse(await file.text());
    if(vault.app!=="nirala-vault") throw new Error("That is not a .brain file.");
    pendingRestore=vault; passMode="restore";
    showPass("Enter your brain passphrase","This unlocks the .brain file you selected. It never leaves this device.");
  }catch(e){ setError(e.message); }
}
$("restore-file").onchange=e=>{if(e.target.files[0])handleRestoreFile(e.target.files[0]);};
$("btn-unlock").onclick=async()=>{
  const pass=$("pass").value;
  if(pass.length<6){setError("Use at least 6 characters.");return;}
  try{
    if(passMode==="create"){ state=C.defaultState(); passphrase=pass; demo=false; await persist(); showOnboarding(); return; }
    else if(passMode==="restore"){ state=await C.decryptVault(pendingRestore,pass); passphrase=pass; demo=false; await persist(); }
    else if(passMode==="unlock"){ const vault=JSON.parse(localStorage.getItem("nirala-brain"));
      state=await C.decryptVault(vault,pass); passphrase=pass; }
    setError(""); enterApp();
  }catch(e){ setError("Wrong passphrase, or the brain file is damaged."); }
};
if(localStorage.getItem("nirala-brain")){
  passMode="unlock"; showPass("Welcome back. Enter your passphrase","Your brain is encrypted on this device.");
  const b=document.createElement("button"); b.className="ghost big"; b.textContent="Start fresh instead (keeps old brain until you create a new one)";
  b.onclick=()=>{$("lock-pass").hidden=true;$("lock-new").hidden=false;}; $("lock-pass").appendChild(b);
}

/* navigation */
$("nav").addEventListener("click",e=>{
  const btn=e.target.closest("button[data-view]"); if(!btn)return;
  document.querySelectorAll("#nav button").forEach(x=>x.classList.toggle("active",x===btn));
  document.querySelectorAll(".view").forEach(v=>v.classList.toggle("active",v.id==="view-"+btn.dataset.view));
  renderAll();
});

/* chat */
function renderMessages(){
  $("messages").innerHTML=state.messages.map(m=>
    `<div class="msg ${m.role}">${esc(m.text)}${m.learned?`<span class="learned">Remembered: ${esc(m.learned)}</span>`:""}</div>`).join("");
  $("messages").scrollTop=$("messages").scrollHeight;
  $("companion-name").textContent=state.profile.companionName;
  $("mode-label").textContent=state.settings.mode==="local"?("Ollama · "+state.settings.model)
    :state.settings.mode==="webllm"?("Built-in LLM · "+C.webModelById(state.settings.webModel).name.split("—")[1].trim())
    :"Scripted brain (download LLM for real chat)";
  renderLLMBanner();
  $("vent-toggle").checked=!!state.settings.ventMode;
}
function maybeQuestion(){
  const q=C.nextQuestion(state);
  if(!q||state.messages.length% (state.settings.questionEvery||4)!==0){$("question-card").hidden=true;return;}
  currentQuestion=q;
  $("question-text").textContent=(state.profile.language==="bn"?q.bn:q.q);
  $("question-card").hidden=false; state.stats.questionsAsked+=1;
}
$("q-skip").onclick=async()=>{if(currentQuestion)C.skipQuestion(state,currentQuestion);$("question-card").hidden=true;await persist();};
$("q-answer").onclick=()=>{$("input").focus();$("input").placeholder=$("question-text").textContent;};

async function localModelReply(text){
  const v=C.validateLocalEndpoint(state.settings.endpoint);
  if(!v.ok) throw new Error(v.reason);
  const res=await fetch(v.url+"/chat/completions",{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({model:state.settings.model,messages:C.llmMessages(state,text)})});
  if(!res.ok) throw new Error("Local model returned "+res.status);
  const data=await res.json();
  return data.choices[0].message.content;
}
$("composer").onsubmit=async e=>{
  e.preventDefault();
  const text=$("input").value.trim(); if(!text)return;
  $("input").value=""; lastActivity=Date.now();
  // answering a gentle question?
  let learned=[];
  if(currentQuestion && !$("question-card").hidden){
    const r=C.answerQuestion(state,currentQuestion,text);
    if(r.ok) learned.push(r.memory); currentQuestion=null; $("question-card").hidden=true;
  }
  learned=learned.concat(C.learnFromMessage(state,text));
  C.learnMutual(state,text);
  state.messages.push({role:"user",text,at:new Date().toISOString()});
  state.stats.chats+=1; renderMessages();
  const typing=document.createElement("div"); typing.className="msg assistant"; typing.id="typing";
  typing.textContent=state.profile.companionName+" is typing…";
  $("messages").appendChild(typing); $("messages").scrollTop=$("messages").scrollHeight;
  const selfNow=C.selfStateAt(state);
  $("mood-label").textContent=state.profile.companionName+" feels "+selfNow.mood+" · AI companion, not a human";
  let reply,mood="calm";
  if(/^\/research\s+/i.test(text)){
    const topic=text.replace(/^\/research\s+/i,"");
    if(!state.settings.onlineResearch){ reply="Online research is off. Turn it on in Privacy if you want me to look things up. I stay fully offline by default."; }
    else if(!confirm("Go online to research this topic only?\n\n"+C.sanitizeQuery(state,topic)+"\n\nNo personal data will be sent.")){
      reply="Okay, staying offline. Nothing was sent anywhere.";
    } else {
      $("net-label").textContent="Online research…";
      try{
        const q=C.sanitizeQuery(state,topic);
        const r=await fetch("https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&exintro=1&format=json&origin=*&titles="+encodeURIComponent(q));
        const data=await r.json(); const pages=data.query.pages; const page=Object.values(pages)[0];
        if(page&&page.extract){
          const src="https://en.wikipedia.org/wiki/"+encodeURIComponent(page.title.replace(/ /g,"_"));
          const sum=C.researchSummary(q,page.extract,src);
          reply=sum.summary+"\nSource: "+src;
          if(confirm("Save this to memory?")){ C.addMemory(state,{...sum.memoryCandidate,source:"research-approved"}); }
        } else reply="I could not find a clear result for that topic.";
      }catch(e){ reply="Online lookup failed. Back to offline, nothing personal was sent."; }
      $("net-label").textContent="Offline ready";
    }
    const tEl2=$("typing"); if(tEl2)tEl2.remove();
    state.messages.push({role:"assistant",text:reply,at:new Date().toISOString()});
    renderMessages(); await persist(); return;
  }
  if(C.crisisCheck(text)){ reply=C.crisisReply(state.profile.language); mood="crisis"; }
  else if(state.settings.mode==="webllm"){
    try{
      if(!window.NiralaLLM.isLoaded()){
        typing.textContent="Loading the LLM on this device…";
        await downloadWebModel(p=>{ typing.textContent="Downloading model… "+p.percent+"% ("+p.loadedMB+"/"+p.totalMB+" MB)"; });
      }
      typing.textContent="";
      reply=await window.NiralaLLM.generate(C.llmMessages(state,text),partial=>{ typing.textContent=partial; $("messages").scrollTop=$("messages").scrollHeight; });
      if(!reply) reply=C.brainReply(state,text).text;
    }catch(err){
      reply="(LLM could not load on this device: "+err.message+" — scripted brain answering. Try the Fast model in Brain & Models.) "+C.brainReply(state,text).text;
    }
  }
  else if(state.settings.mode==="local"){
    try{ reply=await localModelReply(text); }
    catch(err){ reply="(Local model unreachable, offline brain answering.) "+C.brainReply(state,text).text; }
  } else { const r=C.brainReply(state,text); reply=r.text; mood=r.mood; }
  if(state.settings.mode!=="webllm") await new Promise(r=>setTimeout(r,C.typingDelayMs(reply)));
  const tEl=$("typing"); if(tEl)tEl.remove();
  if(/haha|lol|হাসি/.test(text)) C.evolveSelf(state,"shared-laugh");
  if(text.length>180) C.evolveSelf(state,"deep-talk");
  state.messages.push({role:"assistant",text:reply,at:new Date().toISOString(),
    learned:learned.length?learned.map(m=>m.key+": "+m.value).join("; "):undefined});
  $("mood-label").textContent="Mood: "+mood+" · AI companion, not a human";
  renderMessages(); maybeQuestion(); await persist();
};
$("vent-toggle").onchange=async e=>{state.settings.ventMode=e.target.checked;await persist();};
$("btn-lang").onclick=async()=>{state.profile.language=state.profile.language==="bn"?"en":"bn";
  $("btn-lang").textContent=state.profile.language==="bn"?"English":"বাংলা";await persist();};
$("btn-theme").onclick=async()=>{state.profile.theme=state.profile.theme==="dark"?"light":"dark";
  document.documentElement.dataset.theme=state.profile.theme;await persist();};
$("btn-voice").onclick=()=>{
  const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!SR){alert("Voice input is not supported in this browser. Chrome works best.");return;}
  const rec=new SR(); rec.lang=state.profile.language==="bn"?"bn-BD":"en-US";
  rec.onresult=e=>{$("input").value=e.results[0][0].transcript;$("composer").requestSubmit();};
  rec.start();
};

/* memory */
function renderMemory(){
  const q=$("memory-search").value||"";
  const list=q?C.searchMemories(state,q):state.memories.slice().reverse();
  $("memory-list").innerHTML=list.length?list.map(m=>
    `<div class="mem"><b>${esc(C.CATEGORY_LABELS[m.category])}</b> ${m.key?esc(m.key)+": ":""}${esc(m.value)}
     <small>${esc(m.source)} · ${esc(String(m.updatedAt).slice(0,10))}${m.history&&m.history.length?" · updated "+m.history.length+"x":""}</small>
     <button data-edit="${m.id}">Edit</button> <button data-del="${m.id}">Forget</button></div>`).join("")
    :"<p class='hint'>Nothing remembered yet. Talk to Nirala, it learns slowly.</p>";
  const mutual=C.ensureMutual(state);
  if(mutual.moments.length||mutual.jokes.length||mutual.sharedGoals.length){
    $("memory-list").innerHTML+=`<div class="mem"><b>Our shared world</b>
      ${mutual.moments.map(m=>"<small>Moment: "+esc(m.text)+"</small>").join("")}
      ${mutual.jokes.map(m=>"<small>Inside joke: "+esc(m.text)+"</small>").join("")}
      ${mutual.sharedGoals.map(m=>"<small>Shared goal: "+esc(m.text)+"</small>").join("")}</div>`;
  }
}
$("memory-search").oninput=renderMemory;
$("memory-list").addEventListener("click",async e=>{
  const del=e.target.dataset.del, ed=e.target.dataset.edit;
  if(del){C.deleteMemory(state,del);renderMemory();await persist();}
  if(ed){const m=state.memories.find(x=>x.id===ed);const v=prompt("Edit memory",m.value);
    if(v){C.updateMemory(state,ed,v);renderMemory();await persist();}}
});
$("memory-add").onsubmit=async e=>{e.preventDefault();
  const r=C.addMemory(state,{category:$("mem-cat").value,key:$("mem-key").value,value:$("mem-value").value,source:"manual"});
  if(!r.ok) alert("Not saved: "+r.reason+" (check Privacy consent toggles)");
  $("mem-key").value="";$("mem-value").value="";renderMemory();await persist();};

/* timeline + journal */
function renderTimeline(){
  $("timeline-list").innerHTML=C.timeline(state).map(t=>
    `<div class="tl"><small>${esc(String(t.at).slice(0,10))} · ${esc(t.type)}</small>${esc(t.text)}</div>`).join("")
    ||"<p class='hint'>Your story together will appear here.</p>";
}
function renderJournal(){
  $("streak").textContent="Check-in streak: "+C.checkinStreak(state)+" day(s)";
  $("journal-list").innerHTML=state.journal.slice().reverse().map(j=>
    `<div class="jr"><small>${esc(String(j.at).slice(0,10))} · ${esc(j.mood)}</small><br>${esc(j.text)}</div>`).join("");
}
$("mood-range").oninput=e=>$("mood-val").textContent=e.target.value;
$("btn-checkin").onclick=async()=>{C.addCheckin(state,$("mood-range").value,$("checkin-note").value);
  $("checkin-note").value="";renderJournal();await persist();};
$("journal-add").onsubmit=async e=>{e.preventDefault();
  if($("journal-text").value.trim())C.addJournal(state,$("journal-text").value);
  $("journal-text").value="";renderJournal();await persist();};

/* models + brain file */
function renderModels(){
  const ram=navigator.deviceMemory||0;
  $("tier-list").innerHTML=C.TIERS.map(t=>
    `<div class="card"><b>${esc(t.name)}</b><p class="hint">${esc(t.ram)} · Download ${esc(t.download)}${t.model?" · "+esc(t.model):""}<br>${esc(t.note)}${ram&&C.tierForRam(ram).id===t.id?"<br><b>Suggested for this device.</b>":""}</p></div>`).join("");
  $("provider").innerHTML=C.PROVIDERS.map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join("");
  $("endpoint").value=state.settings.endpoint; $("model").value=state.settings.model;
  $("web-model").innerHTML=C.WEB_MODELS.map(m=>`<option value="${m.id}">${esc(m.name)}</option>`).join("");
  $("web-model").value=state.settings.webModel||"qwen3-06";
  $("gguf-model").innerHTML=C.GGUF_MODELS.map(m=>`<option value="${m.id}">${esc(m.name)} · ${m.sizeMB} MB</option>`).join("");
  $("gguf-model").value=state.settings.ggufModel||"gguf-mid";
  renderWebModelInfo(); renderGGUF();
}
$("provider").onchange=e=>{const p=C.PROVIDERS.find(x=>x.id===e.target.value);
  if(p&&p.endpoint)$("endpoint").value=p.endpoint;
  $("model-status").textContent=p?("Setup: "+p.install):"";};
$("btn-test-model").onclick=async()=>{
  const v=C.validateLocalEndpoint($("endpoint").value);
  if(!v.ok){$("model-status").textContent=v.reason;return;}
  try{ const r=await fetch(v.url+"/models"); $("model-status").textContent=r.ok?"Connected. Local model is reachable on this device.":"Reached server, status "+r.status; }
  catch(e){ $("model-status").textContent="Cannot reach local model. Is Ollama/LM Studio running? Offline brain still works."; }
};
$("btn-use-model").onclick=async()=>{
  const v=C.validateLocalEndpoint($("endpoint").value);
  if(!v.ok){$("model-status").textContent=v.reason;return;}
  state.settings.mode="local";state.settings.endpoint=v.url;state.settings.model=$("model").value;
  $("model-status").textContent="Using local model "+state.settings.model+". Still fully on this device.";
  renderMessages();await persist();};
$("btn-use-offline").onclick=async()=>{state.settings.mode="offline";
  $("model-status").textContent="Offline brain active. No download needed.";renderMessages();await persist();};
function download(name,content,type){
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([content],{type:type||"application/json"}));
  a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
$("btn-backup").onclick=async()=>{
  const pass=demo?prompt("Demo brain: choose a passphrase for the .brain file"):passphrase;
  if(!pass)return;
  const vault=await C.encryptVault(state,pass);
  download("nirala.brain",JSON.stringify(vault,null,2));
};
$("btn-restore2").onclick=()=>$("restore-file2").click();
$("restore-file2").onchange=e=>{if(e.target.files[0]){ $("app").hidden=true;$("lock").hidden=false;handleRestoreFile(e.target.files[0]); }};


/* built-in LLM engine */
async function detectWebGPU(){
  if(deviceWebGPU===null) deviceWebGPU=await window.NiralaLLM.hasWebGPU();
  return deviceWebGPU;
}
async function currentPlan(){
  return C.webModelPlan(state.settings.webModel||"qwen3-06", await detectWebGPU());
}
async function renderLLMBanner(){
  const banner=$("llm-banner"); if(!banner||!state) return;
  const plan=await currentPlan();
  if(state.settings.mode==="webllm"&&window.NiralaLLM.isLoaded()){ banner.hidden=true; return; }
  banner.hidden=false;
  const cached=await window.NiralaLLM.isCached(plan.model.repo);
  $("llm-banner-text").textContent=state.settings.mode==="webllm"
    ?(cached?"Model is cached on this device. Tap to load it and chat for real, offline."
            :"Model will download once (~"+plan.sizeMB+" MB), then chat fully offline.")
    :"Right now replies are scripted. Download the real LLM (~"+plan.sizeMB+" MB, one time) and Nirala will actually think — offline after download, memory included.";
  $("btn-llm-download").textContent=cached?"Load LLM & chat":"Download LLM ("+plan.sizeMB+" MB)";
}
async function renderWebModelInfo(){
  if(!state) return;
  const plan=await currentPlan();
  const cached=await window.NiralaLLM.isCached(plan.model.repo);
  $("web-model-info").innerHTML=esc(plan.model.note)+"<br>Download: <b>~"+plan.sizeMB+" MB</b> · Needs: "+esc(plan.model.ram)+
    "<br>This device: <b>"+(plan.device==="webgpu"?"WebGPU (fast)":"WASM fallback (slower, still works)")+"</b>"+
    (navigator.deviceMemory?" · ~"+navigator.deviceMemory+" GB RAM reported":"")+
    (cached?"<br><b>Already downloaded on this device — loads offline.</b>":"");
  if(!llmBusy) $("web-model-status").textContent=window.NiralaLLM.isLoaded()
    ?"LLM loaded and active. Chat is fully on-device."
    :(state.settings.mode==="webllm"?"LLM selected. It loads on first message or via the button above."
    :"Scripted brain active until you download a model.");
  renderLLMBanner();
}
function setProgress(p){
  for(const [wrap,bar] of [["llm-progress-wrap","llm-progress"],["web-progress-wrap","web-progress"]]){
    $(wrap).hidden=false; $(bar).style.width=p.percent+"%";
  }
  $("web-model-status").textContent="Downloading model… "+p.percent+"% ("+p.loadedMB+" / "+p.totalMB+" MB) — one time, then offline.";
}
async function downloadWebModel(onProgress){
  const plan=await currentPlan();
  llmBusy=true;
  try{
    await window.NiralaLLM.load(plan,p=>{ setProgress(p); if(onProgress)onProgress(p); });
    state.settings.mode="webllm";
    $("web-model-status").textContent="LLM ready. Real chat, fully on this device, offline from now on.";
    renderMessages(); await persist();
  } finally {
    llmBusy=false;
    $("llm-progress-wrap").hidden=true; $("web-progress-wrap").hidden=true;
    renderWebModelInfo();
  }
}
$("btn-llm-download").onclick=async()=>{
  $("btn-llm-download").disabled=true;
  try{ await downloadWebModel(); }
  catch(e){ $("llm-banner-text").textContent="Download/load failed: "+e.message+" — check connection and free space, or pick the Fast model in Brain & Models."; }
  $("btn-llm-download").disabled=false;
};
$("btn-web-download").onclick=async()=>{
  $("btn-web-download").disabled=true;
  try{ await downloadWebModel(); }
  catch(e){ $("web-model-status").textContent="Download/load failed: "+e.message+" — check connection/free space, or try the Fast model."; }
  $("btn-web-download").disabled=false;
};
$("web-model").onchange=async e=>{ state.settings.webModel=e.target.value; renderWebModelInfo(); await persist(); };
$("btn-web-clear").onclick=async()=>{
  await window.NiralaLLM.clearCache();
  if(state.settings.mode==="webllm") state.settings.mode="offline";
  $("web-model-status").textContent="Downloaded model deleted from this device. Scripted brain active.";
  renderMessages(); renderWebModelInfo(); await persist();
};
/* Ollama auto-detect + one-click pull */
$("btn-ollama-detect").onclick=async()=>{
  $("model-status").textContent="Looking for Ollama on this device…";
  try{
    const r=await fetch("http://127.0.0.1:11434/api/tags");
    const data=await r.json();
    const names=(data.models||[]).map(m=>m.name);
    if(names.length){ $("model").value=names[0];
      $("model-status").textContent="Ollama found. Models: "+names.join(", ")+" — tap Use local model.";
    } else $("model-status").textContent="Ollama is running but no model pulled yet. Tap Pull model in Ollama.";
    $("endpoint").value="http://127.0.0.1:11434/v1";
  }catch(e){
    $("model-status").textContent="Ollama not reachable. Install it from ollama.com and keep it running; if the browser blocks it, set OLLAMA_ORIGINS=* and restart Ollama. The built-in LLM above needs none of this.";
  }
};
$("btn-ollama-pull").onclick=async()=>{
  const name=$("model").value||"llama3.2:3b";
  $("model-status").textContent="Pulling "+name+" in Ollama…";
  try{
    const r=await fetch("http://127.0.0.1:11434/api/pull",{method:"POST",
      headers:{"Content-Type":"application/json"},body:JSON.stringify({name,stream:true})});
    const reader=r.body.getReader(); const dec=new TextDecoder(); let buf="";
    for(;;){ const {done,value}=await reader.read(); if(done)break;
      buf+=dec.decode(value,{stream:true});
      const lines=buf.split("\n"); buf=lines.pop();
      for(const line of lines){ if(!line.trim())continue;
        try{ const j=JSON.parse(line);
          $("model-status").textContent="Ollama pull: "+(j.status||"")+
            (j.total?" "+Math.round((j.completed||0)/j.total*100)+"%":"");
        }catch(e){}
      }
    }
    $("model-status").textContent="Model "+name+" ready in Ollama. Tap Use local model.";
  }catch(e){
    $("model-status").textContent="Pull failed (Ollama not running or browser blocked). Run in terminal: ollama pull "+name;
  }
};


/* GGUF manager + hardware recommendation */
async function hardwareInfo(){
  let storageFreeMB=0;
  try{ const est=await navigator.storage.estimate();
    if(est.quota) storageFreeMB=Math.round((est.quota-(est.usage||0))/1048576);
  }catch(e){}
  return {ramGB:navigator.deviceMemory||0, webgpu:await detectWebGPU(),
    mobile:/Android|iPhone|iPad/i.test(navigator.userAgent), storageFreeMB,
    cores:navigator.hardwareConcurrency||0};
}
async function renderGGUF(){
  if(!state) return;
  const hw=await hardwareInfo();
  const rec=C.recommendModels(hw);
  $("hw-label").innerHTML="This device: "+esc(rec.reason)+(hw.cores?" · "+hw.cores+" CPU threads":"")+
    (hw.storageFreeMB?" · ~"+hw.storageFreeMB+" MB storage free":"")+
    "<br>Recommended for you: <b>"+esc(C.ggufById(rec.ggufId).name)+"</b> (GGUF) / <b>"+
    esc(C.webModelById(rec.webModelId).name)+"</b> (built-in). You can override below.";
  if(!state.settings.ggufModel){ state.settings.ggufModel=rec.ggufId; $("gguf-model").value=rec.ggufId; }
  const m=C.ggufById($("gguf-model").value);
  let cached=false;
  try{ const c=await caches.open("nirala-gguf"); cached=!!(await c.match(C.ggufUrl(m))); }catch(e){}
  $("gguf-info").innerHTML=esc(m.note)+"<br>File: <code>"+esc(m.file)+"</code> · "+m.sizeMB+" MB · RAM "+m.ramGB+" GB+ · Context "+m.context+
    "<br>Source: huggingface.co/"+esc(m.repo)+" · SHA-256 <code>"+esc(m.sha256.slice(0,16))+"…</code>"+
    (cached?"<br><b>Downloaded and cached on this device.</b>":"");
}
$("gguf-model").onchange=async e=>{ state.settings.ggufModel=e.target.value; renderGGUF(); await persist(); };
$("btn-gguf-download").onclick=async()=>{
  const m=C.ggufById($("gguf-model").value);
  const hw=await hardwareInfo();
  if(hw.storageFreeMB&&hw.storageFreeMB<m.sizeMB*1.2){
    $("gguf-status").textContent="Not enough free storage ("+hw.storageFreeMB+" MB free, need ~"+Math.round(m.sizeMB*1.2)+" MB). Pick a smaller tier.";
    return;
  }
  $("btn-gguf-download").disabled=true;
  $("gguf-progress-wrap").hidden=false;
  try{
    const res=await fetch(C.ggufUrl(m));
    if(!res.ok) throw new Error("HTTP "+res.status);
    const total=Number(res.headers.get("content-length"))||m.sizeMB*1048576;
    const reader=res.body.getReader(); const chunks=[]; let loaded=0;
    for(;;){ const {done,value}=await reader.read(); if(done)break;
      chunks.push(value); loaded+=value.length;
      const pct=C.downloadPercent(loaded,total);
      $("gguf-progress").style.width=pct+"%";
      $("gguf-status").textContent="Downloading "+m.file+"… "+pct+"% ("+Math.round(loaded/1048576)+"/"+Math.round(total/1048576)+" MB)";
    }
    const blob=new Blob(chunks,{type:"application/octet-stream"});
    try{ const c=await caches.open("nirala-gguf");
      await c.put(C.ggufUrl(m),new Response(blob.slice(0),{headers:{"Content-Type":"application/octet-stream"}}));
    }catch(e){}
    const a=document.createElement("a"); a.href=URL.createObjectURL(blob); a.download=m.file; a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),4000);
    $("gguf-status").textContent="GGUF downloaded ("+Math.round(blob.size/1048576)+" MB) and cached. Load it in llama.cpp/Ollama (ollama create nirala -f Modelfile with FROM ./"+m.file+"), or keep using the built-in engine here. Offline now.";
  }catch(e){
    $("gguf-status").textContent="Download failed: "+e.message+" — direct link: "+C.ggufUrl(m);
  }
  $("gguf-progress-wrap").hidden=true; $("btn-gguf-download").disabled=false; renderGGUF();
};
$("btn-gguf-own").onclick=()=>$("gguf-file").click();
$("gguf-file").onchange=e=>{
  const f=e.target.files[0]; if(!f)return;
  if(!f.name.toLowerCase().endsWith(".gguf")){ $("gguf-status").textContent="That is not a .gguf file."; return; }
  $("gguf-status").textContent="Your GGUF: "+f.name+" ("+Math.round(f.size/1048576)+" MB). Load it in llama.cpp/Ollama on desktop/Android; in this browser the built-in Qwen3 engine gives the same chat. File stays on your device — nothing uploaded.";
};
$("btn-gguf-delete").onclick=async()=>{
  try{ await caches.delete("nirala-gguf"); }catch(e){}
  $("gguf-status").textContent="Cached GGUF deleted from this device.";
  renderGGUF();
};

/* privacy */
function renderProactive(){
  const p=C.ensureProactive(state);
  $("pro-enabled").checked=p.enabled; $("pro-freq").value=p.frequency;
  $("pro-quiet-start").value=p.quietStart; $("pro-quiet-end").value=p.quietEnd;
  $("pro-cats").innerHTML=Object.keys(p.categories).map(c=>
    `<label class="switch"><input type="checkbox" data-procat="${c}" ${p.categories[c]?"checked":""}> ${c}</label>`).join("");
  $("btn-pause").textContent=p.paused?"Resume proactive":"Pause proactive";
}
function renderPrivacy(){ renderProactive(); $("online-toggle").checked=!!state.settings.onlineResearch;
  $("autolock").value=state.settings.autoLockMin;
  $("ask-questions").checked=!!state.settings.askQuestions;
  $("consent-list").innerHTML=C.CATEGORIES.map(c=>
    `<label class="switch"><input type="checkbox" data-consent="${c}" ${state.consent[c]?"checked":""}> ${esc(C.CATEGORY_LABELS[c])}</label>`).join("");
}
$("consent-list").addEventListener("change",async e=>{
  const c=e.target.dataset.consent; if(c){state.consent[c]=e.target.checked;await persist();}});
$("ask-questions").onchange=async e=>{state.settings.askQuestions=e.target.checked;await persist();};
$("autolock").onchange=async e=>{state.settings.autoLockMin=Number(e.target.value)||15;await persist();};
$("btn-export").onclick=()=>download("nirala-memories.json",JSON.stringify(state.memories,null,2));
$("btn-panic").onclick=async()=>{
  if(!confirm("Delete EVERYTHING on this device? This cannot be undone."))return;
  localStorage.removeItem("nirala-brain"); state=null; passphrase=null; location.reload();};
$("btn-lock").onclick=()=>{state=null;passphrase=null;location.reload();};
setInterval(()=>{ if(state&&!demo&&Date.now()-lastActivity>(state.settings.autoLockMin||15)*60000) location.reload(); },30000);
document.addEventListener("pointerdown",()=>lastActivity=Date.now());

function renderAll(){
  if(!state)return;
  $("mem-cat").innerHTML=C.CATEGORIES.map(c=>`<option value="${c}">${esc(C.CATEGORY_LABELS[c])}</option>`).join("");
  renderMessages();renderMemory();renderTimeline();renderJournal();renderModels();renderPrivacy();renderAccess();
}
if("serviceWorker" in navigator && location.protocol.startsWith("http")){
  navigator.serviceWorker.register("sw.js").catch(()=>{});
}
if(new URLSearchParams(location.search).get("demo")==="1"){ demo=true; state=C.demoState(); enterApp(); }

/* proactive local messaging */
async function proactiveTick(){
  if(!state) return;
  const now=new Date();
  if(!C.proactiveDue(state,now).due) return;
  const lastUser=[...state.messages].reverse().find(m=>m.role==="user");
  const msg=C.proactiveMessage(state,now,lastUser?lastUser.at:null);
  if(!msg) return;
  state.messages.push({role:"assistant",text:msg.text,at:msg.at,proactive:msg.category});
  C.markProactiveSent(state,now); renderMessages(); await persist();
  const LN=window.Capacitor&&window.Capacitor.Plugins&&window.Capacitor.Plugins.LocalNotifications;
  if(LN){ try{ await LN.schedule({notifications:[{id:Date.now()%100000,title:state.profile.companionName,body:msg.text}]}); }catch(e){} }
  else if("Notification" in window && Notification.permission==="granted"){
    try{ new Notification(state.profile.companionName,{body:msg.text,icon:"icon-192.png"}); }catch(e){}
  }
}
setInterval(proactiveTick,60000);
$("pro-enabled").onchange=async e=>{C.ensureProactive(state).enabled=e.target.checked;await persist();};
$("pro-freq").onchange=async e=>{C.ensureProactive(state).frequency=e.target.value;await persist();};
$("pro-quiet-start").onchange=async e=>{C.ensureProactive(state).quietStart=Number(e.target.value);await persist();};
$("pro-quiet-end").onchange=async e=>{C.ensureProactive(state).quietEnd=Number(e.target.value);await persist();};
$("pro-cats").addEventListener("change",async e=>{const c=e.target.dataset.procat;
  if(c){C.ensureProactive(state).categories[c]=e.target.checked;await persist();}});
$("btn-snooze").onclick=async()=>{C.snoozeProactive(state,4);await persist();alert("Snoozed for 4 hours.");};
$("btn-pause").onclick=async()=>{const p=C.ensureProactive(state);p.paused=!p.paused;renderProactive();await persist();};
$("btn-notify").onclick=async()=>{
  const LN=window.Capacitor&&window.Capacitor.Plugins&&window.Capacitor.Plugins.LocalNotifications;
  if(LN){ const r=await LN.requestPermissions();
    alert(r.display==="granted"?"Notifications on. Nirala can check in on this phone.":"Notifications not granted; in-app messages still work.");
    return; }
  if(!("Notification" in window)){alert("Notifications not supported in this browser.");return;}
  const r=await Notification.requestPermission();
  alert(r==="granted"?"Notifications on. Nirala can check in locally.":"Notifications not granted; in-app messages still work.");
};

$("online-toggle").onchange=async e=>{state.settings.onlineResearch=e.target.checked;
  $("net-label").textContent=e.target.checked?"Online research allowed (consent each time)":"Offline ready";
  await persist();};

/* agent mode */
let grantedDir=null, grantedName="", undoSnapshots=[], agentActivity=[];
function agentLog(text){ agentActivity.unshift(new Date().toLocaleTimeString()+" — "+text);
  $("agent-activity").innerHTML=agentActivity.slice(0,30).map(x=>`<div class="tl">${esc(x)}</div>`).join(""); }
$("btn-grant").onclick=async()=>{
  if(!window.showDirectoryPicker){ alert("Folder access needs Chrome/Edge or the desktop app. You can still plan tasks and check commands."); return; }
  try{ grantedDir=await window.showDirectoryPicker(); grantedName=grantedDir.name;
    $("grant-label").textContent="Granted: "+grantedName+" (only this folder)";
    agentLog("Folder granted: "+grantedName); await listAgentFiles("");
  }catch(e){ agentLog("Folder grant cancelled"); }
};
async function walkDir(dir,prefix,query,out){
  for await (const entry of dir.values()){
    const path=prefix?prefix+"/"+entry.name:entry.name;
    if(C.isSecretPath(path)) continue;
    if(entry.kind==="directory"){ if(out.length<200) await walkDir(entry,path,query,out); }
    else if(!query||path.toLowerCase().includes(query.toLowerCase())) out.push(path);
    if(out.length>=200) return;
  }
}
async function listAgentFiles(query){
  if(!grantedDir) return;
  const out=[]; await walkDir(grantedDir,"",query,out);
  $("agent-files").innerHTML=out.map(p=>`<div class="mem"><button data-file="${esc(p)}">${esc(p)}</button></div>`).join("")
    ||"<p class='hint'>No matching files (secret files are hidden).</p>";
}
$("agent-search").oninput=e=>listAgentFiles(e.target.value);
$("agent-files").addEventListener("click",async e=>{
  const path=e.target.dataset.file; if(!path||!grantedDir)return;
  const guard=C.guardPath("/"+grantedName,path);
  if(!guard.ok){alert("Blocked: "+guard.reason);return;}
  let dir=grantedDir; const parts=path.split("/");
  for(const part of parts.slice(0,-1)) dir=await dir.getDirectoryHandle(part);
  const fh=await dir.getFileHandle(parts.at(-1)); const file=await fh.getFile();
  const text=await file.text();
  $("agent-path").value=path; $("agent-old").value=text; $("agent-new").value=text;
  agentLog("Opened "+path);
});
$("btn-plan").onclick=()=>{
  const plan=C.planTask($("agent-goal").value||"task");
  $("agent-todos").innerHTML=plan.map(t=>`<label class="switch"><input type="checkbox"> ${esc(t.text)}</label>`).join("");
  agentLog("Planned: "+$("agent-goal").value);
  if(state.consent.work) C.addMemory(state,{category:"work",key:"agent project",value:$("agent-goal").value,source:"agent"});
  persist();
};
$("btn-diff").onclick=()=>{ $("agent-diff").textContent=C.makeDiff($("agent-old").value,$("agent-new").value); };
$("btn-apply").onclick=async()=>{
  const path=$("agent-path").value;
  const guard=C.guardPath("/"+(grantedName||"granted"),path);
  if(!guard.ok){alert("Blocked: "+guard.reason);return;}
  if(!confirm("Apply this diff to "+path+"?\n\n"+C.makeDiff($("agent-old").value,$("agent-new").value).slice(0,800))) return;
  undoSnapshots.push(C.makeSnapshot(path,$("agent-old").value));
  if(grantedDir){
    let dir=grantedDir; const parts=path.split("/");
    for(const part of parts.slice(0,-1)) dir=await dir.getDirectoryHandle(part);
    const fh=await dir.getFileHandle(parts.at(-1));
    const w=await fh.createWritable(); await w.write($("agent-new").value); await w.close();
  }
  $("agent-old").value=$("agent-new").value;
  agentLog("Applied edit to "+path+" (undo snapshot saved). Commit hint: "+C.commitMessageHint($("agent-diff").textContent));
};
$("btn-undo").onclick=async()=>{
  const snap=undoSnapshots.pop(); if(!snap){alert("Nothing to undo.");return;}
  $("agent-new").value=snap.content; agentLog("Undo prepared for "+snap.path+" — review diff and apply to restore.");
  $("agent-diff").textContent=C.makeDiff($("agent-old").value,snap.content);
};
function checkCommand(cmd){
  const r=C.classifyCommand(cmd);
  $("cmd-result").textContent=cmd+" → "+r.level.toUpperCase()+" ("+r.reason+")"+
    (r.level==="blocked"?" — Nirala will not run this.":r.needsApproval?" — approval required before running.":" — safe to run in your terminal.");
  agentLog("Command checked: "+cmd+" = "+r.level);
}
$("btn-cmd").onclick=()=>checkCommand($("agent-cmd").value);
document.querySelectorAll("[data-cmd]").forEach(b=>b.onclick=()=>{$("agent-cmd").value=b.dataset.cmd;checkCommand(b.dataset.cmd);});

/* onboarding */
function showOnboarding(){
  $("lock-new").hidden=true;$("lock-pass").hidden=true;$("lock-onboard").hidden=false;
  $("ob-lang").innerHTML=C.LANGUAGES.map(l=>`<option value="${l.id}">${esc(l.name)}</option>`).join("");
  renderSuggestions();
}
function renderSuggestions(){
  const list=C.NAME_SUGGESTIONS[$("ob-presentation").value]||[];
  $("ob-suggestions").innerHTML=list.map(n=>`<button class="ghost" data-name="${n}">${n}</button>`).join("");
}
$("ob-presentation").onchange=renderSuggestions;
$("ob-suggestions").addEventListener("click",e=>{if(e.target.dataset.name)$("ob-name").value=e.target.dataset.name;});
$("btn-onboard").onclick=async()=>{
  C.applyOnboarding(state,{presentation:$("ob-presentation").value,companionName:$("ob-name").value,
    userName:$("ob-user").value,callUser:$("ob-call").value,avatarStyle:$("ob-avatar").value,
    voice:$("ob-voice").value,language:$("ob-lang").value});
  state.messages.push({role:"assistant",text:"Hi "+(state.profile.callUser||"friend")+". I am "+state.profile.companionName+". I will learn you slowly, and fit myself to you. How is your heart today?",at:new Date().toISOString()});
  await persist(); $("lock-onboard").hidden=true; enterApp();
};
/* access center */
function renderAccess(){
  const access=C.ensureAccess(state);
  $("grant-list").innerHTML=Object.keys(access.grants).map(k=>
    `<label class="switch"><input type="checkbox" data-grant="${k}" ${access.grants[k]?"checked":""}> ${k}</label>`).join("");
  $("mcp-list").innerHTML=access.servers.map(srv=>
    `<div class="mem"><b>${esc(srv.name)}</b> ${esc(srv.transport)} · approval ${esc(srv.approval)} · ${srv.enabled?"enabled":"disabled"}
     <small>${esc(srv.command||srv.url)}</small>
     <button data-mcp-toggle="${srv.id}">${srv.enabled?"Disable":"Enable"}</button></div>`).join("")
    ||"<p class='hint'>No MCP servers yet.</p>";
  $("access-log").innerHTML=access.log.slice(-20).reverse().map(l=>
    `<div class="tl"><small>${esc(String(l.at).slice(0,19))}</small> ${esc(l.event)}</div>`).join("");
  $("personality-snapshot").textContent=C.personalitySnapshot(state).summary;
}
$("grant-list").addEventListener("change",async e=>{const k=e.target.dataset.grant;
  if(k){C.ensureAccess(state).grants[k]=e.target.checked;
    C.ensureAccess(state).log.push({at:new Date().toISOString(),event:(e.target.checked?"granted:":"revoked:")+k});
    renderAccess();await persist();}});
$("btn-mcp-add").onclick=async()=>{
  const transport=$("mcp-transport").value; const val=$("mcp-command").value;
  const r=C.addMcpServer(state,{name:$("mcp-name").value,transport,
    command:transport==="stdio"?val:"",url:transport==="stdio"?"":val,approval:$("mcp-approval").value});
  if(!r.ok) alert("Not added: "+r.reason);
  renderAccess(); await persist();
};
$("mcp-list").addEventListener("click",async e=>{const id=e.target.dataset.mcpToggle;
  if(id){const srv=C.ensureAccess(state).servers.find(x=>x.id===id);
    C.setMcpEnabled(state,id,!srv.enabled);renderAccess();await persist();}});
