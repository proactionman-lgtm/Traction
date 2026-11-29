(function(){
"use strict";
const $ = (s,el=document)=>el.querySelector(s);
const esc = s => String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]));
const pad = n => String(n).padStart(2,"0");
const fmtKey = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const parseKey = k => { const [y,m,d]=k.split("-").map(Number); return new Date(y,m-1,d); };
const today = () => { const d=new Date(); d.setHours(0,0,0,0); return d; };
const todayKey = () => fmtKey(today());
const addDays = (d,n) => { const x=new Date(d); x.setDate(x.getDate()+n); return x; };
const startOfWeek = d => { const x=new Date(d); x.setHours(0,0,0,0); x.setDate(x.getDate()-((x.getDay()+6)%7)); return x; };
const MON = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const shortDate = k => { if(!k) return ""; const d=parseKey(k); return `${MON[d.getMonth()]} ${d.getDate()}`; };
const longDate = k => { const d=parseKey(k); return `${MON[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`; };
const quarterOf = d => `Q${Math.floor(d.getMonth()/3)+1} ${d.getFullYear()}`;
const quarterEnd = d => { const q=Math.floor(d.getMonth()/3); return new Date(d.getFullYear(), q*3+3, 0); };
const uid = () => Math.random().toString(36).slice(2,10)+Date.now().toString(36);

// ---- state ----
const S = {
  view: (location.hash||"#home").slice(1),
  members:[], metrics:[], rocks:[], todos:[], issues:[], meetings:[],
  settings:{teamName:"Leadership Team", meetingDay:1, l10:[5,5,5,5,5,60,5]},
  canWrite:null, user:null, boards:[], loaded:false,
  showDoneTodos:false, showSolvedIssues:false, rockFilter:"all",
  mtg:null // live meeting runner state (per tab)
};
const VIEWS = [["home","Dashboard"],["scorecard","Scorecard"],["rocks","Rocks"],["todos","To-Dos"],["issues","Issues"],["meeting","Level 10"],["team","Team"]];
const SEGS = ["Segue","Scorecard","Rock review","Headlines","To-do list","IDS","Conclude"];

const memberName = id => (S.members.find(m=>m.id===id)||{}).name || "";
const memberShort = id => { const n=memberName(id); return n ? n.split(" ")[0] : "Unassigned"; };
const openTodos = () => S.todos.filter(t=>!t.done);
const openIssues = () => S.issues.filter(i=>i.status!=="solved");
const metricHit = (m,v) => { if(v==null||v==="") return null; const g=Number(m.goal); const x=Number(v); if(isNaN(g)||isNaN(x)) return null; return m.op==="<=" ? x<=g : m.op==="=" ? x===g : x>=g; };
const weeks = () => { const s=startOfWeek(today()); return Array.from({length:13},(_,i)=>fmtKey(addDays(s,-7*(12-i)))); };
const fmtVal = (m,v) => { if(v==null||v==="") return ""; const n=Number(v); if(isNaN(n)) return v; return m.unit==="$" ? "$"+n.toLocaleString() : m.unit==="%" ? n+"%" : n.toLocaleString(); };

// ---- rendering ----
let renderQueued=false;
function render(){
  if(renderQueued) return; renderQueued=true;
  requestAnimationFrame(()=>{ renderQueued=false;
    const a=document.activeElement;
    if(a && a.closest && a.closest("#main") && (a.tagName==="INPUT"||a.tagName==="TEXTAREA"||a.tagName==="SELECT")){ a.addEventListener("blur",()=>render(),{once:true}); return; }
    if(!S.user||!BOARD) return; renderNav(); renderMain();
  });
}
function renderNav(){
  const counts={scorecard:S.metrics.length, rocks:S.rocks.filter(r=>r.status!=="done").length, todos:openTodos().length, issues:openIssues().length, team:S.members.length};
  $("#nav").innerHTML = VIEWS.map(([k,l])=>`<button class="${S.view===k?"on":""}" data-view="${k}"><span>${l}</span>${counts[k]!=null?`<span class="count">${counts[k]}</span>`:""}</button>`).join("");
  $("#brandName").textContent = S.settings.teamName || "Traction";
}
function setView(v){ S.view=v; history.replaceState(null,"","#"+v); render(); $("#main").scrollTop=0; }
document.addEventListener("click",e=>{ const b=e.target.closest("[data-view]"); if(b) setView(b.dataset.view); });

function renderMain(){
  const m=$("#main"); const ro = S.canWrite===false ? `<div class="ro">You can view this board but not change it. Ask the owner for Contributor access.</div>` : "";
  const v=S.view;
  m.innerHTML = ro + ({home:vHome, scorecard:vScorecard, rocks:vRocks, todos:vTodos, issues:vIssues, meeting:vMeeting, team:vTeam}[v]||vHome)();
  wireMain(m);
}

function emptyState(title, text, btn){ return `<div class="empty"><strong>${esc(title)}</strong>${esc(text)}${btn?`<div style="margin-top:10px">${btn}</div>`:""}</div>`; }
const addBtn = (act,label) => S.canWrite===false ? "" : `<button class="btn primary" data-act="${act}">+ ${label}</button>`;

