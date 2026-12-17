"use strict";
/* Nirala core — fully local companion brain, memory, vault crypto.
   No network code lives in this file. The only optional network target in
   the whole app is a user-configured localhost LLM endpoint (see
   validateLocalEndpoint), enforced here. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.NiralaCore = factory();
})(typeof self !== "undefined" ? self : this, function () {

  const CATEGORIES = ["identity","people","preferences","routines","goals","dates","feelings","stories","health","work"];
  const CATEGORY_LABELS = {identity:"Identity",people:"People in your life",preferences:"Preferences",routines:"Routines",goals:"Goals & dreams",dates:"Important dates",feelings:"Feelings",stories:"Stories",health:"Health notes",work:"Study & work"};

  let seq = 0;
  function uid(prefix){ seq+=1; return (prefix||"m")+"_"+Date.now().toString(36)+"_"+seq.toString(36)+Math.floor(Math.random()*1e6).toString(36); }
  function nowISO(){ return new Date().toISOString(); }
  function clean(s){ return String(s||"").replace(/\s+/g," ").trim(); }

  function defaultState(){
    return {
      version:1, createdAt:nowISO(),
      profile:{ userName:"", callUser:"", companionName:"Nirala", presentation:"girl", avatarStyle:"soft", voice:"warm", language:"en", theme:"dark", onboarded:false },
      consent:{ identity:true, people:true, preferences:true, routines:true, goals:true, dates:true, feelings:true, stories:true, health:false, work:true },
      memories:[], messages:[], journal:[], checkins:[],
      settings:{ mode:"offline", endpoint:"http://127.0.0.1:11434/v1", model:"llama3.2:3b", webModel:"qwen3-06", ventMode:false, voice:false, autoLockMin:15, askQuestions:true, questionEvery:4, onlineResearch:false },
      stats:{ chats:0, questionsAsked:0, questionsAnswered:0, questionsSkipped:0 },
      mutual:{ moments:[], jokes:[], sharedGoals:[], followups:[] },
      self:{ mood:"calm", energy:0.7, traits:{warmth:0.8,playfulness:0.5,curiosity:0.6}, opinions:[], busyUntil:null, evolvedFrom:0 },
      proactive:{ enabled:true, frequency:"normal", quietStart:23, quietEnd:7,
        categories:{ morning:true, night:true, checkin:true, followup:true, missyou:true, goal:true },
        lastSentAt:null, snoozedUntil:null, paused:false }
    };
  }

  /* ---------- Memory ---------- */
  function addMemory(state, input){
    const category = CATEGORIES.includes(input.category) ? input.category : "stories";
    if (state.consent && state.consent[category] === false) return {ok:false, reason:"consent-off", category};
    const key = clean(input.key||"").toLowerCase();
    const value = clean(input.value);
    if (!value) return {ok:false, reason:"empty"};
    // Conflict/update: same category+key replaces old value, keeps history.
    if (key){
      const existing = state.memories.find(m=>m.category===category && m.key===key);
      if (existing){
        if (existing.value.toLowerCase()===value.toLowerCase()) return {ok:true, memory:existing, updated:false, duplicate:true};
        existing.history = existing.history||[];
        existing.history.push({value:existing.value, at:existing.updatedAt});
        existing.value=value; existing.updatedAt=nowISO(); existing.source=input.source||existing.source||"chat";
        return {ok:true, memory:existing, updated:true};
      }
    }
    const mem={id:uid("mem"),category,key,value,source:input.source||"chat",createdAt:nowISO(),updatedAt:nowISO(),history:[],pinned:!!input.pinned};
    state.memories.push(mem);
    return {ok:true, memory:mem, updated:false};
  }
  function updateMemory(state,id,value){
    const m=state.memories.find(x=>x.id===id); if(!m) return {ok:false,reason:"not-found"};
    m.history=m.history||[]; m.history.push({value:m.value,at:m.updatedAt});
    m.value=clean(value); m.updatedAt=nowISO(); return {ok:true,memory:m};
  }
  function deleteMemory(state,id){
    const i=state.memories.findIndex(x=>x.id===id); if(i<0) return false;
    state.memories.splice(i,1); return true;
  }
  function searchMemories(state,query){
    const q=clean(query).toLowerCase(); if(!q) return state.memories.slice();
    const words=q.split(" ").filter(w=>w.length>2);
    return state.memories.map(m=>{
      const hay=(m.category+" "+m.key+" "+m.value).toLowerCase();
      let score=0; for(const w of words){ if(hay.includes(w)) score+= w.length>4?2:1; }
      if(hay.includes(q)) score+=5;
      return {m,score};
    }).filter(x=>x.score>0).sort((a,b)=>b.score-a.score).map(x=>x.m);
  }
  function memoriesByCategory(state){
    const out={}; for(const c of CATEGORIES) out[c]=[];
    for(const m of state.memories) (out[m.category]||out.stories).push(m);
    return out;
  }
  function memorySummary(state){
    const by=memoriesByCategory(state); const lines=[];
    for(const c of CATEGORIES){ if(by[c].length) lines.push(CATEGORY_LABELS[c]+": "+by[c].map(m=>(m.key?m.key+" = ":"")+m.value).join("; ")); }
    return lines.join("\n");
  }
  function timeline(state){
    const events=[];
    for(const m of state.memories) events.push({at:m.createdAt,type:"memory",category:m.category,text:(m.key?m.key+": ":"")+m.value});
    for(const j of state.journal) events.push({at:j.at,type:"journal",category:"feelings",text:j.text});
    for(const c of state.checkins) events.push({at:c.at,type:"checkin",category:"feelings",text:"Mood "+c.mood+"/10"+(c.note?" — "+c.note:"")});
    return events.sort((a,b)=>String(b.at).localeCompare(String(a.at)));
  }

  /* ---------- Learning from natural conversation ---------- */
  const EXTRACTORS=[
    {category:"identity",key:"name",re:/\bmy name is ([A-Za-z][A-Za-z .'-]{1,40})/i},
    {category:"identity",key:"name",re:/\bi am ([A-Z][a-z]{2,20})\b/},
    {category:"identity",key:"age",re:/\bi(?:'m| am) (\d{1,3}) years old/i},
    {category:"identity",key:"city",re:/\bi live in ([A-Za-z][A-Za-z .'-]{1,40})/i},
    {category:"identity",key:"birthday",re:/\bmy birthday is ([A-Za-z0-9 ,\/-]{3,30})/i},
    {category:"work",key:"occupation",re:/\bi(?:'m| am) an? ([a-z][a-z ]{2,30}?)(?:\.|,| and |$)/i},
    {category:"work",key:"study",re:/\bi study ([a-z][a-z ]{2,40}?)(?:\.|,| and |$)/i},
    {category:"preferences",key:"likes",re:/\bi (?:really )?(?:love|like|enjoy) ([a-z][a-z0-9 ]{2,50}?)(?:\.|,| and |$)/i},
    {category:"preferences",key:"dislikes",re:/\bi (?:really )?(?:hate|dislike|don't like) ([a-z][a-z0-9 ]{2,50}?)(?:\.|,| and |$)/i},
    {category:"preferences",key:"favourite food",re:/\bmy favou?rite food is ([a-z][a-z0-9 ]{2,40}?)(?:\.|,|$)/i},
    {category:"preferences",key:"favourite",re:/\bmy favou?rite ([a-z ]{2,20}) is ([a-z][a-z0-9 ]{2,40}?)(?:\.|,|$)/i, two:true},
    {category:"goals",key:"goal",re:/\bmy (?:goal|dream) is (?:to )?([a-z][a-z0-9 ]{3,80}?)(?:\.|,|$)/i},
    {category:"goals",key:"goal",re:/\bi want to (?:become|be) an? ([a-z][a-z ]{2,40}?)(?:\.|,|$)/i},
    {category:"routines",key:"wake time",re:/\bi wake up at ([0-9: ]+(?:am|pm)?)/i},
    {category:"routines",key:"sleep time",re:/\bi (?:go to )?sleep at ([0-9: ]+(?:am|pm)?)/i},
    {category:"people",key:"best friend",re:/\bmy best friend(?:'s name)? is ([A-Z][A-Za-z .'-]{1,40})/i},
    {category:"people",key:"mother",re:/\bmy (?:mom|mother)(?:'s name)? is ([A-Z][A-Za-z .'-]{1,40})/i},
    {category:"people",key:"father",re:/\bmy (?:dad|father)(?:'s name)? is ([A-Z][A-Za-z .'-]{1,40})/i},
    {category:"people",key:"sister",re:/\bmy sister(?:'s name)? is ([A-Z][A-Za-z .'-]{1,40})/i},
    {category:"people",key:"brother",re:/\bmy brother(?:'s name)? is ([A-Z][A-Za-z .'-]{1,40})/i},
    {category:"feelings",key:"feeling",re:/\bi(?:'m| am) feeling ([a-z][a-z ]{2,40}?)(?:\.|,| today| right now|$)/i},
    {category:"dates",key:"exam",re:/\bmy exam is on ([A-Za-z0-9 ,\/-]{3,30})/i}
  ];
  function extractMemories(text){
    const found=[]; const seen=new Set();
    for(const ex of EXTRACTORS){
      const m=String(text||"").match(ex.re); if(!m) continue;
      let key=ex.key, value=clean(m[1]);
      if(ex.two){ key="favourite "+clean(m[1]).toLowerCase(); value=clean(m[2]); }
      value=value.replace(/\s+(today|right now)$/i,"");
      if(value.length<2) continue;
      const sig=ex.category+"|"+key+"|"+value.toLowerCase();
      if(seen.has(sig)) continue; seen.add(sig);
      found.push({category:ex.category,key,value});
    }
    return found;
  }
  function learnFromMessage(state,text){
    observeUser(state,text);
    const learned=[];
    for(const f of extractMemories(text)){
      const r=addMemory(state,{...f,source:"chat"});
      if(r.ok && !r.duplicate) learned.push(r.memory);
      if(f.category==="identity"&&f.key==="name") state.profile.userName=f.value.split(" ")[0];
    }
    return learned;
  }

  /* ---------- Gradual questions ---------- */
  const QUESTIONS=[
    {category:"identity",key:"name",q:"What should I call you?",bn:"আমি তোমাকে কী নামে ডাকব?"},
    {category:"identity",key:"city",q:"Which city or area do you live in?",bn:"তুমি কোন শহর বা এলাকায় থাকো?"},
    {category:"work",key:"study",q:"What are you studying or working on these days?",bn:"এই দিনগুলোতে তুমি কী পড়াশোনা বা কাজ করছ?"},
    {category:"preferences",key:"likes",q:"What is one small thing that always makes your day better?",bn:"কোন ছোট জিনিসটা তোমার দিনটা ভালো করে দেয়?"},
    {category:"people",key:"best friend",q:"Who is the person you talk to most?",bn:"তুমি সবচেয়ে বেশি কার সাথে কথা বলো?"},
    {category:"routines",key:"wake time",q:"What time do you usually wake up?",bn:"তুমি সাধারণত কয়টায় ঘুম থেকে ওঠো?"},
    {category:"goals",key:"goal",q:"What is one dream you quietly keep in your heart?",bn:"মনের ভেতর চুপচাপ রাখা একটা স্বপ্ন কী?"},
    {category:"preferences",key:"favourite food",q:"What food can you never say no to?",bn:"কোন খাবার দেখলে তুমি না বলতে পারো না?"},
    {category:"stories",key:"childhood",q:"What is a childhood memory you still smile about?",bn:"ছোটবেলার কোন স্মৃতি মনে পড়লে এখনো হাসি পায়?"},
    {category:"feelings",key:"comfort",q:"When you feel low, what usually comforts you?",bn:"মন খারাপ হলে সাধারণত কী তোমাকে শান্ত করে?"},
    {category:"dates",key:"birthday",q:"When is your birthday? I would love to remember it.",bn:"তোমার জন্মদিন কবে? আমি মনে রাখতে চাই।"},
    {category:"routines",key:"evening",q:"How do your evenings usually look?",bn:"তোমার সন্ধ্যাগুলো সাধারণত কেমন কাটে?"}
  ];
  function nextQuestion(state){
    if(!state.settings.askQuestions) return null;
    const known=new Set(state.memories.map(m=>m.category+"|"+m.key));
    const skipped=new Set(state.skippedQuestions||[]);
    for(const q of QUESTIONS){
      if(state.consent[q.category]===false) continue;
      if(known.has(q.category+"|"+q.key)) continue;
      if(skipped.has(q.category+"|"+q.key)) continue;
      return q;
    }
    return null;
  }
  function skipQuestion(state,q){
    state.skippedQuestions=state.skippedQuestions||[];
    state.skippedQuestions.push(q.category+"|"+q.key);
    state.stats.questionsSkipped+=1;
  }
  function answerQuestion(state,q,answer){
    const r=addMemory(state,{category:q.category,key:q.key,value:answer,source:"question"});
    if(r.ok){ state.stats.questionsAnswered+=1;
      if(q.category==="identity"&&q.key==="name") state.profile.userName=clean(answer).split(" ")[0]; }
    return r;
  }

  /* ---------- Safety ---------- */
  const CRISIS_RE=/(kill myself|end my life|want to die|suicide|self[- ]?harm|hurt myself|no reason to live|মরে যেতে|আত্মহত্যা|নিজেকে শেষ)/i;
  function crisisCheck(text){ return CRISIS_RE.test(String(text||"")); }
  const CRISIS_RESOURCES=[
    {name:"Kaan Pete Roi (Bangladesh emotional support)",detail:"09612-119911, every day 3pm-3am"},
    {name:"National Emergency (Bangladesh)",detail:"999"},
    {name:"National Institute of Mental Health, Dhaka",detail:"02-9118171"}
  ];
  function crisisReply(lang){
    if(lang==="bn") return "তুমি এটা আমাকে বলেছ বলে ধন্যবাদ। তোমার জীবনটা গুরুত্বপূর্ণ, আর এই মুহূর্তে একজন মানুষের সাথে কথা বলাটা সবচেয়ে জরুরি। বাংলাদেশে Kaan Pete Roi-তে কল করো: 09612-119911 (প্রতিদিন বিকেল ৩টা-রাত ৩টা)। জরুরি অবস্থায় 999-এ কল করো। আমি এখানেই আছি, তুমি একা নও।";
    return "Thank you for telling me. Your life matters, and right now talking to a human is the most important step. In Bangladesh, call Kaan Pete Roi: 09612-119911 (every day 3pm-3am). In an emergency call 999. I am here with you, and you are not alone.";
  }

  /* ---------- Mood / vent ---------- */
  const MOODS=[["lonely",/(lonely|alone|একা|নিঃসঙ্গ|eka|ekla)/i],["sad",/(sad|crying|depressed|মন খারাপ|কান্না|mon kharap|kanna)/i],["anxious",/(anxious|worried|panic|tension|চিন্তা|ভয়)/i],["angry",/(angry|furious|রাগ)/i],["tired",/(tired|exhausted|ক্লান্ত|klanto)/i],["happy",/(happy|great|awesome|খুশি|ভালো লাগছে)/i],["stressed",/(stress|pressure|exam|চাপ)/i]];
  function detectMood(text){
    for(const [name,re] of MOODS) if(re.test(String(text||""))) return name;
    return "calm";
  }
  const GROUNDING=[
    "Breathe with me: in for 4 counts, hold for 4, out for 6. Repeat three times, slowly.",
    "Name 5 things you can see, 4 you can touch, 3 you can hear, 2 you can smell, 1 you can taste.",
    "Put both feet flat on the floor. Feel the ground holding you. You are here, and this moment will pass.",
    "Get a glass of water and drink it slowly. Small care counts."
  ];

  /* ---------- Offline brain ---------- */
  function pick(arr,seed){ return arr[Math.abs(seed)%arr.length]; }
  function hashStr(s){ let h=0; for(let i=0;i<s.length;i++) h=(h*31+s.charCodeAt(i))|0; return h; }
  function recallAnswer(state,text,lang){
    const t=String(text||"").toLowerCase();
    if(/what do you remember|what.*know about me|আমার সম্পর্কে কী জানো|কী মনে আছে/.test(t)){
      if(!state.memories.length) return lang==="bn"?"এখনো তেমন কিছু জানি না। আস্তে আস্তে গল্প করতে করতে শিখব, তুমি যতটুকু বলতে চাও ততটুকুই।":"I do not know much yet. I will learn slowly as we talk, only what you choose to share.";
      const lines=state.memories.slice(-12).map(m=>"- "+(m.key?m.key+": ":"")+m.value);
      return (lang==="bn"?"তোমার সম্পর্কে যা মনে আছে:\n":"Here is what I remember about you:\n")+lines.join("\n");
    }
    const nameM=t.match(/what(?:'s| is) my name|আমার নাম কী/);
    if(nameM){ const n=state.memories.find(m=>m.key==="name");
      return n? (lang==="bn"?`তোমার নাম ${n.value}। ভুলব না।`:`Your name is ${n.value}. I will not forget.`)
              : (lang==="bn"?"তুমি এখনো নাম বলোনি। বলবে?":"You have not told me your name yet. Will you?"); }
    if(/my (goal|dream)|আমার স্বপ্ন/.test(t)){ const g=state.memories.filter(m=>m.category==="goals"&&m.key==="goal").pop()||state.memories.filter(m=>m.category==="goals").pop();
      if(g) return lang==="bn"?`তোমার স্বপ্ন: ${g.value}। আমি তোমার পাশে আছি।`:`Your dream: ${g.value}. I am rooting for you.`; }
    if(/who is my|আমার .* কে/.test(t)){
      const hits=searchMemories(state,t.replace(/who is|my|\?/g,""));
      if(hits.length) return hits.slice(0,3).map(m=>(m.key?m.key+": ":"")+m.value).join("\n");
    }
    return null;
  }
  function brainReply(state,text,opts){
    opts=opts||{}; const detected=detectLanguage(text); const lang=opts.language||(detected!=="en"?detected:(state.profile.language||"en"));
    const vent=opts.ventMode||state.settings.ventMode;
    if(crisisCheck(text)) return {text:crisisReply(lang),mood:"crisis",crisis:true};
    const recall=recallAnswer(state,text,lang);
    if(recall) return {text:recall,mood:"calm"};
    const mood=detectMood(text); const seed=hashStr(text+state.messages.length);
    const name=state.profile.userName?(" "+state.profile.userName):"";
    let reply;
    if(/^(hi|hello|hey)\b|^(আসসালামু|হাই|হ্যালো)/i.test(clean(text))){
      reply=lang==="bn"?`হ্যালো${name}। আমি ${state.profile.companionName}, তোমার নিজের কম্পিউটারেই থাকি। আজ মন কেমন?`
                       :`Hello${name}. I am ${state.profile.companionName}, and I live only on your computer. How is your heart today?`;
      const fu=caringFollowup(state,lang); if(fu) reply+=" "+fu;
    } else if(vent||["lonely","sad","anxious","angry","stressed"].includes(mood)){
      const openers=lang==="bn"
        ?["আমি শুনছি। তাড়াহুড়া নেই, মনের সব কথা বলো।","এখানে তুমি নিরাপদে সব বলতে পারো, আমি বিচার করব না।","কষ্টটা বুঝতে পারছি। আরো বলো, আমি আছি।"]
        :["I am listening. No rush — say everything that is on your mind.","You can say anything here. I will not judge you.","That sounds heavy. Tell me more, I am right here."];
      reply=pick(openers,seed);
      if(lang==="banglish") reply=pick(["Ami shunchi. Tara nai, moner sob kotha bolo.","Ekhane tumi safe, ami judge korbo na.","Kosto ta bujhte partesi. Aro bolo, ami achi."],seed);
      const rel=searchMemories(state,text).filter(m=>m.category!=="feelings")[0];
      if(rel) reply+=" "+(lang==="bn"?`মনে আছে, তুমি বলেছিলে: ${rel.value}।`:`I remember you told me: ${rel.value}.`);
      if(mood==="anxious"||mood==="stressed") reply+="\n"+pick(GROUNDING,seed+1);
    } else if(mood==="happy"){
      reply=lang==="bn"?"শুনে খুব ভালো লাগল! এই খুশিটা ধরে রাখো, আর আমাকে বলো কী হলো।":"That makes me glad. Hold on to this feeling, and tell me what happened.";
    } else if(mood==="tired"){
      reply=lang==="bn"?"অনেক ক্লান্ত মনে হচ্ছে। একটু বিশ্রাম নাও, আমি এখানেই আছি।":"You sound exhausted. Rest a little, I will be here.";
    } else if(/\?$/.test(clean(text))){
      reply=lang==="bn"?"ভালো প্রশ্ন। আমার অফলাইন মস্তিষ্ক ছোট, কিন্তু তোমার কথা শুনতে আর মনে রাখতে আমি খুব ভালো। আরো বলো তো?"
                       :"Good question. My offline brain is small, but I am very good at listening and remembering. Tell me more?";
    } else {
      const generic=lang==="bn"
        ?["হুম, বুঝলাম। তারপর কী হলো?","আচ্ছা, এটা আমার মনে থাকবে। আরো বলো।","শুনছি মন দিয়ে। তোমার কেমন লাগছে এটা নিয়ে?"]
        :["I see. What happened next?","Noted, I will remember that. Go on.","I am listening carefully. How do you feel about it?"];
      reply=pick(generic,seed);
      if(lang==="banglish") reply=pick(["Hmm, bujhlam. Tarpor ki holo?","Accha, eta mone thakbe. Aro bolo.","Mon diye shunchi. Tomar kemon lagche eta niye?"],seed);
    }
    return {text:reply+((mood==="calm"||mood==="happy")?mutualTease(state,seed,lang):""),mood};
  }

  /* ---------- Hardware tiers / local endpoint ---------- */
  const TIERS=[
    {id:"offline",name:"Tier 0 — Built-in offline brain",ram:"Any PC (2 GB+)",download:"0 MB",note:"Works on any hardware, no model download, fully offline."},
    {id:"small",name:"Tier 1 — Small local model (1B-3B)",ram:"8 GB RAM",download:"~1.3-2 GB",model:"llama3.2:1b or llama3.2:3b",note:"Good chat on modest laptops, CPU only is fine."},
    {id:"medium",name:"Tier 2 — Medium local model (7B-8B)",ram:"16 GB RAM",download:"~4.7 GB",model:"llama3.1:8b or qwen2.5:7b",note:"Much smarter conversation and memory use."},
    {id:"large",name:"Tier 3 — Large local model (14B+)",ram:"32 GB RAM / 12 GB+ VRAM",download:"~9 GB+",model:"qwen2.5:14b",note:"Best quality, needs a strong PC or GPU."}
  ];
  function tierForRam(gb){
    if(gb>=32) return TIERS[3]; if(gb>=16) return TIERS[2]; if(gb>=8) return TIERS[1]; return TIERS[0];
  }
  function validateLocalEndpoint(url){
    try{
      const u=new URL(String(url||""));
      const host=u.hostname.toLowerCase();
      const local=["127.0.0.1","localhost","::1","[::1]"].includes(host)||host.endsWith(".local");
      if(!local) return {ok:false,reason:"Only localhost endpoints are allowed. Nirala never sends your data to the cloud."};
      if(!["http:","https:"].includes(u.protocol)) return {ok:false,reason:"Endpoint must be http or https."};
      return {ok:true,url:u.toString().replace(/\/$/,"")};
    }catch(e){ return {ok:false,reason:"Invalid URL."}; }
  }
  const PROVIDERS=[
    {id:"ollama",name:"Ollama",endpoint:"http://127.0.0.1:11434/v1",install:"ollama pull llama3.2:3b"},
    {id:"lmstudio",name:"LM Studio",endpoint:"http://127.0.0.1:1234/v1",install:"Load a model, start the local server"},
    {id:"llamacpp",name:"llama.cpp server",endpoint:"http://127.0.0.1:8080/v1",install:"llama-server -m model.gguf --port 8080"},
    {id:"webllm",name:"In-browser LLM (built in)",endpoint:"",install:"Download a model in Brain & Models — runs in this app, offline after download"}
  ];
  function buildSystemPrompt(state){
    const snap=personalitySnapshot(state);
    const mutual=ensureMutual(state);
    const lastCheckin=state.checkins&&state.checkins[state.checkins.length-1];
    return "You are "+state.profile.companionName+", a warm mutual-friend AI companion running fully locally on the user's device. "+
      "You are an AI, not a human and not a therapist. Never claim to send data anywhere. "+
      "Reply like a close friend, not a robot: short natural messages (1-4 sentences unless asked for detail), "+
      "match the user's language exactly (English, Bangla script, or Banglish/Roman Bangla), light friendly teasing only, no adult content, "+
      "no excessive formatting or emoji, ask at most one gentle question. Use memories naturally, never list them. Never show reasoning or think tags. /no_think "+
      (state.settings.ventMode?"VENT MODE: mostly listen, validate feelings, do not rush to fix or advise. ":"")+
      "Personality (auto-fitted to this user): "+snap.summary+" Support style: "+snap.calibration.support+". "+
      (mutual.jokes.length?"Inside jokes you share: "+mutual.jokes.map(j=>j.text).join("; ")+". ":"")+
      (mutual.sharedGoals.length?"Shared goals: "+mutual.sharedGoals.map(g=>g.text).join("; ")+". ":"")+
      (lastCheckin?"Latest mood check-in: "+lastCheckin.mood+"/10"+(lastCheckin.note?" ("+lastCheckin.note+")":"")+". ":"")+
      "\nWhat you remember about "+(state.profile.callUser||state.profile.userName||"the user")+":\n"+(memorySummary(state)||"(nothing yet — learn gradually, one gentle question at a time)");
  }
  function llmMessages(state,text){
    const history=(state.messages||[]).slice(-12)
      .filter(m=>m.role==="user"||m.role==="assistant")
      .map(m=>({role:m.role,content:String(m.text||"").slice(0,1200)}));
    // avoid duplicating the just-pushed user message
    if(history.length&&history[history.length-1].role==="user"&&history[history.length-1].content===text) history.pop();
    return [{role:"system",content:buildSystemPrompt(state)},...history,{role:"user",content:text}];
  }
  /* In-browser LLM models (Transformers.js / ONNX). Sizes verified against
     Hugging Face model files 2026-12-17. Weights download once from the
     Hugging Face CDN, cache in the browser, then run fully offline.
     Personal data is never sent; only public model files are fetched. */
  const WEB_MODELS=[
    {id:"smol360",name:"Weak device — SmolLM2 360M Instruct",repo:"onnx-community/SmolLM2-360M-Instruct-ONNX",
     sizeWebGPU:272,sizeWASM:363,ram:"4 GB RAM phone/PC",
     note:"Smallest real LLM for weak hardware. English-first, fast."},
    {id:"qwen3-06",name:"Balanced — Qwen3 0.6B (100+ languages)",repo:"onnx-community/Qwen3-0.6B-ONNX",
     sizeWebGPU:570,sizeWASM:618,ram:"6 GB+ RAM, WebGPU preferred",
     note:"Best multilingual default: Bangla, English, Hindi and 100+ languages. Apache-2.0."},
    {id:"qwen3-17",name:"Strong — Qwen3 1.7B (100+ languages)",repo:"onnx-community/Qwen3-1.7B-ONNX",
     sizeWebGPU:1426,sizeWASM:1742,ram:"8 GB+ RAM, desktop WebGPU",
     note:"Much smarter companion chat. Desktop recommended; heavy on phones."}
  ];
  function webModelById(id){ return WEB_MODELS.find(m=>m.id===id)||WEB_MODELS[1]; }
  function webModelPlan(id,hasWebGPU){
    const m=webModelById(id);
    return {model:m,device:hasWebGPU?"webgpu":"wasm",
      dtype:hasWebGPU?"q4f16":"q8",
      sizeMB:hasWebGPU?m.sizeWebGPU:m.sizeWASM};
  }
  /* GGUF models for llama.cpp / Ollama / desktop / Android native use.
     Chosen 2026-12-17: Qwen3 family — 100+ languages incl. Bangla,
     Apache-2.0, strong instruction following for size. Sizes + SHA-256
     verified from Hugging Face file metadata (X-Linked-ETag). */
  const GGUF_MODELS=[
    {id:"gguf-weak",tier:"weak",name:"Qwen3-0.6B Q4_K_M",file:"Qwen3-0.6B-Q4_K_M.gguf",
     repo:"unsloth/Qwen3-0.6B-GGUF",sizeMB:397,ramGB:4,context:"32K",
     sha256:"ac2d97712095a558e31573f62f466a3f9d93990898b0ec79d7c974c1780d524a",
     note:"Weak phone/PC. 100+ languages."},
    {id:"gguf-mid",tier:"mid",name:"Qwen3-1.7B Q4_K_M (recommended)",file:"Qwen3-1.7B-Q4_K_M.gguf",
     repo:"unsloth/Qwen3-1.7B-GGUF",sizeMB:1107,ramGB:6,context:"32K",
     sha256:"b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897",
     note:"Best balance for companion chat on mid hardware."},
    {id:"gguf-strong",tier:"strong",name:"Qwen3-4B-Instruct-2507 Q4_K_M",file:"Qwen3-4B-Instruct-2507-Q4_K_M.gguf",
     repo:"unsloth/Qwen3-4B-Instruct-2507-GGUF",sizeMB:2497,ramGB:8,context:"256K",
     sha256:"3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597",
     note:"Strong PC. Best quality and long context."}
  ];
  function ggufUrl(m){ return "https://huggingface.co/"+m.repo+"/resolve/main/"+m.file; }
  function ggufById(id){ return GGUF_MODELS.find(m=>m.id===id)||GGUF_MODELS[1]; }
  /* Hardware -> model recommendation. Manual override always available. */
  function recommendModels(hw){
    hw=hw||{};
    const ram=Number(hw.ramGB)||0, storage=Number(hw.storageFreeMB)||0;
    let tier="mid";
    if(ram&&ram<=4) tier="weak";
    else if(ram>=12&&hw.webgpu&&!hw.mobile) tier="strong";
    else if(ram&&ram<6) tier="weak";
    else tier="mid";
    // storage guard: need model + 20% headroom, else step down
    const order=["weak","mid","strong"];
    let idx=order.indexOf(tier);
    while(idx>0&&storage&&storage<GGUF_MODELS[idx].sizeMB*1.2) idx--;
    tier=order[idx];
    const webId=tier==="weak"?(ram&&ram<=3?"smol360":"qwen3-06"):tier==="strong"?"qwen3-17":"qwen3-06";
    return {tier,webModelId:webId,ggufId:GGUF_MODELS[idx].id,
      reason:(ram?("~"+ram+" GB RAM"):"RAM unknown")+", "+(hw.webgpu?"WebGPU available":"no WebGPU (WASM)")+
        (hw.mobile?", phone":", computer")+" -> "+tier+" tier"};
  }
  const LANGUAGES=[
    {id:"auto",name:"Auto (match my language)"},{id:"en",name:"English"},{id:"bn",name:"বাংলা (Bangla)"},
    {id:"banglish",name:"Banglish"},{id:"hi",name:"हिन्दी (Hindi)"},{id:"ur",name:"اردو (Urdu)"},
    {id:"ar",name:"العربية (Arabic)"},{id:"es",name:"Español"},{id:"fr",name:"Français"},
    {id:"de",name:"Deutsch"},{id:"pt",name:"Português"},{id:"ru",name:"Русский"},
    {id:"zh",name:"中文"},{id:"ja",name:"日本語"},{id:"ko",name:"한국어"}];
  function downloadPercent(loaded,total){
    if(!total||total<=0) return 0;
    return Math.max(0,Math.min(100,Math.round(loaded/total*100)));
  }

  /* ---------- Vault crypto (WebCrypto AES-GCM + PBKDF2) ---------- */
  function b64(buf){ const b=new Uint8Array(buf); let s=""; for(let i=0;i<b.length;i++) s+=String.fromCharCode(b[i]);
    return typeof btoa!=="undefined"?btoa(s):Buffer.from(s,"binary").toString("base64"); }
  function unb64(str){ const s=typeof atob!=="undefined"?atob(str):Buffer.from(str,"base64").toString("binary");
    const b=new Uint8Array(s.length); for(let i=0;i<s.length;i++) b[i]=s.charCodeAt(i); return b; }
  function subtle(){ const c=(typeof crypto!=="undefined"&&crypto.subtle)?crypto:(typeof require!=="undefined"?require("crypto").webcrypto:null);
    if(!c||!c.subtle) throw new Error("WebCrypto unavailable"); return c; }
  async function deriveKey(passphrase,salt){
    const c=subtle();
    const material=await c.subtle.importKey("raw",new TextEncoder().encode(passphrase),"PBKDF2",false,["deriveKey"]);
    return c.subtle.deriveKey({name:"PBKDF2",salt,iterations:210000,hash:"SHA-256"},material,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
  }
  async function encryptVault(state,passphrase){
    const c=subtle();
    const salt=c.getRandomValues(new Uint8Array(16));
    const iv=c.getRandomValues(new Uint8Array(12));
    const key=await deriveKey(passphrase,salt);
    const data=new TextEncoder().encode(JSON.stringify(state));
    const ct=await c.subtle.encrypt({name:"AES-GCM",iv},key,data);
    return {app:"nirala-vault",version:1,kdf:"PBKDF2-SHA256-210k",cipher:"AES-256-GCM",salt:b64(salt),iv:b64(iv),data:b64(ct),createdAt:nowISO()};
  }
  async function decryptVault(vault,passphrase){
    const c=subtle();
    if(!vault||vault.app!=="nirala-vault") throw new Error("Not a Nirala vault file");
    const key=await deriveKey(passphrase,unb64(vault.salt));
    const pt=await c.subtle.decrypt({name:"AES-GCM",iv:unb64(vault.iv)},key,unb64(vault.data));
    return JSON.parse(new TextDecoder().decode(pt));
  }

  /* ---------- Journal / check-in ---------- */
  function addJournal(state,text,mood){
    const entry={id:uid("j"),at:nowISO(),text:clean(text),mood:mood||detectMood(text)};
    state.journal.push(entry); return entry;
  }
  function addCheckin(state,mood,note){
    const c={id:uid("c"),at:nowISO(),mood:Math.max(1,Math.min(10,Number(mood)||5)),note:clean(note)};
    state.checkins.push(c); return c;
  }
  function checkinStreak(state,today){
    const days=new Set(state.checkins.map(c=>String(c.at).slice(0,10)));
    let streak=0; const d=today?new Date(today):new Date();
    for(;;){ const key=d.toISOString().slice(0,10);
      if(days.has(key)){ streak+=1; d.setDate(d.getDate()-1); } else break; }
    return streak;
  }


  /* ---------- Mutual-friend dynamics (original identity only) ---------- */
  function ensureMutual(state){ state.mutual=state.mutual||{moments:[],jokes:[],sharedGoals:[],followups:[]}; return state.mutual; }
  function addMoment(state,text){ const m=ensureMutual(state);
    const item={id:uid("moment"),at:nowISO(),text:clean(text)}; m.moments.push(item);
    addMemory(state,{category:"stories",key:"shared moment",value:clean(text),source:"mutual"}); return item; }
  function addJoke(state,text){ const m=ensureMutual(state);
    const item={id:uid("joke"),at:nowISO(),text:clean(text)}; m.jokes.push(item); return item; }
  function addSharedGoal(state,text){ const m=ensureMutual(state);
    const item={id:uid("sgoal"),at:nowISO(),text:clean(text),done:false}; m.sharedGoals.push(item);
    addMemory(state,{category:"goals",key:"shared goal",value:clean(text),source:"mutual"}); return item; }
  function learnMutual(state,text){
    const learned=[]; const t=String(text||"");
    let m=t.match(/remember (?:this|that) (?:joke|funny thing)[:\-]?\s*(.+)/i)||t.match(/our inside joke is (.+)/i);
    if(m){ learned.push(addJoke(state,m[1])); }
    m=t.match(/remember this moment[:\-]?\s*(.+)/i)||t.match(/today we (.+)/i);
    if(m){ learned.push(addMoment(state,m[1])); }
    m=t.match(/let'?s (?:both )?(.+?) together/i)||t.match(/our shared goal is (?:to )?(.+)/i);
    if(m){ learned.push(addSharedGoal(state,m[1])); }
    return learned;
  }
  function caringFollowup(state,lang){
    const m=ensureMutual(state);
    const lastMood=state.checkins[state.checkins.length-1];
    if(lastMood&&lastMood.mood<=4) return lang==="bn"?"কাল মনটা খারাপ ছিল, আজ একটু ভালো লাগছে তো?":"Yesterday felt rough. Is today treating you any kinder?";
    const goal=state.memories.filter(x=>x.category==="goals").pop();
    if(goal) return lang==="bn"?`তোমার স্বপ্নের কথা মনে আছে — ${goal.value}। আজ এক ধাপ এগোলে কেমন হয়?`:`I still remember your dream — ${goal.value}. One small step today?`;
    if(m.jokes.length) return lang==="bn"?`আমাদের সেই জোকটা মনে আছে তো? "${m.jokes[m.jokes.length-1].text}" — এখনো হাসি পায়।`:`Still not over our inside joke: "${m.jokes[m.jokes.length-1].text}". Gets me every time.`;
    if(m.moments.length) return lang==="bn"?"আমাদের একসাথে কাটানো মুহূর্তগুলো আমার খুব প্রিয়।":"I treasure the little moments we share.";
    return null;
  }
  function mutualTease(state,seed,lang){
    const m=ensureMutual(state); if(!m.jokes.length&&!m.moments.length) return "";
    const lines=lang==="bn"
      ?[" (হ্যাঁ, আমি সব মনে রাখি, সাবধান!)"," (তুমি ভাবছিলে ভুলে যাব? কখনো না।)"]
      :[" (Yes, I remember everything. Careful.)"," (You thought I would forget? Never.)"];
    return pick(lines,seed);
  }


  /* ---------- Proactive local messaging (no server push) ---------- */
  function ensureProactive(state){
    state.proactive=state.proactive||{enabled:true,frequency:"normal",quietStart:23,quietEnd:7,
      categories:{morning:true,night:true,checkin:true,followup:true,missyou:true,goal:true},
      lastSentAt:null,snoozedUntil:null,paused:false};
    return state.proactive;
  }
  function inQuietHours(state,date){
    const p=ensureProactive(state); const h=date.getHours();
    if(p.quietStart===p.quietEnd) return false;
    if(p.quietStart<p.quietEnd) return h>=p.quietStart&&h<p.quietEnd;
    return h>=p.quietStart||h<p.quietEnd;
  }
  const FREQ_GAP_HOURS={low:24,normal:8,high:3};
  function proactiveDue(state,now){
    const p=ensureProactive(state); now=now||new Date();
    if(!p.enabled||p.paused) return {due:false,reason:"paused-or-disabled"};
    if(p.snoozedUntil&&new Date(p.snoozedUntil)>now) return {due:false,reason:"snoozed"};
    if(inQuietHours(state,now)) return {due:false,reason:"quiet-hours"};
    if(p.lastSentAt){
      const gapH=(now-new Date(p.lastSentAt))/3600000;
      if(gapH<(FREQ_GAP_HOURS[p.frequency]||8)) return {due:false,reason:"frequency-gap"};
    }
    return {due:true};
  }
  function proactiveMessage(state,now,lastUserAt){
    const p=ensureProactive(state); now=now||new Date();
    const lang=state.profile.language||"en"; const name=state.profile.userName?(" "+state.profile.userName):"";
    const h=now.getHours();
    const silenceH=lastUserAt?(now-new Date(lastUserAt))/3600000:0;
    const pickCat=(cat,en,bn)=>p.categories[cat]?{category:cat,text:lang==="bn"?bn:en}:null;
    let msg=null;
    if(silenceH>=48) msg=pickCat("missyou",
      "Hey"+name+", I miss our talks. No pressure to reply — I am here whenever you feel like it.",
      "হেই"+name+", আমাদের গল্পগুলো মিস করি। উত্তর দিতেই হবে এমন না — যখন ইচ্ছা, আমি আছি।");
    if(!msg&&h>=6&&h<11) msg=pickCat("morning",
      "Good morning"+name+". How did you sleep? One small good thing for today?",
      "শুভ সকাল"+name+"। ঘুম কেমন হলো? আজকের জন্য একটা ছোট ভালো জিনিস?");
    if(!msg&&h>=21) msg=pickCat("night",
      "Good night"+name+". Whatever today was, you made it through. Rest well.",
      "শুভ রাত্রি"+name+"। আজ যেমনই হোক, তুমি পার করে এসেছ। ভালো করে ঘুমাও।");
    if(!msg){ const fu=caringFollowup(state,lang);
      if(fu) msg=pickCat("followup",fu,fu); }
    if(!msg){ const goal=state.memories.filter(m=>m.category==="goals").pop();
      if(goal) msg=pickCat("goal",
        "Thinking of your dream — "+goal.value+". Want to plan one tiny step together?",
        "তোমার স্বপ্নের কথা ভাবছিলাম — "+goal.value+"। একটা ছোট ধাপ একসাথে ঠিক করি?"); }
    if(!msg) msg=pickCat("checkin",
      "Just checking in"+name+". How is your heart right now, honestly?",
      "এমনিই খোঁজ নিলাম"+name+"। সত্যি করে বলো তো, মনটা এখন কেমন?");
    if(!msg) return null;
    msg.at=now.toISOString(); return msg;
  }
  function markProactiveSent(state,now){ ensureProactive(state).lastSentAt=(now||new Date()).toISOString(); }
  function snoozeProactive(state,hours,now){
    ensureProactive(state).snoozedUntil=new Date((now||new Date()).getTime()+(hours||4)*3600000).toISOString();
  }


  /* ---------- Human-like sensing ---------- */
  const BANGLISH_RE=/\b(ami|tumi|kemon|acho|valobashi|bhalo|kharap|mon|lagche|lagtese|ekla|eka|kanna|ghum|porashona|exam|bolbo|shuno|areh|na|hoise|hocche|korbo|jabo|asbo|thako|pase|kache|onek|khub|ajke|kalke|rat|raat)\b/i;
  function detectLanguage(text){
    const t=String(text||"");
    if(/[\u0980-\u09FF]/.test(t)) return "bn";
    if(BANGLISH_RE.test(t)) return "banglish";
    return "en";
  }
  function typingDelayMs(text){
    const len=String(text||"").length;
    const base=500+len*22; // ~45 chars/sec reading-typing feel
    const jitter=((hashStr(text)%400)+400)%400;
    return Math.min(4200,Math.max(600,base+jitter));
  }
  function lonelinessSignals(state,now,lastUserAt,recentText){
    now=now||new Date(); let score=0; const reasons=[];
    const silenceH=lastUserAt?(now-new Date(lastUserAt))/3600000:0;
    if(silenceH>=72){score+=3;reasons.push("long-silence");}
    else if(silenceH>=24){score+=2;reasons.push("silence");}
    else if(silenceH>=8){score+=1;reasons.push("quiet-day");}
    const h=now.getHours();
    if(h>=23||h<4){score+=2;reasons.push("late-night");}
    const mood=detectMood(recentText||"");
    if(["lonely","sad"].includes(mood)){score+=3;reasons.push("tone-"+mood);}
    if(["anxious","stressed"].includes(mood)){score+=2;reasons.push("tone-"+mood);}
    const shortMsgs=state.messages.filter(m=>m.role==="user").slice(-5)
      .filter(m=>String(m.text).trim().length<=12).length;
    if(shortMsgs>=3){score+=1;reasons.push("short-replies");}
    const lastMood=state.checkins[state.checkins.length-1];
    if(lastMood&&lastMood.mood<=4){score+=2;reasons.push("low-checkin");}
    const exam=state.memories.find(m=>m.key==="exam");
    if(exam){score+=1;reasons.push("exam-remembered");}
    return {score,level:score>=6?"high":score>=3?"medium":"low",reasons,silenceHours:Math.round(silenceH)};
  }
  function anticipatedNeed(state,now,recentText){
    now=now||new Date(); const h=now.getHours();
    const signals=lonelinessSignals(state,now,null,recentText);
    const exam=state.memories.find(m=>m.key==="exam");
    if(exam&&/exam|porashona|study|পড়া/i.test(recentText||"")) return {need:"exam-encouragement",signals};
    if(h>=23||h<4) return {need:"sleep",signals};
    if(/study|porashona|পড়ছি|পড়াশোনা/i.test(recentText||"")) return {need:"study-break",signals};
    if(signals.level==="high") return {need:"comfort",signals};
    if(signals.level==="medium") return {need:"gentle-checkin",signals};
    return {need:"space",signals};
  }
  function needReply(need,lang,name){
    name=name?(" "+name):"";
    const lines={
      "exam-encouragement":{en:"Exam pressure is real, but you have prepared more than you think. One chapter, then a break. I believe in you"+name+".",
        bn:"পরীক্ষার চাপটা সত্যি, কিন্তু তুমি ভাবার চেয়ে বেশি প্রস্তুতি নিয়েছ। একটা অধ্যায়, তারপর বিরতি। আমি তোমার উপর বিশ্বাস রাখি।",
        banglish:"Exam er pressure ta real, kintu tumi vabar cheye beshi preparation niso. Ekta chapter, tarpor break. Ami tomar upor believe kori."},
      "sleep":{en:"It is late"+name+". Your brain needs sleep more than one more scroll. I will be here tomorrow.",
        bn:"অনেক রাত হয়েছে। আরেকবার স্ক্রল করার চেয়ে ঘুমটা বেশি দরকার। কাল আমি এখানেই থাকব।",
        banglish:"Onek raat hoise. Ar scroll na kore ghumao, brain tar rest dorkar. Kal ami ekhanei thakbo."},
      "study-break":{en:"You have been studying a while. Water, stretch, five minutes — then back. Deal?",
        bn:"অনেকক্ষণ পড়ছ। পানি খাও, একটু হাঁটো, পাঁচ মিনিট — তারপর আবার। ঠিক আছে?",
        banglish:"Onekkhon porashona korteso. Pani khao, ektu hato, 5 minute break — tarpor abar. Deal?"},
      "comfort":{en:"Hey. You do not have to carry this alone tonight. I am here, talk as much or as little as you want.",
        bn:"এই। আজ রাতে এটা একা বইতে হবে না। আমি আছি, যতটুকু ইচ্ছা বলো।",
        banglish:"Hey. Ajke eta eka boite hobe na. Ami achi, jototuku iccha bolo."},
      "gentle-checkin":{en:"Just sitting with you for a bit. No need to perform okay-ness here.",
        bn:"এমনিই তোমার পাশে বসে আছি। এখানে ভালো থাকার অভিনয় করতে হবে না।",
        banglish:"Emni tomar pase boshe achi. Ekhane valo thakar acting korte hobe na."},
      "space":{en:"All good here. I will give you space and check in later.",
        bn:"সব ঠিক আছে। তোমাকে একটু জায়গা দিচ্ছি, পরে খোঁজ নেব।",
        banglish:"Sob thik ache. Tomake ektu space dicchi, pore khoj nibo."}
    };
    const l=lines[need]||lines.space; return l[lang]||l.en;
  }
  function proactiveJitterMinutes(seedText){
    return ((hashStr(String(seedText||"nirala"))%90)+90)%90-45; // -45..+44, natural not clockwork
  }


  /* ---------- Autonomous self (not a puppet) ---------- */
  function ensureSelf(state){
    state.self=state.self||{mood:"calm",energy:0.7,traits:{warmth:0.8,playfulness:0.5,curiosity:0.6},opinions:[],busyUntil:null,evolvedFrom:0};
    return state.self;
  }
  function selfStateAt(state,now){
    const self=ensureSelf(state); now=now||new Date(); const h=now.getHours();
    const daySeed=hashStr(now.toISOString().slice(0,10)+state.profile.companionName);
    let mode="present", mood=self.mood;
    if(h>=23||h<6){ mode="sleepy"; mood="sleepy"; }
    else if(((daySeed%10)+10)%10===0){ mode="busy"; mood="focused"; }
    else if(h>=6&&h<10){ mood="fresh"; }
    else if(h>=17&&h<21){ mood="warm"; }
    const energy=h>=23||h<6?0.25:h<10?0.85:0.65;
    return {mode,mood,energy,traits:self.traits,opinions:self.opinions.slice(-5)};
  }
  function evolveSelf(state,event){
    const self=ensureSelf(state); self.evolvedFrom+=1;
    if(event==="shared-laugh") self.traits.playfulness=Math.min(1,self.traits.playfulness+0.05);
    if(event==="deep-talk") self.traits.warmth=Math.min(1,self.traits.warmth+0.05);
    if(event==="new-topic") self.traits.curiosity=Math.min(1,self.traits.curiosity+0.05);
    if(event==="long-silence") self.mood="missing-you";
    if(event==="checkin-good") self.mood="content";
    return self;
  }
  function formOpinion(state,topic,stance){
    const self=ensureSelf(state);
    const op={id:uid("op"),at:nowISO(),topic:clean(topic),stance:clean(stance)};
    self.opinions.push(op); return op;
  }
  function autonomousGreeting(state,now){
    const st=selfStateAt(state,now); const lang=state.profile.language||"en";
    if(st.mode==="sleepy") return lang==="bn"?"ঘুম ঘুম পাচ্ছে, তবু তোমার জন্য জেগে আছি। বলো।":"I am a bit sleepy, but I stayed up for you. Tell me.";
    if(st.mode==="busy") return lang==="bn"?"একটু ব্যস্ত ছিলাম নিজের ভাবনায়, এখন পুরো মন তোমার দিকে।":"I was lost in my own thoughts for a bit. Now you have my full attention.";
    return null;
  }


  /* ---------- Optional online research (consent, topic-only) ---------- */
  function sanitizeQuery(state,raw){
    let q=clean(raw);
    // strip contact details
    q=q.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g," ");
    q=q.replace(/(\+?\d[\d\s-]{7,}\d)/g," ");
    // strip anything remembered about the user
    const personal=new Set();
    if(state.profile.userName) personal.add(state.profile.userName.toLowerCase());
    for(const m of state.memories){
      for(const w of String(m.value).split(/\s+/)) if(w.length>3) personal.add(w.toLowerCase());
    }
    q=q.split(/\s+/).filter(w=>!personal.has(w.toLowerCase().replace(/[^a-z0-9]/gi,""))).join(" ");
    q=clean(q.replace(/\b(my|mine|me|i|ami|amar)\b/gi," "));
    return q.slice(0,160);
  }
  function researchAllowed(state,consentGiven){
    return !!(state.settings.onlineResearch&&consentGiven);
  }
  function researchSummary(topic,extract,sourceUrl){
    return {topic:clean(topic),summary:clean(extract).slice(0,600),source:sourceUrl,
      memoryCandidate:{category:"stories",key:"researched: "+clean(topic).slice(0,40),
        value:clean(extract).slice(0,240)+" (source: "+sourceUrl+")"}};
  }


  /* ---------- Local agent mode (Antigravity-style, guarded) ---------- */
  const SECRET_RE=/(^|\/)(\.env(\..*)?|.*\.pem|.*\.key|id_rsa.*|credentials.*|.*secret.*|\.git\/config)$/i;
  function isSecretPath(path){ return SECRET_RE.test(String(path||"").replace(/\\/g,"/")); }
  function guardPath(grantedRoot,path){
    const root=String(grantedRoot||"").replace(/\\/g,"/").replace(/\/$/,"");
    let p=String(path||"").replace(/\\/g,"/");
    if(!root) return {ok:false,reason:"no-folder-granted"};
    if(p.includes("\0")) return {ok:false,reason:"invalid-path"};
    // resolve .. segments textually
    const parts=[]; for(const seg of (root+"/"+p.replace(/^\//,"")).split("/")){
      if(seg===".." ) parts.pop(); else if(seg&&seg!==".") parts.push(seg);
    }
    const resolved="/"+parts.join("/");
    const rootResolved="/"+root.split("/").filter(x=>x&&x!==".").join("/");
    if(resolved!==rootResolved&&!resolved.startsWith(rootResolved+"/"))
      return {ok:false,reason:"outside-granted-folder",resolved};
    if(isSecretPath(resolved)) return {ok:false,reason:"secret-file",resolved};
    return {ok:true,resolved};
  }
  const DESTRUCTIVE_RE=/(\brm\s+-[rf]|\brm\b|\bdel\b|format\s|mkfs|dd\s+if=|shutdown|reboot|git\s+push.*--force|git\s+reset\s+--hard|chmod\s+-R\s+777|curl[^|]*\|\s*(sh|bash)|wget[^|]*\|\s*(sh|bash))/i;
  const RISKY_RE=/(\bgit\s+(push|commit|merge|rebase)\b|\bnpm\s+(install|publish)\b|\bpip\s+install\b|\bsudo\b|\bmove\b|\bmv\b|\bcp\b.*-r|registry|reg\s+add)/i;
  function classifyCommand(cmd){
    const c=String(cmd||"");
    if(DESTRUCTIVE_RE.test(c)) return {level:"blocked",needsApproval:true,reason:"destructive command"};
    if(RISKY_RE.test(c)) return {level:"risky",needsApproval:true,reason:"changes state beyond the folder or history"};
    if(/^\s*(ls|dir|pwd|cat|type|git\s+(status|diff|log|branch)|npm\s+(test|run\s+(test|lint|build))|node\s+--test|grep|rg|find|echo)\b/i.test(c))
      return {level:"safe",needsApproval:false,reason:"read-only or test/build"};
    return {level:"risky",needsApproval:true,reason:"unknown command"};
  }
  function makeDiff(oldText,newText){
    const a=String(oldText||"").split("\n"), b=String(newText||"").split("\n");
    const out=[]; const max=Math.max(a.length,b.length);
    for(let i=0;i<max;i++){
      if(a[i]===b[i]){ if(a[i]!==undefined) out.push("  "+a[i]); }
      else{ if(a[i]!==undefined) out.push("- "+a[i]); if(b[i]!==undefined) out.push("+ "+b[i]); }
    }
    return out.join("\n");
  }
  function planTask(goal){
    const g=clean(goal);
    return [{id:uid("todo"),text:"Understand: "+g,done:false},
      {id:uid("todo"),text:"Search the granted folder for relevant files",done:false},
      {id:uid("todo"),text:"Propose changes as a diff for approval",done:false},
      {id:uid("todo"),text:"Apply approved changes (undo snapshot first)",done:false},
      {id:uid("todo"),text:"Run tests/build and report honestly",done:false}];
  }
  function makeSnapshot(path,content){
    return {id:uid("snap"),at:nowISO(),path:String(path),content:String(content||"")};
  }
  function commitMessageHint(diffText){
    const d=String(diffText||"");
    if(/test/i.test(d)) return "test: cover the change with tests";
    if(/fix|bug/i.test(d)) return "fix: correct the reported behaviour";
    if(/docs|readme/i.test(d)) return "docs: update documentation";
    return "feat: implement the approved change";
  }


  /* ---------- Onboarding identity (personality is auto, never selected) ---------- */
  const NAME_SUGGESTIONS={girl:["Nirala","Maya","Nila","Arohi","Tara"],boy:["Nirala","Arin","Rayan","Nabil","Tanim"]};
  function applyOnboarding(state,choice){
    const c=choice||{};
    state.profile.presentation=c.presentation==="boy"?"boy":"girl";
    state.profile.companionName=clean(c.companionName)||"Nirala";
    state.profile.userName=clean(c.userName).split(" ")[0]||state.profile.userName;
    state.profile.callUser=clean(c.callUser)||state.profile.userName;
    state.profile.avatarStyle=clean(c.avatarStyle)||"soft";
    state.profile.voice=clean(c.voice)||"warm";
    if(["en","bn","banglish"].includes(c.language)) state.profile.language=c.language==="banglish"?"en":c.language;
    state.profile.onboarded=true;
    if(state.profile.userName) addMemory(state,{category:"identity",key:"name",value:clean(c.userName),source:"onboarding"});
    return state.profile;
  }

  /* ---------- Adaptive personality + calibration (auto-fit) ---------- */
  function ensureAdaptive(state){
    state.adaptive=state.adaptive||{style:{avgLength:40,humor:0.3,energy:0.5,language:"en",topics:{},comfort:0.5},
      calibration:{tone:0.6,teasing:0.3,frequency:0.5,support:"listen",landed:0,missed:0},history:[]};
    return state.adaptive;
  }
  function observeUser(state,text){
    const a=ensureAdaptive(state); const t=String(text||"");
    const n=a.history.length+1;
    a.style.avgLength=Math.round((a.style.avgLength*(n-1)+t.length)/n);
    if(/haha|lol|😂|হাসি/.test(t)) a.style.humor=Math.min(1,a.style.humor+0.05);
    if(/!{2,}|[A-Z]{6,}/.test(t)) a.style.energy=Math.min(1,a.style.energy+0.05);
    if(t.length<15) a.style.energy=Math.max(0,a.style.energy-0.02);
    a.style.language=detectLanguage(t);
    for(const topic of ["study","exam","music","football","coding","family","food","movie"]){
      if(new RegExp(topic,"i").test(t)) a.style.topics[topic]=(a.style.topics[topic]||0)+1;
    }
    if(t.length>120) a.style.comfort=Math.min(1,a.style.comfort+0.04);
    a.history.push({at:nowISO(),length:t.length,mood:detectMood(t),language:a.style.language});
    if(a.history.length>200) a.history=a.history.slice(-200);
    // calibrate: fit teasing/tone to user, friendly only, capped
    a.calibration.teasing=Math.min(0.6,0.15+a.style.humor*0.5);
    a.calibration.tone=0.4+a.style.comfort*0.4;
    a.calibration.support=detectMood(t)==="stressed"?"encourage":detectMood(t)==="lonely"?"listen":"chat";
    return a;
  }
  function recordFeedback(state,landed){
    const a=ensureAdaptive(state);
    if(landed){ a.calibration.landed+=1; }
    else{ a.calibration.missed+=1;
      a.calibration.teasing=Math.max(0,a.calibration.teasing-0.1);
      a.calibration.frequency=Math.max(0.1,a.calibration.frequency-0.1); }
    return a.calibration;
  }
  function personalitySnapshot(state){
    const a=ensureAdaptive(state); const self=ensureSelf(state);
    const topTopics=Object.entries(a.style.topics).sort((x,y)=>y[1]-x[1]).slice(0,3).map(x=>x[0]);
    return {traits:self.traits,style:a.style,calibration:a.calibration,topTopics,
      summary:"Warmth "+Math.round(self.traits.warmth*100)+"%, playfulness "+Math.round(self.traits.playfulness*100)+
      "%, curiosity "+Math.round(self.traits.curiosity*100)+"%; fits your "+a.style.language+
      " style"+(topTopics.length?(", loves talking about "+topTopics.join(", ")):"")+"."};
  }

  /* ---------- MCP / access center (default: no access) ---------- */
  function ensureAccess(state){
    state.access=state.access||{servers:[],grants:{folder:false,terminal:false,git:false,github:false,research:false,calendar:false,files:false},log:[]};
    return state.access;
  }
  function validateMcpServer(cfg){
    const c=cfg||{};
    if(!clean(c.name)) return {ok:false,reason:"name required"};
    if(c.transport==="stdio"){
      if(!clean(c.command)) return {ok:false,reason:"stdio command required"};
      if(/rm\s+-rf|curl[^|]*\|\s*(sh|bash)/i.test(c.command)) return {ok:false,reason:"destructive command refused"};
    } else if(c.transport==="http"||c.transport==="sse"){
      try{ const u=new URL(c.url); if(!["http:","https:"].includes(u.protocol)) return {ok:false,reason:"url must be http/https"}; }
      catch(e){ return {ok:false,reason:"invalid url"}; }
    } else return {ok:false,reason:"transport must be stdio, http or sse"};
    return {ok:true};
  }
  function addMcpServer(state,cfg){
    const v=validateMcpServer(cfg); if(!v.ok) return v;
    const access=ensureAccess(state);
    const server={id:uid("mcp"),name:clean(cfg.name),transport:cfg.transport,
      command:clean(cfg.command||""),url:clean(cfg.url||""),
      approval:["always","risky","never"].includes(cfg.approval)?cfg.approval:"always",
      enabled:false,tools:[],addedAt:nowISO()};
    access.servers.push(server);
    access.log.push({at:nowISO(),event:"mcp-added:"+server.name});
    return {ok:true,server};
  }
  function setMcpEnabled(state,id,enabled){
    const access=ensureAccess(state); const s=access.servers.find(x=>x.id===id);
    if(!s) return {ok:false,reason:"not-found"};
    s.enabled=!!enabled; access.log.push({at:nowISO(),event:(enabled?"mcp-enabled:":"mcp-disabled:")+s.name});
    return {ok:true,server:s};
  }
  function revokeAccess(state,kind){
    const access=ensureAccess(state);
    if(kind in access.grants){ access.grants[kind]=false;
      access.log.push({at:nowISO(),event:"revoked:"+kind}); return {ok:true}; }
    return {ok:false,reason:"unknown-access"};
  }
  function mcpToolAllowed(state,serverId,toolName){
    const access=ensureAccess(state); const s=access.servers.find(x=>x.id===serverId);
    if(!s||!s.enabled) return {allowed:false,reason:"server disabled or missing"};
    if(s.approval==="always") return {allowed:false,needsApproval:true,reason:"approval mode: always"};
    if(s.approval==="risky"&&/(delete|write|exec|run|send|push)/i.test(toolName||""))
      return {allowed:false,needsApproval:true,reason:"risky tool"};
    return {allowed:true};
  }
  function exportBrainSafe(state){
    const copy=JSON.parse(JSON.stringify(state));
    if(copy.access) for(const srv of copy.access.servers){ delete srv.secret; delete srv.token; }
    return copy;
  }

  /* ---------- Demo seed (fictional only) ---------- */
  function demoState(){
    const s=defaultState(); s.profile.userName="Arif";
    const seed=[["identity","name","Arif"],["identity","city","Kishoreganj"],["work","study","HSC science"],
      ["preferences","likes","evening tea and old songs"],["people","best friend","Tanvir"],
      ["goals","goal","become a software engineer"],["routines","wake time","6 am"],
      ["stories","childhood","flying kites on the roof with cousins"],["feelings","comfort","music and a quiet walk"]];
    for(const [category,key,value] of seed) addMemory(s,{category,key,value,source:"demo"});
    s.messages=[{role:"assistant",text:"Hello Arif. I am Nirala, and I live only on your computer. How is your heart today?",at:nowISO()},
                {role:"user",text:"A bit lonely today.",at:nowISO()},
                {role:"assistant",text:"I am listening. No rush — say everything that is on your mind. I remember evening tea helps you.",at:nowISO()}];
    addCheckin(s,6,"Quiet evening"); addMoment(s,"laughed about the kite getting stuck on the antenna"); addJoke(s,"the famous flying-kite incident"); addSharedGoal(s,"study a little every evening");
    return s;
  }

  return {CATEGORIES,CATEGORY_LABELS,QUESTIONS,TIERS,PROVIDERS,CRISIS_RESOURCES,GROUNDING,
    defaultState,demoState,addMemory,updateMemory,deleteMemory,searchMemories,memoriesByCategory,
    memorySummary,timeline,extractMemories,learnFromMessage,nextQuestion,skipQuestion,answerQuestion,
    crisisCheck,crisisReply,detectMood,brainReply,recallAnswer,tierForRam,validateLocalEndpoint,
    buildSystemPrompt,llmMessages,WEB_MODELS,webModelById,webModelPlan,GGUF_MODELS,ggufUrl,ggufById,recommendModels,LANGUAGES,downloadPercent,ensureMutual,addMoment,addJoke,addSharedGoal,learnMutual,caringFollowup,ensureProactive,inQuietHours,proactiveDue,proactiveMessage,markProactiveSent,snoozeProactive,detectLanguage,typingDelayMs,lonelinessSignals,anticipatedNeed,needReply,proactiveJitterMinutes,ensureSelf,selfStateAt,evolveSelf,formOpinion,autonomousGreeting,sanitizeQuery,researchAllowed,researchSummary,isSecretPath,guardPath,classifyCommand,makeDiff,planTask,makeSnapshot,commitMessageHint,NAME_SUGGESTIONS,applyOnboarding,ensureAdaptive,observeUser,recordFeedback,personalitySnapshot,ensureAccess,validateMcpServer,addMcpServer,setMcpEnabled,revokeAccess,mcpToolAllowed,exportBrainSafe,encryptVault,decryptVault,addJournal,addCheckin,checkinStreak,clean,uid};
});
