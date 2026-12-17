"use strict";
const test=require("node:test"); const assert=require("node:assert");
const fs=require("node:fs"); const path=require("node:path");
const C=require("../src/core.js");

test("default state is offline, no key, consent defaults",()=>{
  const s=C.defaultState(); assert.equal(s.settings.mode,"offline");
  assert.equal(s.consent.health,false); assert.equal(s.profile.companionName,"Nirala");});
test("addMemory stores and categorizes",()=>{
  const s=C.defaultState(); const r=C.addMemory(s,{category:"identity",key:"name",value:"Arif"});
  assert.equal(r.ok,true); assert.equal(s.memories.length,1);});
test("consent-off category is refused",()=>{
  const s=C.defaultState(); const r=C.addMemory(s,{category:"health",key:"x",value:"y"});
  assert.equal(r.ok,false); assert.equal(r.reason,"consent-off"); assert.equal(s.memories.length,0);});
test("conflict update keeps history",()=>{
  const s=C.defaultState(); C.addMemory(s,{category:"identity",key:"city",value:"Dhaka"});
  const r=C.addMemory(s,{category:"identity",key:"city",value:"Kishoreganj"});
  assert.equal(r.updated,true); assert.equal(s.memories.length,1);
  assert.equal(s.memories[0].value,"Kishoreganj"); assert.equal(s.memories[0].history[0].value,"Dhaka");});
test("duplicate memory not stored twice",()=>{
  const s=C.defaultState(); C.addMemory(s,{category:"goals",key:"goal",value:"engineer"});
  const r=C.addMemory(s,{category:"goals",key:"goal",value:"Engineer"});
  assert.equal(r.duplicate,true); assert.equal(s.memories.length,1);});
test("updateMemory and deleteMemory",()=>{
  const s=C.defaultState(); const r=C.addMemory(s,{category:"preferences",key:"likes",value:"tea"});
  C.updateMemory(s,r.memory.id,"coffee"); assert.equal(s.memories[0].value,"coffee");
  assert.equal(C.deleteMemory(s,r.memory.id),true); assert.equal(s.memories.length,0);});
test("searchMemories ranks relevant first",()=>{
  const s=C.demoState(); const hits=C.searchMemories(s,"tea");
  assert.ok(hits.length>=1); assert.match(hits[0].value,/tea/);});
test("memoriesByCategory covers all categories",()=>{
  const by=C.memoriesByCategory(C.demoState());
  for(const c of C.CATEGORIES) assert.ok(Array.isArray(by[c]));});
test("memorySummary mentions categories",()=>{
  assert.match(C.memorySummary(C.demoState()),/Identity/);});
test("timeline merges memory journal checkin sorted desc",()=>{
  const s=C.demoState(); C.addJournal(s,"Felt calm"); const t=C.timeline(s);
  assert.ok(t.length>=11); assert.ok(t[0].at>=t[t.length-1].at);});
test("extract name",()=>{ assert.deepEqual(C.extractMemories("My name is Rafi")[0],
  {category:"identity",key:"name",value:"Rafi"});});
test("extract city and age",()=>{
  const f=C.extractMemories("I live in Kishoreganj. I am 17 years old");
  assert.ok(f.some(x=>x.key==="city")); assert.ok(f.some(x=>x.key==="age"&&x.value==="17"));});
test("extract likes and goal",()=>{
  const f=C.extractMemories("I love football. My goal is to become an engineer");
  assert.ok(f.some(x=>x.category==="preferences")); assert.ok(f.some(x=>x.category==="goals"));});
test("extract people",()=>{
  const f=C.extractMemories("My best friend is Tanvir. My mother is Fatema");
  assert.ok(f.some(x=>x.key==="best friend")); assert.ok(f.some(x=>x.key==="mother"));});
test("extract routines",()=>{
  const f=C.extractMemories("I wake up at 6 am and I sleep at 11 pm");
  assert.ok(f.some(x=>x.key==="wake time")); assert.ok(f.some(x=>x.key==="sleep time"));});
test("learnFromMessage saves and sets userName",()=>{
  const s=C.defaultState(); const learned=C.learnFromMessage(s,"My name is Arif and I live in Dhaka");
  assert.ok(learned.length>=2); assert.equal(s.profile.userName,"Arif");});