// Dashboard
function vHome(){
  const wk=weeks(); const cur=wk[12]; const prev=wk[11];
  const scored=S.metrics.filter(m=>m.values&&m.values[prev]!=null&&m.values[prev]!=="");
  const hits=scored.filter(m=>metricHit(m,m.values[prev])===true).length;
  const rocks=S.rocks.filter(r=>r.status!=="done"); const on=rocks.filter(r=>r.status!=="offtrack").length;
  const td=openTodos(); const over=td.filter(t=>t.due&&t.due<todayKey()).length;
  const iss=openIssues();
  const last=[...S.meetings].sort((a,b)=>b.date.localeCompare(a.date))[0];
  const misses=scored.filter(m=>metricHit(m,m.values[prev])===false);
  return `<div class="head"><div><div class="eyebrow">${quarterOf(today())} · week of ${shortDate(cur)}</div><h1>${esc(S.settings.teamName)}</h1><p>What the team committed to, and whether it is happening.</p></div>
    <div class="actions"><button class="btn primary" data-view="meeting">Run the Level 10</button></div></div>
  <div class="tiles">
    <div class="tile ${scored.length?(hits===scored.length?"good":hits/scored.length<.6?"bad":"warn"):""}" data-view="scorecard"><div class="eyebrow">Scorecard · last week</div><div class="big">${scored.length?`${hits}/${scored.length}`:"—"}</div><div class="sub">${scored.length?"measurables on goal":"no numbers entered yet"}</div></div>
    <div class="tile ${rocks.length?(on===rocks.length?"good":"warn"):""}" data-view="rocks"><div class="eyebrow">Rocks</div><div class="big">${rocks.length?`${on}/${rocks.length}`:"—"}</div><div class="sub">${rocks.length?"on track this quarter":"no rocks set"}</div></div>
    <div class="tile ${over?"bad":""}" data-view="todos"><div class="eyebrow">To-Dos</div><div class="big">${td.length}</div><div class="sub">${over?`${over} overdue`:"open"}</div></div>
    <div class="tile" data-view="issues"><div class="eyebrow">Issues</div><div class="big">${iss.length}</div><div class="sub">open for IDS</div></div>
    <div class="tile" data-view="meeting"><div class="eyebrow">Last L10</div><div class="big">${last?last.rating?last.rating.toFixed(1):"—":"—"}</div><div class="sub">${last?`rated on ${shortDate(last.date)}`:"no meetings logged"}</div></div>
  </div>
  <div class="grid2">
    <div class="card"><div class="cap"><h3>Off-track measurables</h3><span class="pill">${misses.length}</span></div>
      ${misses.length?`<ul class="list">${misses.map(m=>`<li><div class="grow"><div class="t">${esc(m.name)}</div><div class="m"><span>${esc(memberShort(m.ownerId))}</span><span class="num">${fmtVal(m,m.values[prev])} vs goal ${esc(m.op)} ${fmtVal(m,m.goal)}</span></div></div><span class="pill bad">Miss</span></li>`).join("")}</ul>`:emptyState("All green last week","Every measurable with a number entered hit its goal.")}
    </div>
    <div class="card"><div class="cap"><h3>Overdue & due this week</h3></div>
      ${(()=>{ const end=fmtKey(addDays(today(),7)); const l=td.filter(t=>t.due&&t.due<=end).sort((a,b)=>a.due.localeCompare(b.due)); return l.length?`<ul class="list">${l.map(t=>todoRow(t)).join("")}</ul>`:emptyState("Nothing due in the next 7 days","To-dos with a due date inside a week land here."); })()}
    </div>
    <div class="card"><div class="cap"><h3>Rocks at risk</h3></div>
      ${(()=>{ const l=rocks.filter(r=>r.status==="offtrack"||(r.due&&r.due<todayKey())); return l.length?`<ul class="list">${l.map(r=>rockRow(r)).join("")}</ul>`:emptyState("No rocks at risk","Off-track or past-due rocks show up here."); })()}
    </div>
    <div class="card"><div class="cap"><h3>Top issues</h3></div>
      ${(()=>{ const l=sortIssues(iss).slice(0,5); return l.length?`<ul class="list">${l.map(i=>issueRow(i,true)).join("")}</ul>`:emptyState("Issues list is clear","Add issues as they come up during the week."); })()}
    </div>
  </div>`;
}

// Scorecard
function spark(m,wk){
  const vals=wk.map(k=>m.values&&m.values[k]!=null&&m.values[k]!==""?Number(m.values[k]):null);
  const nums=vals.filter(v=>v!=null); if(nums.length<2) return "";
  const g=Number(m.goal); const all=isNaN(g)?nums:nums.concat(g); const lo=Math.min(...all), hi=Math.max(...all); const sp=hi-lo||1;
  const W=90,H=26; const x=i=>4+i*(W-8)/12; const y=v=>H-3-((v-lo)/sp)*(H-6);
  let d=""; vals.forEach((v,i)=>{ if(v==null) return; d+=(d&&vals[i-1]!=null?"L":"M")+x(i).toFixed(1)+" "+y(v).toFixed(1)+" "; });
  const gl=isNaN(g)?"":`<line x1="0" x2="${W}" y1="${y(g).toFixed(1)}" y2="${y(g).toFixed(1)}" stroke="var(--muted)" stroke-dasharray="2 2" stroke-width="1"/>`;
  const lastI=vals.map((v,i)=>v!=null?i:-1).filter(i=>i>=0).pop();
  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">${gl}<path d="${d}" fill="none" stroke="var(--accent)" stroke-width="1.5"/><circle cx="${x(lastI).toFixed(1)}" cy="${y(vals[lastI]).toFixed(1)}" r="2.2" fill="var(--accent)"/></svg>`;
}
function vScorecard(){
  const wk=weeks(); const cur=wk[12];
  const head=`<div class="head"><div><div class="eyebrow">Weekly measurables · 13 weeks</div><h1>Scorecard</h1><p>Enter last week's number in the column for that week. Green hits the goal, red misses it. Week columns are labeled by the Monday they start.</p></div><div class="actions">${addBtn("addMetric","Measurable")}</div></div>`;
  if(!S.metrics.length) return head+`<div class="card">${emptyState("No measurables yet","Add 5 to 15 numbers the team looks at every week: leads, proposals, revenue, on-time delivery, cash.",addBtn("addMetric","Add the first measurable"))}</div>`;
  const rows=[...S.metrics].sort((a,b)=>(a.order??0)-(b.order??0)).map(m=>{
    const hits=wk.filter(k=>metricHit(m,m.values&&m.values[k])===true).length; const scored=wk.filter(k=>metricHit(m,m.values&&m.values[k])!=null).length;
    return `<tr><td><div class="mname"><span>${esc(m.name)}</span><button class="btn ghost sm" data-act="editMetric" data-id="${m.id}" title="Edit">Edit</button></div><div class="mown">${esc(memberName(m.ownerId)||"Unassigned")}</div></td>
    <td class="goal num">${esc(m.op)} ${fmtVal(m,m.goal)}</td>
    ${wk.map(k=>{ const v=m.values&&m.values[k]; const h=metricHit(m,v); return `<td class="v ${h===true?"good":h===false?"bad":""} ${k===cur?"cur":""}"><input type="text" inputmode="decimal" id="sc-${m.id}-${k}" data-metric="${m.id}" data-week="${k}" value="${esc(v??"")}" ${S.canWrite===false?"readonly":""} aria-label="${esc(m.name)} week of ${shortDate(k)}"></td>`; }).join("")}
    <td class="spark">${spark(m,wk)}</td><td class="hit">${scored?`${hits}/${scored}`:"—"}</td></tr>`; }).join("");
  return head+`<div class="scroll"><table class="sc"><thead><tr><th>Measurable</th><th>Goal</th>${wk.map(k=>`<th class="${k===cur?"cur":""}">${shortDate(k)}</th>`).join("")}<th>Trend</th><th>Hit</th></tr></thead><tbody>${rows}</tbody></table></div>
  <p style="color:var(--muted);font-size:12px;margin-top:8px">Scroll sideways for earlier weeks. The current week is outlined; most teams fill in the previous week before the Level 10.</p>`;
}

