"use strict";
const C=window.NiralaCore;
const $=id=>document.getElementById(id);
let state=null, passphrase=null, demo=false, pendingRestore=null, currentQuestion=null, lastActivity=Date.now();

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
  $("mode-label").textContent=state.settings.mode==="local"?("Local model · "+state.settings.model):"Offline brain";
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
    body:JSON.stringify({model:state.settings.model,messages:[
      {role:"system",content:C.buildSystemPrompt(state)},
      ...state.messages.slice(-12).map(m=>({role:m.role,content:m.text})),
      {role:"user",content:text}]})});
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
  else if(state.settings.mode==="local"){
    try{ reply=await localModelReply(text); }
    catch(err){ reply="(Local model unreachable, offline brain answering.) "+C.brainReply(state,text).text; }
  } else { const r=C.brainReply(state,text); reply=r.text; mood=r.mood; }
  await new Promise(r=>setTimeout(r,C.typingDelayMs(reply)));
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
  if("Notification" in window && Notification.permission==="granted"){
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