test("nextQuestion skips known and consent-off",()=>{
  const s=C.defaultState(); C.addMemory(s,{category:"identity",key:"name",value:"Arif"});
  const q=C.nextQuestion(s); assert.notEqual(q.key,"name");});
test("skipQuestion advances",()=>{
  const s=C.defaultState(); const q1=C.nextQuestion(s); C.skipQuestion(s,q1);
  assert.notEqual(C.nextQuestion(s).key,q1.key); assert.equal(s.stats.questionsSkipped,1);});
test("answerQuestion stores memory",()=>{
  const s=C.defaultState(); const q=C.nextQuestion(s); C.answerQuestion(s,q,"Arif");
  assert.equal(s.profile.userName,"Arif"); assert.equal(s.stats.questionsAnswered,1);});
test("questions can be disabled",()=>{
  const s=C.defaultState(); s.settings.askQuestions=false; assert.equal(C.nextQuestion(s),null);});
test("crisis detection EN and BN",()=>{
  assert.equal(C.crisisCheck("I want to die"),true);
  assert.equal(C.crisisCheck("আমি মরে যেতে চাই"),true);
  assert.equal(C.crisisCheck("I had a good day"),false);});
test("crisis reply has Bangladesh resources",()=>{
  assert.match(C.crisisReply("en"),/09612-119911/); assert.match(C.crisisReply("en"),/999/);
  assert.match(C.crisisReply("bn"),/09612-119911/);});
test("brain crisis path overrides",()=>{
  const r=C.brainReply(C.defaultState(),"I want to kill myself");
  assert.equal(r.crisis,true); assert.match(r.text,/Kaan Pete Roi/);});
test("mood detection",()=>{
  assert.equal(C.detectMood("I feel so lonely"),"lonely");
  assert.equal(C.detectMood("exam pressure is huge"),"stressed");
  assert.equal(C.detectMood("hello there"),"calm");});
test("vent reply is empathetic and recalls",()=>{
  const s=C.demoState(); const r=C.brainReply(s,"I feel lonely, evening tea is not helping",{ventMode:true});
  assert.match(r.text,/listening|say anything|heavy/i);});
test("greeting mentions local-only",()=>{
  assert.match(C.brainReply(C.defaultState(),"hello").text,/only on your computer/);});
test("recall name",()=>{
  assert.match(C.brainReply(C.demoState(),"What is my name?").text,/Arif/);});
test("recall what do you remember",()=>{
  assert.match(C.brainReply(C.demoState(),"What do you remember about me?").text,/Kishoreganj/);});
test("recall goal",()=>{
  assert.match(C.brainReply(C.demoState(),"What is my dream?").text,/software engineer/);});
test("bangla greeting",()=>{
  const s=C.defaultState(); s.profile.language="bn";
  assert.match(C.brainReply(s,"হ্যালো").text,/কম্পিউটার/);});
test("tierForRam tiers",()=>{
  assert.equal(C.tierForRam(4).id,"offline"); assert.equal(C.tierForRam(8).id,"small");
  assert.equal(C.tierForRam(16).id,"medium"); assert.equal(C.tierForRam(64).id,"large");});
test("offline tier needs no download",()=>{ assert.equal(C.TIERS[0].download,"0 MB");});
test("localhost endpoint allowed",()=>{
  assert.equal(C.validateLocalEndpoint("http://127.0.0.1:11434/v1").ok,true);
  assert.equal(C.validateLocalEndpoint("http://localhost:1234/v1").ok,true);});
test("cloud endpoint refused",()=>{
  const r=C.validateLocalEndpoint("https://api.openai.com/v1");
  assert.equal(r.ok,false); assert.match(r.reason,/never sends/);});
test("invalid endpoint refused",()=>{ assert.equal(C.validateLocalEndpoint("not a url").ok,false);});
test("providers are localhost only",()=>{
  for(const p of C.PROVIDERS) if(p.endpoint) assert.equal(C.validateLocalEndpoint(p.endpoint).ok,true);});
test("system prompt discloses AI and includes memory",()=>{
  const p=C.buildSystemPrompt(C.demoState());
  assert.match(p,/You are an AI/); assert.match(p,/Arif/); assert.match(p,/not a therapist/);});