// Rocks
function rockRow(r){
  const st=r.status==="done"?"good":r.status==="offtrack"?"bad":"good"; const lbl=r.status==="done"?"Done":r.status==="offtrack"?"Off track":"On track";
  const ms=(r.milestones||[]); const md=ms.filter(x=>x.done).length;
  const late=r.status!=="done"&&r.due&&r.due<todayKey();
  return `<li class="${r.status==="done"?"done":""}"><div class="grow"><div class="t">${esc(r.title)}</div><div class="m"><span>${esc(memberShort(r.ownerId))}</span><span class="${late?"overdue":""}">due ${esc(longDate(r.due))}</span>${ms.length?`<span>${md}/${ms.length} milestones</span>`:""}</div></div>
  ${S.canWrite===false?`<span class="pill ${st}">${lbl}</span>`:`<div class="seg"><button class="${r.status==="ontrack"||!r.status?"on":""}" data-act="rockStatus" data-id="${r.id}" data-v="ontrack">On</button><button class="${r.status==="offtrack"?"on":""}" data-act="rockStatus" data-id="${r.id}" data-v="offtrack">Off</button><button class="${r.status==="done"?"on":""}" data-act="rockStatus" data-id="${r.id}" data-v="done">Done</button></div><button class="btn ghost sm" data-act="editRock" data-id="${r.id}">Edit</button>`}</li>`;
}
function vRocks(){
  const q=quarterOf(today());
  const head=`<div class="head"><div><div class="eyebrow">90-day priorities · ${q}</div><h1>Rocks</h1><p>Three to seven priorities for the quarter, each with one owner and a due date. Mark them on or off track every week.</p></div><div class="actions"><div class="seg"><button class="${S.rockFilter==="all"?"on":""}" data-act="rockFilter" data-v="all">This quarter</button><button class="${S.rockFilter==="done"?"on":""}" data-act="rockFilter" data-v="done">Completed</button></div>${addBtn("addRock","Rock")}</div></div>`;
  let list=S.rockFilter==="done"?S.rocks.filter(r=>r.status==="done"):S.rocks.filter(r=>r.status!=="done");
  list=list.sort((a,b)=>(a.due||"").localeCompare(b.due||""));
  if(!list.length) return head+`<div class="card">${emptyState(S.rockFilter==="done"?"No completed rocks yet":"No rocks for "+q,S.rockFilter==="done"?"Rocks marked Done move here.":"Set the quarter's priorities so the Level 10 has something to review.",S.rockFilter==="done"?"":addBtn("addRock","Add a rock"))}</div>`;
  const byOwner={}; list.forEach(r=>{ (byOwner[r.ownerId||""]=byOwner[r.ownerId||""]||[]).push(r); });
  return head+Object.keys(byOwner).map(o=>`<div class="sub-h"><h3>${esc(memberName(o)||"Unassigned")}</h3><span class="pill">${byOwner[o].length}</span></div><div class="card"><ul class="list">${byOwner[o].map(rockRow).join("")}</ul></div>`).join("");
}

// To-Dos
function todoRow(t){
  const late=!t.done&&t.due&&t.due<todayKey();
  return `<li class="${t.done?"done":""}"><input type="checkbox" class="chk" id="td-${t.id}" data-act="toggleTodo" data-id="${t.id}" ${t.done?"checked":""} ${S.canWrite===false?"disabled":""} aria-label="Done"><div class="grow"><div class="t">${esc(t.title)}</div><div class="m"><span>${esc(memberShort(t.ownerId))}</span>${t.due?`<span class="${late?"overdue":""}">${late?"overdue · ":"due "}${shortDate(t.due)}</span>`:""}${t.done&&t.completedAt?`<span>done ${shortDate(t.completedAt)}</span>`:""}</div></div>${S.canWrite===false?"":`<button class="btn ghost sm" data-act="editTodo" data-id="${t.id}">Edit</button>`}</li>`;
}
function vTodos(){
  const head=`<div class="head"><div><div class="eyebrow">7-day commitments</div><h1>To-Dos</h1><p>Each to-do has one owner and should be done within seven days. Aim for 90% done when you review them in the Level 10.</p></div><div class="actions"><div class="seg"><button class="${!S.showDoneTodos?"on":""}" data-act="todoFilter" data-v="open">Open</button><button class="${S.showDoneTodos?"on":""}" data-act="todoFilter" data-v="done">Done</button></div>${addBtn("addTodo","To-do")}</div></div>`;
  const list=(S.showDoneTodos?S.todos.filter(t=>t.done).sort((a,b)=>(b.completedAt||"").localeCompare(a.completedAt||"")):openTodos().sort((a,b)=>(a.due||"9").localeCompare(b.due||"9")));
  if(!list.length) return head+`<div class="card">${emptyState(S.showDoneTodos?"Nothing completed yet":"No open to-dos","To-dos usually come out of the issues solved in the Level 10.",S.showDoneTodos?"":addBtn("addTodo","Add a to-do"))}</div>`;
  const rate=(()=>{ const cut=fmtKey(addDays(today(),-7)); const recent=S.todos.filter(t=>(t.createdAt||"")>=cut||(t.completedAt||"")>=cut||(!t.done&&t.due&&t.due>=cut&&t.due<=todayKey())); const d=recent.filter(t=>t.done).length; return recent.length?Math.round(100*d/recent.length):null; })();
  return head+(rate!=null?`<div class="tiles" style="grid-template-columns:repeat(auto-fit,minmax(170px,220px))"><div class="tile ${rate>=90?"good":rate>=70?"warn":"bad"}"><div class="eyebrow">7-day completion</div><div class="big">${rate}%</div><div class="sub">target 90%</div></div></div>`:"")+`<div class="card"><ul class="list">${list.map(todoRow).join("")}</ul></div>`;
}

// Issues
function sortIssues(l){ return [...l].sort((a,b)=>((a.priority||9)-(b.priority||9))||(a.createdAt||"").localeCompare(b.createdAt||"")); }
function issueRow(i,compact){
  return `<li class="${i.status==="solved"?"done":""}">${S.canWrite===false||i.status==="solved"?(i.priority&&i.priority<4?`<span class="pill accent">#${i.priority}</span>`:""):`<div class="prio">${[1,2,3].map(p=>`<button class="${i.priority===p?"on":""}" data-act="issuePrio" data-id="${i.id}" data-v="${p}" title="Priority ${p}">${p}</button>`).join("")}</div>`}<div class="grow"><div class="t">${esc(i.title)}</div><div class="m"><span>${esc(memberShort(i.ownerId))}</span>${i.createdAt?`<span>raised ${shortDate(i.createdAt)}</span>`:""}${i.notes&&!compact?`<span>${esc(i.notes)}</span>`:""}${i.status==="solved"&&i.solvedAt?`<span>solved ${shortDate(i.solvedAt)}</span>`:""}</div></div>${S.canWrite===false||compact?"":(i.status==="solved"?`<button class="btn ghost sm" data-act="reopenIssue" data-id="${i.id}">Reopen</button>`:`<button class="btn sm" data-act="solveIssue" data-id="${i.id}">Solved</button><button class="btn ghost sm" data-act="editIssue" data-id="${i.id}">Edit</button>`)}</li>`;
}
function vIssues(){
  const head=`<div class="head"><div><div class="eyebrow">Identify · Discuss · Solve</div><h1>Issues</h1><p>Anything in the way. Pick the top three before IDS, solve them one at a time, and turn each solution into a to-do.</p></div><div class="actions"><div class="seg"><button class="${!S.showSolvedIssues?"on":""}" data-act="issueFilter" data-v="open">Open</button><button class="${S.showSolvedIssues?"on":""}" data-act="issueFilter" data-v="solved">Solved</button></div>${addBtn("addIssue","Issue")}</div></div>`;
  const list=S.showSolvedIssues?[...S.issues.filter(i=>i.status==="solved")].sort((a,b)=>(b.solvedAt||"").localeCompare(a.solvedAt||"")):sortIssues(openIssues());
  if(!list.length) return head+`<div class="card">${emptyState(S.showSolvedIssues?"No solved issues yet":"Issues list is clear","Raise issues as they come up; the list is where the Level 10 spends most of its time.",S.showSolvedIssues?"":addBtn("addIssue","Add an issue"))}</div>`;
  return head+`<div class="card"><ul class="list">${list.map(i=>issueRow(i,false)).join("")}</ul></div>`;
}

// Level 10 meeting
function vMeeting(){
  const mt=S.mtg; const durs=S.settings.l10||[5,5,5,5,5,60,5];
  const total=durs.reduce((a,b)=>a+b,0);
  const past=[...S.meetings].sort((a,b)=>b.date.localeCompare(a.date));
  const avg=past.length?(past.filter(x=>x.rating).reduce((a,x)=>a+x.rating,0)/Math.max(1,past.filter(x=>x.rating).length)):null;
  if(!mt){
    return `<div class="head"><div><div class="eyebrow">Weekly meeting pulse · ${total} minutes</div><h1>Level 10 Meeting</h1><p>Same day, same time, same agenda. The runner keeps time per segment and pulls in the scorecard, rocks, to-dos and issues as you reach them.</p></div><div class="actions"><button class="btn primary" data-act="startMtg">Start meeting</button></div></div>
    <div class="grid2"><div class="card"><div class="cap"><h3>Agenda</h3><span class="pill">${total} min</span></div><ul class="list">${SEGS.map((s,i)=>`<li><div class="grow"><div class="t">${s}</div></div><span class="num" style="color:var(--muted)">${durs[i]} min</span></li>`).join("")}</ul></div>
    <div class="card"><div class="cap"><h3>Past meetings</h3>${avg?`<span class="pill accent">avg ${avg.toFixed(1)}</span>`:""}</div>${past.length?`<ul class="list">${past.slice(0,12).map(p=>`<li><div class="grow"><div class="t">${longDate(p.date)}</div><div class="m">${p.todosDone!=null?`<span>${p.todosDone}% to-dos done</span>`:""}${p.issuesSolved!=null?`<span>${p.issuesSolved} issues solved</span>`:""}${p.notes?`<span>${esc(p.notes)}</span>`:""}</div></div><span class="pill ${p.rating>=8?"good":p.rating>=6?"warn":"bad"}">${p.rating?p.rating.toFixed(1):"—"}</span></li>`).join("")}</ul>`:emptyState("No meetings logged","Run one and rate it at the end. The history shows up here.")}</div></div>`;
  }
  const i=mt.seg; const wk=weeks(); const prev=wk[11];
  const elapsed=Math.floor((Date.now()-mt.segStart)/1000); const budget=durs[i]*60; const left=budget-elapsed;
  const totalEl=Math.floor((Date.now()-mt.start)/1000);
  const clock=`${left<0?"-":""}${pad(Math.floor(Math.abs(left)/60))}:${pad(Math.abs(left)%60)}`;
  let body="";
  if(i===0) body=`<p>Go around the room. Each person shares one personal and one business best from the last seven days. No discussion.</p>`;
  if(i===1){ const rows=[...S.metrics].sort((a,b)=>(a.order??0)-(b.order??0)); body=rows.length?`<ul class="list">${rows.map(m=>{ const v=m.values&&m.values[prev]; const h=metricHit(m,v); return `<li><div class="grow"><div class="t">${esc(m.name)}</div><div class="m"><span>${esc(memberShort(m.ownerId))}</span><span class="num">${v==null||v===""?"no number":fmtVal(m,v)+" vs "+m.op+" "+fmtVal(m,m.goal)}</span></div></div>${h===true?`<span class="pill good">On</span>`:h===false?`<span class="pill bad">Off</span><button class="btn sm" data-act="dropIssue" data-text="${esc(m.name+" missed goal (week of "+shortDate(prev)+")")}" data-owner="${m.ownerId||""}">Drop to issues</button>`:`<span class="pill">—</span>`}</li>`; }).join("")}</ul><p style="color:var(--muted);font-size:12px;padding:8px 14px">Report numbers only. Anything off track drops to the issues list.</p>`:emptyState("No measurables","Add them on the Scorecard page."); }
  if(i===2){ const l=S.rocks.filter(r=>r.status!=="done"); body=l.length?`<ul class="list">${l.map(r=>rockRow(r).replace("</li>",`${r.status==="offtrack"?`<button class="btn sm" data-act="dropIssue" data-text="${esc("Rock off track: "+r.title)}" data-owner="${r.ownerId||""}">Drop to issues</button>`:""}</li>`)).join("")}</ul>`:emptyState("No rocks","Set them on the Rocks page."); }
  if(i===3) body=`<p>Customer and employee headlines: good news and bad news in a sentence each. Anything that needs discussion drops to the issues list.</p><div class="f"><label for="hl">Headline</label><div style="display:flex;gap:8px"><input type="text" id="hl" placeholder="e.g. ECOS executive presentation went well"><button class="btn" data-act="dropIssue" data-from="hl">Drop to issues</button></div></div>`;
  if(i===4){ const l=openTodos().sort((a,b)=>(a.due||"9").localeCompare(b.due||"9")); body=l.length?`<ul class="list">${l.map(todoRow).join("")}</ul><p style="color:var(--muted);font-size:12px;padding:8px 14px">Done or not done. Not done twice becomes an issue.</p>`:emptyState("No open to-dos","Nothing to review."); }
  if(i===5){ const l=sortIssues(openIssues()); body=`<div style="padding:10px 14px;display:flex;gap:8px;flex-wrap:wrap;align-items:center"><span class="eyebrow">Solved this meeting: ${mt.solved}</span><button class="btn sm" data-act="addIssue">+ Issue</button><button class="btn sm" data-act="addTodo">+ To-do</button></div>`+(l.length?`<ul class="list">${l.map(x=>issueRow(x,false)).join("")}</ul>`:emptyState("Issues list is clear","Add one above or move on to conclude.")); }
  if(i===6){ const td=openTodos(); body=`<div class="body"><p>Recap new to-dos (${td.length} open), agree the cascading messages, then everyone rates the meeting 1 to 10.</p>
    <div class="f"><label>Your rating</label><div class="rating">${[1,2,3,4,5,6,7,8,9,10].map(n=>`<button class="${mt.rating===n?"on":""}" data-act="rate" data-v="${n}">${n}</button>`).join("")}</div></div>
    <div class="f"><label for="mnotes">Cascading messages / notes</label><textarea id="mnotes">${esc(mt.notes||"")}</textarea></div>
    ${S.canWrite===false?"":`<button class="btn primary" data-act="finishMtg">Save and end meeting</button>`}</div>`; }
  return `<div class="head"><div><div class="eyebrow">Level 10 · ${longDate(mt.date)}</div><h1>${SEGS[i]}</h1></div><div class="timer"><div class="clock ${left<0?"over":""}" id="clock">${clock}</div><div class="tot">${durs[i]} min segment · ${pad(Math.floor(totalEl/60))}:${pad(totalEl%60)} total of ${total}</div><button class="btn" data-act="prevSeg" ${i===0?"disabled":""}>Back</button>${i<6?`<button class="btn primary" data-act="nextSeg">Next: ${SEGS[i+1]}</button>`:""}<button class="btn ghost" data-act="abortMtg">Discard</button></div></div>
  <div class="agenda"><div class="steps">${SEGS.map((s,k)=>`<button class="step ${k===i?"on":k<i?"past":""}" data-act="gotoSeg" data-v="${k}"><span class="n">${k+1}</span><span class="l">${s}</span><span class="min">${durs[k]}m</span></button>`).join("")}</div><div class="card">${body}</div></div>`;
}