test("vault encrypt decrypt roundtrip",async()=>{
  const s=C.demoState(); const v=await C.encryptVault(s,"correct horse battery");
  assert.equal(v.app,"nirala-vault"); assert.ok(!JSON.stringify(v).includes("Kishoreganj"));
  const back=await C.decryptVault(v,"correct horse battery");
  assert.equal(back.profile.userName,"Arif"); assert.equal(back.memories.length,s.memories.length);});
test("vault wrong passphrase fails",async()=>{
  const v=await C.encryptVault(C.demoState(),"right-pass");
  await assert.rejects(()=>C.decryptVault(v,"wrong-pass"));});
test("vault rejects foreign file",async()=>{
  await assert.rejects(()=>C.decryptVault({app:"other"},"x"),/Not a Nirala vault/);});
test("journal and checkin clamp mood",()=>{
  const s=C.defaultState(); C.addJournal(s,"Quiet day"); const c=C.addCheckin(s,99,"ok");
  assert.equal(s.journal.length,1); assert.equal(c.mood,10);});
test("checkin streak",()=>{
  const s=C.defaultState(); const today=new Date();
  for(let i=0;i<3;i++){ const d=new Date(today); d.setDate(d.getDate()-i);
    s.checkins.push({id:"c"+i,at:d.toISOString(),mood:7,note:""}); }
  assert.equal(C.checkinStreak(s),3);});
test("demo seed is fictional and complete",()=>{
  const s=C.demoState(); assert.ok(s.memories.length>=9); assert.ok(s.messages.length>=3);});