// Team
function vTeam(){
  const head=`<div class="head"><div><div class="eyebrow">Who sits where</div><h1>Team</h1><p>People who can own a measurable, a rock, a to-do or an issue. Add the seat they hold on the accountability chart.</p></div><div class="actions">${addBtn("addMember","Person")}</div></div>`;
  const list=[...S.members].sort((a,b)=>(a.order??0)-(b.order??0)||a.name.localeCompare(b.name));
  const settings=S.canWrite===false?"":`<div class="card" style="margin-top:16px"><div class="cap"><h3>Board settings</h3></div><div class="body"><div class="frow"><div class="f"><label for="setName">Team name</label><input type="text" id="setName" value="${esc(S.settings.teamName)}"></div><div class="f"><label for="setDay">Level 10 day</label><select id="setDay">${["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"].map((d,k)=>`<option value="${k}" ${S.settings.meetingDay===k?"selected":""}>${d}</option>`).join("")}</select></div></div>
  <div class="f"><label>Segment minutes (${SEGS.join(" · ")})</label><div style="display:grid;grid-template-columns:repeat(7,minmax(40px,1fr));gap:6px">${SEGS.map((s,k)=>`<input type="number" min="1" id="seg${k}" value="${(S.settings.l10||[5,5,5,5,5,60,5])[k]}" aria-label="${s} minutes">`).join("")}</div></div>
  <button class="btn" data-act="saveSettings">Save settings</button></div></div>`;
  return head+(list.length?`<div class="card"><ul class="list">${list.map(m=>{ const n={metrics:S.metrics.filter(x=>x.ownerId===m.id).length, rocks:S.rocks.filter(x=>x.ownerId===m.id&&x.status!=="done").length, todos:openTodos().filter(x=>x.ownerId===m.id).length}; return `<li><div class="grow"><div class="t">${esc(m.name)}</div><div class="m">${m.seat?`<span>${esc(m.seat)}</span>`:""}<span>${n.metrics} measurables · ${n.rocks} rocks · ${n.todos} to-dos</span></div></div>${S.canWrite===false?"":`<button class="btn ghost sm" data-act="editMember" data-id="${m.id}">Edit</button>`}</li>`; }).join("")}</ul></div>`:`<div class="card">${emptyState("No one on the team yet","Add the people in the Level 10 so work can be assigned.",addBtn("addMember","Add a person"))}</div>`)+settings+dataCard();
}

// ---- dialogs ----
function dialog(title, fields, onSave, onDelete){
  const ov=document.createElement("div"); ov.className="ov";
  ov.innerHTML=`<form class="dlg" id="dlgForm"><h2>${esc(title)}</h2>${fields}<div class="foot"><div>${onDelete?`<button type="button" class="btn ghost danger" id="dlgDel">Delete</button>`:""}</div><div style="display:flex;gap:8px"><button type="button" class="btn" id="dlgCancel">Cancel</button><button type="submit" class="btn primary">Save</button></div></div></form>`;
  document.body.appendChild(ov);
  const close=()=>ov.remove();
  ov.addEventListener("click",e=>{ if(e.target===ov) close(); });
  $("#dlgCancel",ov).onclick=close;
  if(onDelete){ let armed=false; $("#dlgDel",ov).onclick=e=>{ if(!armed){ armed=true; e.target.textContent="Confirm delete"; return; } onDelete(); close(); }; }
  $("#dlgForm",ov).onsubmit=e=>{ e.preventDefault(); const f=e.target; const get=id=>{ const el=f.querySelector("#"+id); return el?el.value.trim():""; }; onSave(get,f); close(); };
  const first=ov.querySelector("input,select,textarea"); if(first) first.focus();
}
const ownerSel=(id,cur)=>`<div class="f"><label for="${id}">Owner</label><select id="${id}"><option value="">Unassigned</option>${[...S.members].sort((a,b)=>a.name.localeCompare(b.name)).map(m=>`<option value="${m.id}" ${m.id===cur?"selected":""}>${esc(m.name)}</option>`).join("")}</select></div>`;
const txt=(id,label,val,ph="",type="text")=>`<div class="f"><label for="${id}">${label}</label><input type="${type}" id="${id}" value="${esc(val??"")}" placeholder="${esc(ph)}"></div>`;

function metricDialog(m){
  m=m||{};
  dialog(m.id?"Edit measurable":"New measurable", txt("mName","Name",m.name,"e.g. First meetings booked")+ownerSel("mOwner",m.ownerId)+`<div class="frow">${txt("mGoal","Weekly goal",m.goal,"","number")}<div class="f"><label for="mOp">Goal rule</label><select id="mOp">${[[">=","At least (≥)"],["<=","At most (≤)"],["=","Exactly (=)"]].map(([v,l])=>`<option value="${v}" ${(m.op||">=")===v?"selected":""}>${l}</option>`).join("")}</select></div></div><div class="f"><label for="mUnit">Unit</label><select id="mUnit">${[["#","Count"],["$","Dollars"],["%","Percent"]].map(([v,l])=>`<option value="${v}" ${(m.unit||"#")===v?"selected":""}>${l}</option>`).join("")}</select></div>`,
    get=>{ const data={name:get("mName"),ownerId:get("mOwner"),goal:Number(get("mGoal")),op:get("mOp"),unit:get("mUnit")}; if(!data.name) return; if(m.id) upd("metrics",m.id,data); else add("metrics",{...data,order:S.metrics.length,values:{},createdAt:todayKey()}); },
    m.id?()=>del("metrics",m.id):null);
  $("#mGoal").step="any";
}
function rockDialog(r){
  r=r||{}; const ms=(r.milestones||[]).slice();
  dialog(r.id?"Edit rock":"New rock", txt("rTitle","Rock",r.title,"Specific, measurable, done by quarter end")+ownerSel("rOwner",r.ownerId)+txt("rDue","Due",r.due||fmtKey(quarterEnd(today())),"","date")+`<div class="f"><label>Milestones</label><div class="ms" id="msList"></div><button type="button" class="btn sm" id="msAdd">+ Milestone</button></div>`,
    get=>{ const data={title:get("rTitle"),ownerId:get("rOwner"),due:get("rDue"),milestones:[...document.querySelectorAll("#msList .row")].map(row=>({t:row.querySelector("input[type=text]").value.trim(),done:row.querySelector("input[type=checkbox]").checked})).filter(x=>x.t)}; if(!data.title) return; if(r.id) upd("rocks",r.id,data); else add("rocks",{...data,status:"ontrack",quarter:quarterOf(today()),createdAt:todayKey()}); },
    r.id?()=>del("rocks",r.id):null);
  const list=$("#msList"); const draw=()=>{ list.innerHTML=ms.map((x,i)=>`<div class="row"><input type="checkbox" class="chk" ${x.done?"checked":""} aria-label="Milestone done"><input type="text" value="${esc(x.t)}" placeholder="Milestone"><button type="button" class="btn ghost sm" data-i="${i}">×</button></div>`).join(""); list.querySelectorAll("button").forEach(b=>b.onclick=()=>{ sync(); ms.splice(Number(b.dataset.i),1); draw(); }); };
  const sync=()=>{ [...list.querySelectorAll(".row")].forEach((row,i)=>{ ms[i]={t:row.querySelector("input[type=text]").value,done:row.querySelector("input[type=checkbox]").checked}; }); };
  $("#msAdd").onclick=()=>{ sync(); ms.push({t:"",done:false}); draw(); list.querySelector(".row:last-child input[type=text]").focus(); };
  draw();
}
function todoDialog(t,preset){
  t=t||{}; preset=preset||{};
  dialog(t.id?"Edit to-do":"New to-do", txt("tTitle","To-do",t.title||preset.title,"One action, one owner")+ownerSel("tOwner",t.ownerId||preset.ownerId)+txt("tDue","Due",t.due||fmtKey(addDays(today(),7)),"","date"),
    get=>{ const data={title:get("tTitle"),ownerId:get("tOwner"),due:get("tDue")}; if(!data.title) return; if(t.id) upd("todos",t.id,data); else add("todos",{...data,done:false,createdAt:todayKey()}); },
    t.id?()=>del("todos",t.id):null);
}
function issueDialog(i,preset){
  i=i||{}; preset=preset||{};
  dialog(i.id?"Edit issue":"New issue", txt("iTitle","Issue",i.title||preset.title,"State the real issue, not the symptom")+ownerSel("iOwner",i.ownerId||preset.ownerId)+`<div class="f"><label for="iNotes">Notes</label><textarea id="iNotes">${esc(i.notes||"")}</textarea></div>`,
    get=>{ const data={title:get("iTitle"),ownerId:get("iOwner"),notes:get("iNotes")}; if(!data.title) return; if(i.id) upd("issues",i.id,data); else add("issues",{...data,status:"open",priority:9,createdAt:todayKey()}); },
    i.id?()=>del("issues",i.id):null);
}
function memberDialog(m){
  m=m||{};
  dialog(m.id?"Edit person":"Add person", txt("pName","Name",m.name)+txt("pSeat","Seat / role",m.seat,"e.g. Integrator, Sales lead"),
    get=>{ const data={name:get("pName"),seat:get("pSeat")}; if(!data.name) return; if(m.id) upd("members",m.id,data); else add("members",{...data,order:S.members.length}); },
    m.id?()=>del("members",m.id):null);
}

// ---- actions ----
function wireMain(m){
  m.querySelectorAll("input[data-metric]").forEach(inp=>{
    const save=async()=>{ const v=inp.value.trim(); const met=S.metrics.find(x=>x.id===inp.dataset.metric); if(!met) return; const old=met.values&&met.values[inp.dataset.week]; if((old??"")===v) return; const val=v===""?null:(isNaN(Number(v))?v:Number(v)); await upd("metrics",met.id,{values:{[inp.dataset.week]:val}}); };
    inp.addEventListener("change",save);
    inp.addEventListener("keydown",e=>{ if(e.key==="Enter"){ e.preventDefault(); inp.blur(); } if(e.key==="ArrowRight"||e.key==="ArrowLeft"){ const td=inp.closest("td"); const n=e.key==="ArrowRight"?td.nextElementSibling:td.previousElementSibling; const ni=n&&n.querySelector("input"); if(ni){ e.preventDefault(); ni.focus(); ni.select(); } } });
  });
}
document.addEventListener("click", async e=>{
  const b=e.target.closest("[data-act]"); if(!b) return; const act=b.dataset.act, id=b.dataset.id, v=b.dataset.v;
  const byId=(c)=>S[c].find(x=>x.id===id);
  switch(act){
    case "addMetric": return metricDialog();
    case "editMetric": return metricDialog(byId("metrics"));
    case "addRock": return rockDialog();
    case "editRock": return rockDialog(byId("rocks"));
    case "rockStatus": return upd("rocks",id,{status:v,completedAt:v==="done"?todayKey():null});
    case "rockFilter": S.rockFilter=v; return render();
    case "addTodo": return todoDialog();
    case "editTodo": return todoDialog(byId("todos"));
    case "todoFilter": S.showDoneTodos=v==="done"; return render();
    case "addIssue": return issueDialog();
    case "editIssue": return issueDialog(byId("issues"));
    case "issueFilter": S.showSolvedIssues=v==="solved"; return render();
    case "issuePrio": { const i=byId("issues"); const p=Number(v); const np=i.priority===p?9:p; if(np<4){ const other=S.issues.find(x=>x.id!==id&&x.priority===np&&x.status!=="solved"); if(other) await upd("issues",other.id,{priority:9}); } return upd("issues",id,{priority:np}); }
    case "solveIssue": if(S.mtg) S.mtg.solved++; return upd("issues",id,{status:"solved",solvedAt:todayKey(),priority:9});
    case "reopenIssue": return upd("issues",id,{status:"open",solvedAt:null});
    case "addMember": return memberDialog();
    case "editMember": return memberDialog(byId("members"));
    case "saveSettings": { const l10=SEGS.map((s,k)=>Math.max(1,Number($("#seg"+k).value)||1)); return setDoc("settings/app",{teamName:$("#setName").value.trim()||"Leadership Team",meetingDay:Number($("#setDay").value),l10}); }
    case "dropIssue": { let text=b.dataset.text; if(b.dataset.from){ const el=$("#"+b.dataset.from); text=el.value.trim(); if(!text) return; el.value=""; } return issueDialog(null,{title:text,ownerId:b.dataset.owner||""}); }
    case "startMtg": S.mtg={date:todayKey(),start:Date.now(),seg:0,segStart:Date.now(),solved:0,rating:null,notes:"",openTodosAtStart:openTodos().length}; startClock(); return render();
    case "nextSeg": case "prevSeg": case "gotoSeg": { if(!S.mtg) return; const n=act==="nextSeg"?S.mtg.seg+1:act==="prevSeg"?S.mtg.seg-1:Number(v); if(n<0||n>6) return; const ta=$("#mnotes"); if(ta) S.mtg.notes=ta.value; S.mtg.seg=n; S.mtg.segStart=Date.now(); return render(); }
    case "rate": S.mtg.rating=Number(v); { const ta=$("#mnotes"); if(ta) S.mtg.notes=ta.value; } return render();
    case "abortMtg": S.mtg=null; stopClock(); return render();
    case "finishMtg": { const mt=S.mtg; const ta=$("#mnotes"); const notes=ta?ta.value.trim():mt.notes; const doneToday=S.todos.filter(t=>t.done&&t.completedAt===mt.date).length; const pool=doneToday+openTodos().length; const todosDone=pool?Math.round(100*doneToday/pool):null; await add("meetings",{date:mt.date,rating:mt.rating,notes,issuesSolved:mt.solved,todosDone,minutes:Math.round((Date.now()-mt.start)/60000)}); S.mtg=null; stopClock(); toast("Meeting saved"); return render(); }
  }
});
document.addEventListener("change", e=>{
  const c=e.target.closest("[data-act=toggleTodo]"); if(c){ upd("todos",c.dataset.id,{done:c.checked,completedAt:c.checked?todayKey():null}); }
});
let clockTimer=null;
function startClock(){ stopClock(); clockTimer=setInterval(()=>{ if(!S.mtg) return stopClock(); const el=$("#clock"); if(!el) return; const durs=S.settings.l10||[5,5,5,5,5,60,5]; const left=durs[S.mtg.seg]*60-Math.floor((Date.now()-S.mtg.segStart)/1000); el.textContent=`${left<0?"-":""}${pad(Math.floor(Math.abs(left)/60))}:${pad(Math.abs(left)%60)}`; el.classList.toggle("over",left<0); },1000); }
function stopClock(){ if(clockTimer) clearInterval(clockTimer); clockTimer=null; }
function toast(t){ const d=document.createElement("div"); d.className="toast"; d.textContent=t; document.body.appendChild(d); setTimeout(()=>d.remove(),2200); }