test("core has no network calls",()=>{
  const src=fs.readFileSync(path.join(__dirname,"..","src","core.js"),"utf8");
  assert.ok(!/fetch\(|XMLHttpRequest/.test(src));
  const urls=src.match(/https?:\/\/[^\s"']+/g)||[];
  for(const u of urls) assert.ok(u.includes("127.0.0.1")||u.startsWith("https://huggingface.co/"),"core external "+u);});
test("public app external URLs are only localhost, consented research, and public LLM files",()=>{
  const dir=path.join(__dirname,"..","public");
  for(const f of fs.readdirSync(dir)){
    if(!/\.(html|js|css|json)$/.test(f)) continue;
    const src=fs.readFileSync(path.join(dir,f),"utf8");
    const urls=src.match(/https?:\/\/[^\s"'<>]+/g)||[];
    for(const u of urls) assert.ok(u.includes("127.0.0.1")||u.includes("localhost")||u.includes("en.wikipedia.org")
      ||u.startsWith("https://cdn.jsdelivr.net/npm/@huggingface/transformers@")
      ||u.includes("ollama.com")||u.startsWith("https://huggingface.co/"),f+" has external "+u);
  }});
test("grounding exercises exist",()=>{ assert.ok(C.GROUNDING.length>=4);});
test("crisis resources listed",()=>{ assert.ok(C.CRISIS_RESOURCES.length>=3);});

/* mutual-friend dynamics */
test("mutual moment/joke/shared goal stored",()=>{
  const s=C.defaultState(); C.addMoment(s,"laughed at the kite");
  C.addJoke(s,"kite incident"); C.addSharedGoal(s,"study nightly");
  assert.equal(s.mutual.moments.length,1); assert.equal(s.mutual.jokes.length,1);
  assert.equal(s.mutual.sharedGoals.length,1);});
test("learnMutual extracts joke and shared goal",()=>{
  const s=C.defaultState(); C.learnMutual(s,"Remember this joke: the bus driver story");
  C.learnMutual(s,"Our shared goal is to read 10 pages daily");
  assert.equal(s.mutual.jokes.length,1); assert.equal(s.mutual.sharedGoals.length,1);});
test("caring followup uses mood then goal",()=>{
  const s=C.demoState(); assert.match(C.caringFollowup(s,"en"),/dream|rough|joke|moments/);});
test("companion identity is original, never a real person",()=>{
  const s=C.defaultState(); assert.equal(s.profile.companionName,"Nirala");
  assert.ok(!JSON.stringify(s).match(/Jim|Catty/));});
/* proactive messaging */
test("quiet hours wrap midnight",()=>{
  const s=C.defaultState();
  assert.equal(C.inQuietHours(s,new Date("2026-12-17T23:30:00")),true);
  assert.equal(C.inQuietHours(s,new Date("2026-12-17T03:00:00")),true);
  assert.equal(C.inQuietHours(s,new Date("2026-12-17T12:00:00")),false);});
test("proactive due respects pause and snooze",()=>{
  const s=C.defaultState(); const noon=new Date("2026-12-17T12:00:00");
  assert.equal(C.proactiveDue(s,noon).due,true);
  s.proactive.paused=true; assert.equal(C.proactiveDue(s,noon).due,false);
  s.proactive.paused=false; C.snoozeProactive(s,4,noon);
  assert.equal(C.proactiveDue(s,noon).reason,"snoozed");});
test("proactive frequency gap",()=>{
  const s=C.defaultState(); const noon=new Date("2026-12-17T12:00:00");
  C.markProactiveSent(s,noon);
  assert.equal(C.proactiveDue(s,new Date("2026-12-17T14:00:00")).due,false);
  assert.equal(C.proactiveDue(s,new Date("2026-12-17T21:00:00")).due,true);});
test("proactive morning and night messages",()=>{
  const s=C.demoState();
  assert.equal(C.proactiveMessage(s,new Date("2026-12-17T08:00:00")).category,"morning");
  assert.equal(C.proactiveMessage(s,new Date("2026-12-17T21:30:00")).category,"night");});
test("proactive miss-you after long silence",()=>{
  const s=C.demoState(); const now=new Date("2026-12-20T12:00:00");
  const msg=C.proactiveMessage(s,now,new Date("2026-12-17T12:00:00"));
  assert.equal(msg.category,"missyou"); assert.match(msg.text,/miss/);});
test("proactive category toggles respected",()=>{
  const s=C.defaultState(); s.proactive.categories.morning=false;
  s.proactive.categories.checkin=false; s.proactive.categories.followup=false;
  s.proactive.categories.goal=false; s.proactive.categories.missyou=false;
  assert.equal(C.proactiveMessage(s,new Date("2026-12-17T08:00:00")),null);});
test("brain backup restore round-trip preserves mutual+proactive",async()=>{
  const s=C.demoState(); C.addJoke(s,"secret joke");
  const vault=await C.encryptVault(s,"brain-pass-123");
  const file=JSON.stringify(vault); // this is the .brain file content
  const back=await C.decryptVault(JSON.parse(file),"brain-pass-123");
  assert.equal(back.mutual.jokes.at(-1).text,"secret joke");
  assert.ok(back.proactive); assert.equal(back.memories.length,s.memories.length);});

/* human-like sensing */
test("language detection en/bn/banglish",()=>{
  assert.equal(C.detectLanguage("I feel lonely today"),"en");
  assert.equal(C.detectLanguage("আমার মন খারাপ"),"bn");
  assert.equal(C.detectLanguage("ami onek eka lagtese ajke"),"banglish");});
test("brain replies in banglish when user writes banglish",()=>{
  const r=C.brainReply(C.defaultState(),"ami onek eka lagtese, mon kharap");
  assert.match(r.text,/shunchi|safe|bujh/);});
test("typing delay realistic and bounded",()=>{
  assert.ok(C.typingDelayMs("hi")>=600);
  assert.ok(C.typingDelayMs("x".repeat(500))<=4200);
  assert.ok(C.typingDelayMs("a longer message here")>C.typingDelayMs("hi"));});
test("loneliness signals: late night + silence + tone = high",()=>{
  const s=C.defaultState();
  const sig=C.lonelinessSignals(s,new Date("2026-12-20T01:00:00"),new Date("2026-12-17T01:00:00"),"I feel lonely");
  assert.equal(sig.level,"high"); assert.ok(sig.reasons.includes("late-night"));});
test("loneliness signals low on normal day",()=>{
  const sig=C.lonelinessSignals(C.defaultState(),new Date("2026-12-17T12:00:00"),new Date("2026-12-17T11:00:00"),"hello");
  assert.equal(sig.level,"low");});
test("anticipated needs: sleep, study break, exam, comfort",()=>{
  const s=C.demoState();
  assert.equal(C.anticipatedNeed(s,new Date("2026-12-17T23:30:00"),"hi").need,"sleep");
  assert.equal(C.anticipatedNeed(s,new Date("2026-12-17T15:00:00"),"study kortesi").need,"study-break");
  C.addMemory(s,{category:"dates",key:"exam",value:"20 Dec"});
  assert.equal(C.anticipatedNeed(s,new Date("2026-12-17T15:00:00"),"exam niye tension").need,"exam-encouragement");});
test("need replies match language, no emoji spam",()=>{
  assert.match(C.needReply("sleep","banglish","Arif"),/ghum/);
  assert.match(C.needReply("comfort","bn",""),/আমি আছি/);
  assert.ok(!/[\u{1F600}-\u{1F64F}]/u.test(C.needReply("comfort","en","")));});
test("proactive jitter is natural range",()=>{
  for(const seed of ["a","b","2026-12-17","morning"]){
    const j=C.proactiveJitterMinutes(seed); assert.ok(j>=-45&&j<=44); }});

/* autonomous self */
test("self state sleepy at night, present by day",()=>{
  const s=C.defaultState();
  assert.equal(C.selfStateAt(s,new Date("2026-12-17T02:00:00")).mode,"sleepy");
  assert.ok(["present","busy"].includes(C.selfStateAt(s,new Date("2026-12-17T12:00:00")).mode));});
test("personality evolves from shared history",()=>{
  const s=C.defaultState(); const before=s.self.traits.playfulness;
  C.evolveSelf(s,"shared-laugh"); C.evolveSelf(s,"deep-talk");
  assert.ok(s.self.traits.playfulness>before); assert.equal(s.self.evolvedFrom,2);});
test("companion forms own opinions",()=>{
  const s=C.defaultState(); C.formOpinion(s,"evening tea","underrated, best part of the day");
  assert.equal(C.selfStateAt(s).opinions.length,1);});
test("autonomous greeting when sleepy",()=>{
  assert.match(C.autonomousGreeting(C.defaultState(),new Date("2026-12-17T02:00:00")),/sleepy/);});
test("no personality scripting in state controls",()=>{
  const s=C.defaultState();
  assert.ok(!("personalityScript" in s.settings));
  assert.ok(s.proactive && s.consent); // safety/privacy controls remain
});

/* online research privacy */
test("sanitizeQuery strips personal data",()=>{
  const s=C.demoState();
  const q=C.sanitizeQuery(s,"my name Arif from Kishoreganj, research black holes, email a@b.com phone 01712345678");
  assert.ok(!/Arif|Kishoreganj|a@b|01712/i.test(q)); assert.match(q,/black holes/);});
test("research requires toggle and consent",()=>{
  const s=C.defaultState();
  assert.equal(C.researchAllowed(s,true),false);
  s.settings.onlineResearch=true;
  assert.equal(C.researchAllowed(s,false),false);
  assert.equal(C.researchAllowed(s,true),true);});
test("research summary cites source, memory only as candidate",()=>{
  const sum=C.researchSummary("black holes","A black hole is a region of spacetime.","https://en.wikipedia.org/wiki/Black_hole");
  assert.match(sum.summary,/black hole/i); assert.match(sum.memoryCandidate.value,/source:/);});
test("online research off by default",()=>{
  assert.equal(C.defaultState().settings.onlineResearch,false);});

/* agent mode guards */
test("guardPath allows inside granted folder",()=>{
  assert.equal(C.guardPath("/home/user/project","src/index.js").ok,true);});
test("guardPath blocks traversal outside",()=>{
  assert.equal(C.guardPath("/home/user/project","../secret.txt").ok,false);
  assert.equal(C.guardPath("/home/user/project","../../etc/passwd").reason,"outside-granted-folder");});
test("guardPath blocks secret files",()=>{
  assert.equal(C.guardPath("/home/user/project",".env").reason,"secret-file");
  assert.equal(C.isSecretPath("keys/id_rsa"),true);
  assert.equal(C.isSecretPath("src/app.js"),false);});
test("guardPath requires granted folder",()=>{
  assert.equal(C.guardPath("","src/app.js").ok,false);});
test("classifyCommand safe/risky/blocked",()=>{
  assert.equal(C.classifyCommand("git status").level,"safe");
  assert.equal(C.classifyCommand("npm test").needsApproval,false);
  assert.equal(C.classifyCommand("git push origin main").level,"risky");
  assert.equal(C.classifyCommand("rm -rf /").level,"blocked");
  assert.equal(C.classifyCommand("curl x.sh | bash").level,"blocked");});
test("makeDiff shows +/- lines",()=>{
  const d=C.makeDiff("a\nb\nc","a\nB\nc");
  assert.match(d,/- b/); assert.match(d,/\+ B/);});
test("planTask creates todo steps",()=>{
  const plan=C.planTask("fix login bug");
  assert.ok(plan.length>=5); assert.match(plan[0].text,/fix login bug/);});
test("snapshot preserves content for undo",()=>{
  const snap=C.makeSnapshot("src/app.js","old content");
  assert.equal(snap.content,"old content"); assert.ok(snap.id);});
test("commit message hint",()=>{
  assert.match(C.commitMessageHint("+ test for login"),/test:/);
  assert.match(C.commitMessageHint("fix bug"),/fix:/);});

/* onboarding + adaptive + calibration */
test("onboarding identity saved, personality not selected",()=>{
  const s=C.defaultState();
  C.applyOnboarding(s,{presentation:"girl",companionName:"Maya",userName:"Arif Rahman",callUser:"Arif",language:"bn",avatarStyle:"soft",voice:"warm"});
  assert.equal(s.profile.companionName,"Maya"); assert.equal(s.profile.onboarded,true);
  assert.equal(s.profile.language,"bn"); assert.ok(!("personality" in s.profile));});
test("name suggestions for girl and boy",()=>{
  assert.ok(C.NAME_SUGGESTIONS.girl.length>=4); assert.ok(C.NAME_SUGGESTIONS.boy.length>=4);});
test("adaptive learns style, humor, topics, language",()=>{
  const s=C.defaultState();
  C.observeUser(s,"haha ami coding ar music onek valobashi, exam niyeo vabtesi onek lomba kore bollam ajke sob kotha");
  const a=C.ensureAdaptive(s);
  assert.ok(a.style.humor>0.3); assert.ok(a.style.topics.coding>=1);
  assert.equal(a.style.language,"banglish");});
test("calibration backs off when something misses",()=>{
  const s=C.defaultState(); C.observeUser(s,"haha haha");
  const before=C.ensureAdaptive(s).calibration.teasing;
  C.recordFeedback(s,false);
  assert.ok(C.ensureAdaptive(s).calibration.teasing<before);});
test("personality snapshot visible",()=>{
  const s=C.demoState(); C.observeUser(s,"I love coding and music");
  assert.match(C.personalitySnapshot(s).summary,/Warmth/);});
test("teasing stays friendly capped",()=>{
  const s=C.defaultState();
  for(let i=0;i<30;i++) C.observeUser(s,"haha lol");
  assert.ok(C.ensureAdaptive(s).calibration.teasing<=0.6);});
/* MCP access center */
test("access defaults to none",()=>{
  const s=C.defaultState(); const a=C.ensureAccess(s);
  assert.ok(Object.values(a.grants).every(v=>v===false)); assert.equal(a.servers.length,0);});
test("mcp server validation",()=>{
  assert.equal(C.validateMcpServer({name:"fs",transport:"stdio",command:"npx server-filesystem"}).ok,true);
  assert.equal(C.validateMcpServer({name:"x",transport:"stdio",command:"rm -rf /"}).ok,false);
  assert.equal(C.validateMcpServer({name:"x",transport:"http",url:"not-a-url"}).ok,false);
  assert.equal(C.validateMcpServer({name:"x",transport:"carrier-pigeon"}).ok,false);});
test("mcp add disabled by default, enable, tool approval",()=>{
  const s=C.defaultState();
  const r=C.addMcpServer(s,{name:"files",transport:"stdio",command:"npx server-filesystem",approval:"risky"});
  assert.equal(r.server.enabled,false);
  assert.equal(C.mcpToolAllowed(s,r.server.id,"read_file").allowed,false);
  C.setMcpEnabled(s,r.server.id,true);
  assert.equal(C.mcpToolAllowed(s,r.server.id,"read_file").allowed,true);
  assert.equal(C.mcpToolAllowed(s,r.server.id,"delete_file").needsApproval,true);});
test("revoke access",()=>{
  const s=C.defaultState(); C.ensureAccess(s).grants.folder=true;
  assert.equal(C.revokeAccess(s,"folder").ok,true);
  assert.equal(C.ensureAccess(s).grants.folder,false);});
test("brain export strips secrets",()=>{
  const s=C.defaultState();
  const r=C.addMcpServer(s,{name:"gh",transport:"http",url:"https://example.com/mcp"});
  r.server.secret="topsecret"; r.server.token="abc";
  const out=JSON.stringify(C.exportBrainSafe(s));
  assert.ok(!out.includes("topsecret")); assert.ok(!out.includes('"abc"'));});
/* built-in LLM engine */
test("web models have honest sizes and repos",()=>{
  assert.equal(C.WEB_MODELS.length,3);
  for(const m of C.WEB_MODELS){ assert.ok(m.repo.includes("/")); assert.ok(m.sizeWebGPU>50); assert.ok(m.sizeWASM>=m.sizeWebGPU); }});
test("web model plan picks webgpu q4f16 or wasm q8",()=>{
  const gpu=C.webModelPlan("qwen3-06",true);
  assert.equal(gpu.device,"webgpu"); assert.equal(gpu.dtype,"q4f16"); assert.equal(gpu.sizeMB,570);
  const wasm=C.webModelPlan("qwen3-06",false);
  assert.equal(wasm.device,"wasm"); assert.equal(wasm.dtype,"q8"); assert.equal(wasm.sizeMB,618);
  assert.equal(C.webModelPlan("nope",true).model.id,"qwen3-06");});
test("download percent clamps",()=>{
  assert.equal(C.downloadPercent(50,100),50);
  assert.equal(C.downloadPercent(200,100),100);
  assert.equal(C.downloadPercent(10,0),0);});
test("llm messages carry memory, personality, vent mode, no duplicate user turn",()=>{
  const s=C.demoState(); s.settings.ventMode=true;
  s.messages.push({role:"user",text:"ami lonely feel kortesi",at:new Date().toISOString()});
  const msgs=C.llmMessages(s,"ami lonely feel kortesi");
  assert.equal(msgs[0].role,"system");
  assert.ok(msgs[0].content.includes("VENT MODE"));
  assert.ok(msgs[0].content.includes("Kishoreganj"));
  assert.ok(msgs[0].content.includes("Banglish"));
  assert.equal(msgs.filter(m=>m.content==="ami lonely feel kortesi").length,1);
  assert.equal(msgs[msgs.length-1].role,"user");});
test("default web model is balanced qwen3",()=>{
  assert.equal(C.defaultState().settings.webModel,"qwen3-06");});
test("gguf catalog verified sizes, sha, urls",()=>{
  assert.equal(C.GGUF_MODELS.length,3);
  assert.equal(C.ggufById("gguf-mid").sizeMB,1107);
  for(const m of C.GGUF_MODELS){ assert.match(m.sha256,/^[0-9a-f]{64}$/);
    assert.ok(C.ggufUrl(m).startsWith("https://huggingface.co/")); assert.ok(m.file.endsWith(".gguf")); }});
test("hardware recommendation tiers",()=>{
  assert.equal(C.recommendModels({ramGB:3,webgpu:false,mobile:true}).tier,"weak");
  assert.equal(C.recommendModels({ramGB:3,webgpu:false,mobile:true}).webModelId,"smol360");
  assert.equal(C.recommendModels({ramGB:8,webgpu:true,mobile:false}).tier,"mid");
  assert.equal(C.recommendModels({ramGB:16,webgpu:true,mobile:false}).tier,"strong");
  assert.equal(C.recommendModels({ramGB:16,webgpu:true,mobile:true}).tier,"mid");
  assert.equal(C.recommendModels({ramGB:16,webgpu:true,mobile:false,storageFreeMB:500}).tier,"weak");});
test("languages broad with auto",()=>{
  assert.ok(C.LANGUAGES.length>=12); assert.equal(C.LANGUAGES[0].id,"auto");});