// ---- data (Supabase) ----
const COLS=["members","metrics","rocks","todos","issues","meetings"];
const CFG={...(window.TRACTION_CONFIG||{})}; if(typeof CFG.url==="string") CFG.url=CFG.url.trim().replace(/\/(rest|auth)\/v1\/?$/,"").replace(/\/+$/,""); if(typeof CFG.anonKey==="string") CFG.anonKey=CFG.anonKey.trim();
const BOARD_NAMES={leadership:"Leadership L10",sales:"Sales L10"};
const DEFAULTS={leadership:{teamName:"Leadership Team",meetingDay:4,l10:[5,5,5,5,5,60,5]},sales:{teamName:"Sales Team",meetingDay:2,l10:[5,5,5,5,5,30,5]}};
let sb=null, BOARD=null, chan=null;
function localDoc(col,id){ return col==="settings"?S.settings:(S[col]||[]).find(x=>x.id===id); }
function merge(a,b){ const o={...(a||{})}; for(const k in b){ const v=b[k]; o[k]=(v&&typeof v==="object"&&!Array.isArray(v)&&o[k]&&typeof o[k]==="object"&&!Array.isArray(o[k]))?merge(o[k],v):v; } return o; }
function applyLocal(col,id,data){
  if(col==="settings"){ if(data) S.settings={...DEFAULTS[BOARD],...data}; return; }
  const arr=S[col]; if(!arr) return; const i=arr.findIndex(x=>x.id===id);
  if(data===null){ if(i>=0) arr.splice(i,1); } else if(i>=0) arr[i]={...data,id}; else arr.push({...data,id});
}
async function write(col,id,data){ const {error}=await sb.from("items").upsert({board:BOARD,col,id,data,updated_at:new Date().toISOString()}); if(error) throw error; }
async function add(col,data){ if(!sb) return toast("Not connected"); const id=uid(); applyLocal(col,id,data); render(); try{ await write(col,id,data); }catch(err){ dbErr(err); } }
async function upd(col,id,data){ if(!sb) return toast("Not connected"); const cur=localDoc(col,id)||{}; const {id:_drop,...rest}=cur; const next=merge(rest,data); applyLocal(col,id,next); render(); try{ await write(col,id,next); }catch(err){ dbErr(err); } }
async function del(col,id){ if(!sb) return toast("Not connected"); applyLocal(col,id,null); render(); try{ const {error}=await sb.from("items").delete().match({board:BOARD,col,id}); if(error) throw error; }catch(err){ dbErr(err); } }
async function setDoc(path,data){ if(!sb) return toast("Not connected"); const [col,id]=path.split("/"); applyLocal(col,id,data); render(); try{ await write(col,id,data); toast("Saved"); }catch(err){ dbErr(err); } }
function dbErr(err){ console.warn(err); const msg=(err&&err.message)||""; if((err&&err.code)==="42501"||/row-level security|permission/i.test(msg)){ S.canWrite=false; toast("You don't have permission to change this board"); render(); } else toast("Couldn't save; try again"); }

async function loadBoard(){
  COLS.forEach(c=>S[c]=[]); S.settings={...DEFAULTS[BOARD]}; S.loaded=false;
  const {data,error}=await sb.from("items").select("col,id,data").eq("board",BOARD);
  if(error){ console.warn(error); toast("Couldn't load the board; reload to try again"); return; }
  (data||[]).forEach(r=>applyLocal(r.col,r.id,r.data)); S.loaded=true; renderBoardSwitch(); render();
}
function listen(){
  if(chan) sb.removeChannel(chan);
  chan=sb.channel("traction-items").on("postgres_changes",{event:"*",schema:"public",table:"items"},p=>{
    const r=p.eventType==="DELETE"?p.old:p.new; if(!r||r.board!==BOARD) return;
    applyLocal(r.col,r.id,p.eventType==="DELETE"?null:r.data); render();
  }).subscribe();
}
function renderBoardSwitch(){
  const el=$("#boardSw"); if(!el) return;
  if(!S.boards||S.boards.length<2){ el.innerHTML=S.boards&&S.boards.length?`<div class="bsw-one">${esc(BOARD_NAMES[BOARD]||BOARD)}</div>`:""; return; }
  el.innerHTML=`<label class="bsw-l" for="boardSel">Board</label><select id="boardSel">${S.boards.map(b=>`<option value="${esc(b)}" ${b===BOARD?"selected":""}>${esc(BOARD_NAMES[b]||b)}</option>`).join("")}</select>`;
  $("#boardSel").onchange=async e=>{ BOARD=e.target.value; try{ localStorage.setItem("traction.board",BOARD); }catch(_){} S.mtg=null; stopClock(); await loadBoard(); };
}

// ---- sign-in ----
function screen(html){ $("#nav").innerHTML=""; $("#boardSw").innerHTML=""; $("#main").innerHTML=`<div class="login card">${html}</div>`; }
function showSetup(){ screen(`<h2>Almost ready</h2><p>This board isn't connected to its database yet. Tim adds the project address and public key to <code>config.js</code> in the repository.</p>`); $("#foot").textContent=""; }
function showLogin(msg){
  screen(`<h2>Sign in to ProAction Traction</h2><p>Enter your ProAction email. We'll email you a sign-in link, so there's no password.</p>
  <form id="loginForm"><div class="f"><label for="loginEmail">Email</label><input type="email" id="loginEmail" autocomplete="email" placeholder="you@proactiongroup.com" required></div>
  <button class="btn primary" type="submit">Send sign-in link</button></form>
  <div id="loginNext" hidden><p id="loginMsg"></p><form id="codeForm"><div class="f"><label for="loginCode">Or type the code from the email</label><input type="text" id="loginCode" inputmode="numeric" autocomplete="one-time-code"></div><button class="btn" type="submit">Sign in with code</button></form></div>
  ${msg?`<p class="ro" style="margin-top:12px">${esc(msg)}</p>`:""}`);
  $("#foot").textContent="";
  let email="";
  $("#loginForm").onsubmit=async e=>{ e.preventDefault(); email=$("#loginEmail").value.trim().toLowerCase(); if(!email) return;
    const btn=e.target.querySelector("button"); btn.disabled=true;
    const {error}=await sb.auth.signInWithOtp({email,options:{emailRedirectTo:location.origin+location.pathname}});
    btn.disabled=false;
    if(error){ console.warn(error); toast(/rate/i.test(error.message||"")?"Too many sign-in emails just now. Try again in a few minutes.":"Couldn't send the link; try again"); return; }
    $("#loginNext").hidden=false; $("#loginMsg").textContent=`Check ${email} for the sign-in email and click its link. It can take a minute to arrive.`;
  };
  $("#codeForm").onsubmit=async e=>{ e.preventDefault(); const token=$("#loginCode").value.trim(); if(!email||!token) return;
    const {error}=await sb.auth.verifyOtp({email,token,type:"email"}); if(error){ console.warn(error); toast("That code didn't work; send a new link"); } };
}
function showNoAccess(email){ screen(`<h2>No board for this email</h2><p>${esc(email)} isn't on the list for ProAction Traction. Sign in with your @proactiongroup.com email, or ask Tim to add you.</p><button class="btn" id="soBtn">Sign out</button>`); $("#soBtn").onclick=()=>sb.auth.signOut(); }

async function start(session){
  if(S.user&&S.user.id===session.user.id) return;
  S.user=session.user;
  const {data,error}=await sb.from("allowed_emails").select("boards").maybeSingle();
  if(error){ console.warn(error); }
  if(!data||!data.boards||!data.boards.length){ S.user=null; showNoAccess(session.user.email||""); return; }
  S.boards=data.boards.filter(b=>BOARD_NAMES[b]);
  let pref=null; try{ pref=localStorage.getItem("traction.board"); }catch(_){}
  BOARD=S.boards.includes(pref)?pref:S.boards[0];
  S.canWrite=true;
  $("#foot").innerHTML=`${esc(session.user.email||"")}<br><a href="#" id="signOut">Sign out</a>`;
  $("#signOut").onclick=e=>{ e.preventDefault(); sb.auth.signOut(); };
  if(history.replaceState&&/access_token|error_description/.test(location.hash)) history.replaceState(null,"",location.pathname+"#home");
  if(!VIEWS.some(x=>x[0]===S.view)) S.view="home";
  await loadBoard(); listen();
}

async function boot(){
  if(!CFG.url||!CFG.anonKey||/PASTE/.test(CFG.url+CFG.anonKey)||!window.supabase){ showSetup(); return; }
  sb=window.supabase.createClient(CFG.url,CFG.anonKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
  sb.auth.onAuthStateChange((ev,s)=>{ if(s&&(ev==="SIGNED_IN"||ev==="INITIAL_SESSION")) start(s); if(ev==="SIGNED_OUT"){ S.user=null; location.hash=""; location.reload(); } });
  const {data:{session}}=await sb.auth.getSession();
  if(session) start(session); else showLogin();
}

// ---- backup and import (Team page) ----
function dataCard(){
  return `<div class="card" style="margin-top:16px"><div class="cap"><h3>Data</h3></div><div class="body">
  <p style="margin-top:0;color:var(--muted)">Download a copy of everything on this board, or load a prepared file (for example, our Bloom Growth export). Loading adds or replaces items with the same id; it never deletes.</p>
  <div class="actions"><button class="btn" data-tool="export">Download backup</button>${S.canWrite===false?"":`<label class="btn">Load data file<input type="file" id="importFile" accept=".json,application/json" hidden></label>`}</div></div></div>`;
}
document.addEventListener("click",e=>{ const b=e.target.closest("[data-tool=export]"); if(!b) return;
  const out={board:BOARD,exportedAt:new Date().toISOString(),settings:S.settings}; COLS.forEach(c=>out[c]=S[c]);
  const blob=new Blob([JSON.stringify(out,null,2)],{type:"application/json"}); const a=document.createElement("a"); a.href=URL.createObjectURL(blob); a.download=`traction-${BOARD}-${todayKey()}.json`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href),2000);
});
document.addEventListener("change",async e=>{ if(e.target.id!=="importFile") return; const f=e.target.files&&e.target.files[0]; if(!f) return;
  let j; try{ j=JSON.parse(await f.text()); }catch(_){ return toast("That file isn't valid JSON"); }
  if(j.board&&j.board!==BOARD) return toast(`That file is for the ${BOARD_NAMES[j.board]||j.board} board. Switch boards first.`);
  const rows=[]; COLS.forEach(c=>(j[c]||[]).forEach(it=>{ if(!it||!it.id) return; const {id,...data}=it; rows.push({board:BOARD,col:c,id:String(id),data,updated_at:new Date().toISOString()}); }));
  if(j.settings) rows.push({board:BOARD,col:"settings",id:"app",data:j.settings,updated_at:new Date().toISOString()});
  if(!rows.length) return toast("Nothing to load in that file");
  for(let i=0;i<rows.length;i+=200){ const {error}=await sb.from("items").upsert(rows.slice(i,i+200)); if(error){ console.warn(error); return toast("Loading stopped part way; try again"); } }
  toast(`Loaded ${rows.length} items`); await loadBoard();
});

window.addEventListener("hashchange",()=>{ const v=location.hash.slice(1); if(VIEWS.some(x=>x[0]===v)&&v!==S.view){ S.view=v; render(); } });
boot();

})();
