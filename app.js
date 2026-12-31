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
  canWrite:null, user:null, boards:[], loaded:false, idsId:null,
  showDoneTodos:false, showSolvedIssues:false, rockFilter:"all",
  mtg:null // live meeting runner state (per tab)
};
const VIEWS = [["home","Dashboard"],["scorecard","Scorecard"],["rocks","Rocks"],["todos","To-Dos"],["issues","Issues"],["meeting","Level 10"],["team","Team"]];
const SEGS = ["Segue","Rock review","Scorecard","Headlines","To-do list","IDS","Conclude"];

const memberName = id => (S.members.find(m=>m.id===id)||{}).name || "";
// Sort owner ids by the team's order on the Team page, then by name; unassigned last.
const ownerOrder = (a,b) => { const ma=S.members.find(m=>m.id===a), mb=S.members.find(m=>m.id===b); if(!ma&&!mb) return 0; if(!ma) return 1; if(!mb) return -1; return ((ma.order??0)-(mb.order??0))||ma.name.localeCompare(mb.name); };
const memberShort = id => { const n=memberName(id); return n ? n.split(" ")[0] : "Unassigned"; };
const openTodos = () => S.todos.filter(t=>!t.done);
const openIssues = () => S.issues.filter(i=>i.status!=="solved");
const metricHit = (m,v) => { if(v==null||v==="") return null; const g=Number(m.goal); const x=Number(v); if(isNaN(g)){ const gs=String(m.goal??"").trim().toLowerCase(); if(!gs) return null; return String(v).trim().toLowerCase()===gs; } if(isNaN(x)) return null; return m.op==="<=" ? x<=g : m.op==="=" ? x===g : x>=g; };
const weeks = () => { const s=startOfWeek(today()); return Array.from({length:13},(_,i)=>fmtKey(addDays(s,-7*(12-i)))); };
// Cadence: weekly measurables are keyed by the Monday of their week; monthly and quarterly ones by the
// Monday of the week that holds the period's last day (how Bloom Growth exported them), so one value map fits all.
const CADENCES=[["weekly","Weekly"],["monthly","Monthly"],["quarterly","Quarterly"]];
const cadenceOf = m => (m.cadence==="monthly"||m.cadence==="quarterly")?m.cadence:"weekly";
const monthEndKey = (y,mo) => fmtKey(startOfWeek(new Date(y,mo+1,0)));           // mo: 0-11
const quarterEndKey = (y,q) => fmtKey(startOfWeek(new Date(y,q*3+3,0)));          // q: 0-3
const periodKeys = cadence => {
  const t=today();
  if(cadence==="monthly") return Array.from({length:13},(_,i)=>{ const d=new Date(t.getFullYear(),t.getMonth()-(12-i),1); return monthEndKey(d.getFullYear(),d.getMonth()); });
  if(cadence==="quarterly") return Array.from({length:8},(_,i)=>{ const qi=t.getFullYear()*4+Math.floor(t.getMonth()/3)-(7-i); return quarterEndKey(Math.floor(qi/4),qi%4); });
  return weeks();
};
const periodLabel = (cadence,k) => { const d=parseKey(k); if(cadence==="weekly") return shortDate(k);
  // the period whose closing week starts on k: try the month/quarter of the Monday first, then of the Sunday
  const c=[d,addDays(d,6)].find(x=>cadence==="monthly"?monthEndKey(x.getFullYear(),x.getMonth())===k:quarterEndKey(x.getFullYear(),Math.floor(x.getMonth()/3))===k)||addDays(d,6);
  return cadence==="monthly"?`${MON[c.getMonth()]} ${String(c.getFullYear()).slice(2)}`:`Q${Math.floor(c.getMonth()/3)+1} ${String(c.getFullYear()).slice(2)}`; };
// The period the team reports on in this week's meeting: last week, last month, or last quarter.
const lastPeriod = cadence => { const t=today(); if(cadence==="monthly"){ const d=new Date(t.getFullYear(),t.getMonth()-1,1); return monthEndKey(d.getFullYear(),d.getMonth()); } if(cadence==="quarterly"){ const qi=t.getFullYear()*4+Math.floor(t.getMonth()/3)-1; return quarterEndKey(Math.floor(qi/4),qi%4); } return weeks()[11]; };
// The period still in progress: this week, month or quarter. Every board shows it, uncolored, as progress to date.
const showsToDate = c => true;
const currentPeriod = c => periodKeys(c).slice(-1)[0];
const infoBtn = m => `<button type="button" class="btn ghost sm info-btn" data-act="metricInfo" data-id="${m.id}" title="What this measures and how it is collected" aria-label="Definition of ${esc(m.name)}">i</button>`;
const lastVal = m => { const v=m.values&&m.values[lastPeriod(cadenceOf(m))]; return v==null||v===""?null:v; };
// To-do completion for the 7 days ending on asOf: everything completed in that window counts,
// whether it was ticked off in the meeting or during the week; open to-dos already due count as misses.
const weekCompletion = asOf => {
  asOf = asOf || todayKey(); const cut = fmtKey(addDays(parseKey(asOf),-7));
  const done = S.todos.filter(t=>t.done&&t.completedAt&&t.completedAt>cut&&t.completedAt<=asOf);
  const missed = S.todos.filter(t=>!t.done&&t.due&&t.due<=asOf);
  const pool = done.length+missed.length;
  return {done:done.length, missed:missed.length, rate:pool?Math.round(100*done.length/pool):null};
};
const USD = new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",minimumFractionDigits:0,maximumFractionDigits:0});
const fmtVal = (m,v) => { if(v==null||v==="") return ""; const n=Number(v); if(isNaN(n)) return v; return m.unit==="$" ? USD.format(Math.round(n)) : m.unit==="%" ? n+"%" : n.toLocaleString(); };
// What a score cell shows: dollar measurables as whole-dollar currency, everything else as stored.
const inVal = (m,v) => v==null||v==="" ? "" : (m.unit==="$"&&!isNaN(Number(v)) ? fmtVal(m,v) : String(v));
// Reads a typed number back, ignoring $ signs and thousands separators.
const parseIn = (m,t) => { const raw=String(t).trim(); if(raw==="") return null; const c=raw.replace(/[$,\s]/g,""); return c!==""&&!isNaN(Number(c)) ? (m.unit==="$"?Math.round(Number(c)):Number(c)) : raw; };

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
  const navOn=S.view==="ids"?"issues":S.view;
  $("#nav").innerHTML = VIEWS.map(([k,l])=>`<button class="${navOn===k?"on":""}" data-view="${k}"><span>${l}</span>${counts[k]!=null?`<span class="count">${counts[k]}</span>`:""}</button>`).join("");
  $("#brandName").textContent = S.settings.teamName || "Traction";
}
function setView(v){ S.view=v; history.replaceState(null,"","#"+v); render(); $("#main").scrollTop=0; }
document.addEventListener("click",e=>{ const b=e.target.closest("[data-view]"); if(b) setView(b.dataset.view); });

function renderMain(){
  const m=$("#main"); const ro = S.canWrite===false ? `<div class="ro">You can view this board but not change it. Ask the owner for Contributor access.</div>` : "";
  const v=S.view;
  if(v==="ids"&&!S.issues.some(i=>i.id===S.idsId)&&S.loaded){ S.view="issues"; history.replaceState(null,"","#issues"); }
  m.innerHTML = ro + ({home:vHome, scorecard:vScorecard, rocks:vRocks, todos:vTodos, issues:vIssues, ids:vIds, meeting:vMeeting, team:vTeam}[S.view]||vHome)();
  wireMain(m);
}

function emptyState(title, text, btn){ return `<div class="empty"><strong>${esc(title)}</strong>${esc(text)}${btn?`<div style="margin-top:10px">${btn}</div>`:""}</div>`; }
const addBtn = (act,label) => S.canWrite===false ? "" : `<button class="btn primary" data-act="${act}">+ ${label}</button>`;

// Dashboard
function vHome(){
  const wk=weeks(); const cur=wk[12];
  const scored=S.metrics.filter(m=>lastVal(m)!=null);
  const hits=scored.filter(m=>metricHit(m,lastVal(m))===true).length;
  const rocks=S.rocks.filter(r=>r.status!=="done"); const on=rocks.filter(r=>r.status!=="offtrack").length;
  const td=openTodos(); const over=td.filter(t=>t.due&&t.due<todayKey()).length;
  const iss=openIssues();
  const last=[...S.meetings].sort((a,b)=>b.date.localeCompare(a.date))[0];
  const misses=scored.filter(m=>metricHit(m,lastVal(m))===false);
  return `<div class="head"><div><div class="eyebrow">${quarterOf(today())} · week of ${shortDate(cur)}</div><h1>${esc(S.settings.teamName)}</h1><p>What the team committed to, and whether it is happening.</p></div>
    <div class="actions"><button class="btn primary" data-view="meeting">Run the Level 10</button></div></div>
  <div class="tiles">
    <div class="tile ${scored.length?(hits===scored.length?"good":hits/scored.length<.6?"bad":"warn"):""}" data-view="scorecard"><div class="eyebrow">Scorecard · last period</div><div class="big">${scored.length?`${hits}/${scored.length}`:"—"}</div><div class="sub">${scored.length?"measurables on goal":"no numbers entered yet"}</div></div>
    <div class="tile ${rocks.length?(on===rocks.length?"good":"warn"):""}" data-view="rocks"><div class="eyebrow">Rocks</div><div class="big">${rocks.length?`${on}/${rocks.length}`:"—"}</div><div class="sub">${rocks.length?"on track this quarter":"no rocks set"}</div></div>
    <div class="tile ${over?"bad":""}" data-view="todos"><div class="eyebrow">To-Dos</div><div class="big">${td.length}</div><div class="sub">${over?`${over} overdue`:"open"}</div></div>
    <div class="tile" data-view="issues"><div class="eyebrow">Issues</div><div class="big">${iss.length}</div><div class="sub">open for IDS</div></div>
    <div class="tile" data-view="meeting"><div class="eyebrow">Last L10</div><div class="big">${last?last.rating?last.rating.toFixed(1):"—":"—"}</div><div class="sub">${last?`rated on ${shortDate(last.date)}`:"no meetings logged"}</div></div>
  </div>
  <div class="grid2">
    <div class="card"><div class="cap"><h3>Off-track measurables</h3><span class="pill">${misses.length}</span></div>
      ${misses.length?`<ul class="list">${misses.map(m=>`<li><div class="grow"><div class="t">${esc(m.name)}</div><div class="m"><span>${esc(memberShort(m.ownerId))}</span><span class="num">${fmtVal(m,lastVal(m))} vs goal ${esc(m.op)} ${fmtVal(m,m.goal)}</span><span>${periodLabel(cadenceOf(m),lastPeriod(cadenceOf(m)))}</span></div></div><span class="pill bad">Miss</span>${S.canWrite===false?"":`<button class="btn ghost sm" data-act="metricIssue" data-id="${m.id}">Make it an issue</button>`}</li>`).join("")}</ul>`:emptyState("All green last week","Every measurable with a number entered hit its goal.")}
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
  const vals=wk.map(k=>m.values&&m.values[k]!=null&&m.values[k]!==""&&!isNaN(Number(m.values[k]))?Number(m.values[k]):null);
  const nums=vals.filter(v=>v!=null); if(nums.length<2) return "";
  const g=Number(m.goal); const all=isNaN(g)?nums:nums.concat(g); const lo=Math.min(...all), hi=Math.max(...all); const sp=hi-lo||1;
  const W=90,H=26; const x=i=>4+i*(W-8)/Math.max(1,wk.length-1); const y=v=>H-3-((v-lo)/sp)*(H-6);
  let d=""; vals.forEach((v,i)=>{ if(v==null) return; d+=(d&&vals[i-1]!=null?"L":"M")+x(i).toFixed(1)+" "+y(v).toFixed(1)+" "; });
  const gl=isNaN(g)?"":`<line x1="0" x2="${W}" y1="${y(g).toFixed(1)}" y2="${y(g).toFixed(1)}" stroke="var(--muted)" stroke-dasharray="2 2" stroke-width="1"/>`;
  const lastI=vals.map((v,i)=>v!=null?i:-1).filter(i=>i>=0).pop();
  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">${gl}<path d="${d}" fill="none" stroke="var(--accent)" stroke-width="1.5"/><circle cx="${x(lastI).toFixed(1)}" cy="${y(vals[lastI]).toFixed(1)}" r="2.2" fill="var(--accent)"/></svg>`;
}
function vScorecard(){
  const head=`<div class="head"><div><div class="eyebrow">Measurables · weekly, monthly, quarterly</div><h1>Scorecard</h1><p>Enter the number in the column for its period. Green hits the goal, red misses it. Weekly columns are labeled by the Monday they start; monthly and quarterly ones by the period they close.</p></div><div class="actions">${BOARD==="leadership"?`<a class="btn" href="https://claude.ai/artifact/LJXsXZW1EMpo41sjfR2oWZ" target="_blank" rel="noopener">Leadership Scorecard</a><a class="btn" href="https://proactiongroup.sharepoint.com/sites/SalesTeam/Shared%20Documents/Sales%20Dashboard/ProAction%20Marketing%20Dashboard.html" target="_blank" rel="noopener">Marketing Dashboard</a>`:BOARD==="sales"?`<a class="btn" href="https://proactiongroup.sharepoint.com/sites/SalesTeam/Shared%20Documents/Sales%20Dashboard/ProAction%20Sales%20Scorecard.html" target="_blank" rel="noopener">Sales Scorecard</a><a class="btn" href="https://proactiongroup.sharepoint.com/sites/SalesTeam/Shared%20Documents/Sales%20Dashboard/ProAction%20Sales%20Dashboard.html" target="_blank" rel="noopener">Sales Dashboard</a><a class="btn" href="https://proactiongroup.sharepoint.com/sites/SalesTeam/Shared%20Documents/Sales%20Dashboard/ProAction%20Marketing%20Dashboard.html" target="_blank" rel="noopener">Marketing Dashboard</a>`:""}${addBtn("addMetric","Measurable")}</div></div>`;
  if(!S.metrics.length) return head+`<div class="card">${emptyState("No measurables yet","Add 5 to 15 numbers the team looks at every week: leads, proposals, revenue, on-time delivery, cash.",addBtn("addMetric","Add the first measurable"))}</div>`;
  const tables=CADENCES.map(([c,label])=>{
    const ms=[...S.metrics].filter(m=>cadenceOf(m)===c).sort((a,b)=>(a.order??0)-(b.order??0)); if(!ms.length) return "";
    const wk=periodKeys(c); const cur=c==="weekly"&&!showsToDate(c)?wk[12]:lastPeriod(c); const live=showsToDate(c)?currentPeriod(c):null; const done=wk.filter(k=>k!==live);
    const rows=ms.map(m=>{
      const hits=done.filter(k=>metricHit(m,m.values&&m.values[k])===true).length; const scored=done.filter(k=>metricHit(m,m.values&&m.values[k])!=null).length;
      return `<tr><td><div class="mname"><span class="mn">${esc(m.name)}${infoBtn(m)}</span><span style="display:flex;gap:2px"><button class="btn ghost sm" data-act="metricIssue" data-id="${m.id}" title="Raise this measurable as an issue">Issue</button><button class="btn ghost sm" data-act="editMetric" data-id="${m.id}" title="Edit">Edit</button></span></div><div class="mown">${esc(memberName(m.ownerId)||"Unassigned")}</div></td>
      <td class="goal num">${esc(m.op)} ${fmtVal(m,m.goal)}</td>
      ${wk.map(k=>{ const v=m.values&&m.values[k]; const h=k===live?null:metricHit(m,v); return `<td class="v ${h===true?"good":h===false?"bad":""} ${k===cur?"cur":""} ${k===live?"live":""}"><input type="text" inputmode="decimal" id="sc-${m.id}-${k}" data-metric="${m.id}" data-week="${k}" value="${esc(inVal(m,v))}" ${S.canWrite===false?"readonly":""} aria-label="${esc(m.name)} ${periodLabel(c,k)}"></td>`; }).join("")}
      <td class="spark">${spark(m,done)}</td><td class="hit">${scored?`${hits}/${scored}`:"—"}</td></tr>`; }).join("");
    return `<div class="sub-h"><h3>${label}</h3><span class="pill">${ms.length}</span></div><div class="scroll"><table class="sc"><thead><tr><th>Measurable</th><th>Goal</th>${wk.map(k=>`<th class="${k===cur?"cur":""}">${periodLabel(c,k)}${k===live?`<div class="td">to date</div>`:""}</th>`).join("")}<th>Trend</th><th>Hit</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }).join("");
  return head+tables+`<p style="color:var(--muted);font-size:12px;margin-top:8px">Scroll sideways for earlier periods. The outlined column is the one to fill in before the Level 10: last week, last month, or last quarter. The \"to date\" column is the week, month or quarter in progress; it is not scored until the period closes.</p>`;
}

// Rocks
const MS_STATUS=[["notstarted","Not started"],["inprocess","In process"],["complete","Complete"]];
const msStatus = x => x.status||(x.done?"complete":"notstarted");
function rockRow(r){
  const st=r.status==="done"?"good":r.status==="offtrack"?"bad":"good"; const lbl=r.status==="done"?"Done":r.status==="offtrack"?"Off track":"On track";
  const ms=(r.milestones||[]); const md=ms.filter(x=>msStatus(x)==="complete").length;
  const late=r.status!=="done"&&r.due&&r.due<todayKey();
  const msList=ms.length?`<details class="desc"><summary>${md}/${ms.length} milestones complete</summary><ul class="mslist">${ms.map(x=>{ const s=msStatus(x); const ml=r.status!=="done"&&s!=="complete"&&x.due&&x.due<todayKey(); return `<li class="${s}"><span class="pill ${s==="complete"?"good":s==="inprocess"?"accent":""}">${MS_STATUS.find(z=>z[0]===s)[1]}</span><span class="${s==="complete"?"ms-done":""}">${esc(x.t)}</span>${x.due?`<span class="${ml?"overdue":""}" style="margin-left:auto;white-space:nowrap">${ml?"overdue · ":""}${shortDate(x.due)}</span>`:""}</li>`; }).join("")}</ul></details>`:"";
  return `<li class="${r.status==="done"?"done":""}"><div class="grow"><div class="t">${esc(r.title)}</div><div class="m"><span>${esc(memberShort(r.ownerId))}</span><span class="${late?"overdue":""}">due ${esc(longDate(r.due))}</span></div>${msList}</div>
  ${S.canWrite===false?`<span class="pill ${st}">${lbl}</span>`:`<div class="seg"><button class="${r.status==="ontrack"||!r.status?"on":""}" data-act="rockStatus" data-id="${r.id}" data-v="ontrack">On</button><button class="${r.status==="offtrack"?"on":""}" data-act="rockStatus" data-id="${r.id}" data-v="offtrack">Off</button><button class="${r.status==="done"?"on":""}" data-act="rockStatus" data-id="${r.id}" data-v="done">Done</button></div><button class="btn ghost sm" data-act="editRock" data-id="${r.id}">Edit</button>`}</li>`;
}
function vRocks(){
  const q=quarterOf(today());
  const head=`<div class="head"><div><div class="eyebrow">90-day priorities · ${q}</div><h1>Rocks</h1><p>Three to seven priorities for the quarter, each with one owner and a due date. Mark them on or off track every week.</p></div><div class="actions"><div class="seg"><button class="${S.rockFilter==="all"?"on":""}" data-act="rockFilter" data-v="all">This quarter</button><button class="${S.rockFilter==="done"?"on":""}" data-act="rockFilter" data-v="done">Completed</button></div>${addBtn("addRock","Rock")}</div></div>`;
  let list=S.rockFilter==="done"?S.rocks.filter(r=>r.status==="done"):S.rocks.filter(r=>r.status!=="done");
  list=list.sort((a,b)=>(a.due||"").localeCompare(b.due||""));
  if(!list.length) return head+`<div class="card">${emptyState(S.rockFilter==="done"?"No completed rocks yet":"No rocks for "+q,S.rockFilter==="done"?"Rocks marked Done move here.":"Set the quarter's priorities so the Level 10 has something to review.",S.rockFilter==="done"?"":addBtn("addRock","Add a rock"))}</div>`;
  const byOwner={}; list.forEach(r=>{ (byOwner[r.ownerId||""]=byOwner[r.ownerId||""]||[]).push(r); });
  return head+Object.keys(byOwner).sort(ownerOrder).map(o=>`<div class="sub-h"><h3>${esc(memberName(o)||"Unassigned")}</h3><span class="pill">${byOwner[o].length}</span></div><div class="card"><ul class="list">${byOwner[o].map(rockRow).join("")}</ul></div>`).join("");
}

// To-Dos
function todoRow(t){
  const late=!t.done&&t.due&&t.due<todayKey();
  const iss=t.issueId?S.issues.find(x=>x.id===t.issueId):null;
  return `<li class="${t.done?"done":""}"><input type="checkbox" class="chk" id="td-${t.id}" data-act="toggleTodo" data-id="${t.id}" ${t.done?"checked":""} ${S.canWrite===false?"disabled":""} aria-label="Done"><div class="grow"><div class="t">${esc(t.title)}</div><div class="m"><span>${esc(memberShort(t.ownerId))}</span>${t.due?`<span class="${late?"overdue":""}">${late?"overdue · ":"due "}${shortDate(t.due)}</span>`:""}${t.done&&t.completedAt?`<span>done ${shortDate(t.completedAt)}</span>`:""}${iss?`<button class="linkish" data-act="openIds" data-id="${iss.id}">from IDS: ${esc(iss.title)}</button>`:""}</div>${t.description?`<details class="desc"><summary>Details</summary><div>${esc(t.description)}</div></details>`:""}</div>${S.canWrite===false?"":`<button class="btn ghost sm" data-act="editTodo" data-id="${t.id}">Edit</button>`}</li>`;
}
function vTodos(){
  const head=`<div class="head"><div><div class="eyebrow">7-day commitments</div><h1>To-Dos</h1><p>Each to-do has one owner and should be done within seven days. Aim for 90% done when you review them in the Level 10.</p></div><div class="actions"><div class="seg"><button class="${!S.showDoneTodos?"on":""}" data-act="todoFilter" data-v="open">Open</button><button class="${S.showDoneTodos?"on":""}" data-act="todoFilter" data-v="done">Done</button></div>${addBtn("addTodo","To-do")}</div></div>`;
  const list=(S.showDoneTodos?S.todos.filter(t=>t.done).sort((a,b)=>(b.completedAt||"").localeCompare(a.completedAt||"")):openTodos().sort((a,b)=>(a.due||"9").localeCompare(b.due||"9")));
  if(!list.length) return head+`<div class="card">${emptyState(S.showDoneTodos?"Nothing completed yet":"No open to-dos","To-dos usually come out of the issues solved in the Level 10.",S.showDoneTodos?"":addBtn("addTodo","Add a to-do"))}</div>`;
  return head+completionTile()+`<div class="card"><ul class="list">${list.map(todoRow).join("")}</ul></div>`;
}
function completionTile(asOf){
  const w=weekCompletion(asOf); if(w.rate==null) return "";
  return `<div class="tiles" style="grid-template-columns:repeat(auto-fit,minmax(170px,220px))"><div class="tile ${w.rate>=90?"good":w.rate>=70?"warn":"bad"}" data-view="todos"><div class="eyebrow">7-day completion</div><div class="big">${w.rate}%</div><div class="sub">${w.done} done this week · ${w.missed} past due · target 90%</div></div></div>`;
}

// Issues
function sortIssues(l){ return [...l].sort((a,b)=>((a.priority||9)-(b.priority||9))||(a.createdAt||"").localeCompare(b.createdAt||"")); }
function issueRow(i,compact){
  const worked=(i.identify||i.discuss||i.solve)?`<span class="pill accent" title="IDS notes started">IDS</span>`:"";
  const linked=S.todos.filter(t=>t.issueId===i.id); const linkedTxt=linked.length?`<span>${linked.filter(t=>t.done).length}/${linked.length} to-dos done</span>`:"";
  return `<li class="${i.status==="solved"?"done":""}">${S.canWrite===false||i.status==="solved"?(i.priority&&i.priority<4?`<span class="pill accent">#${i.priority}</span>`:""):`<div class="prio">${[1,2,3].map(p=>`<button class="${i.priority===p?"on":""}" data-act="issuePrio" data-id="${i.id}" data-v="${p}" title="Priority ${p}">${p}</button>`).join("")}</div>`}<div class="grow"><div class="t"><button class="linkish t" data-act="openIds" data-id="${i.id}" title="Open the IDS page">${esc(i.title)}</button></div><div class="m"><span>${esc(memberShort(i.ownerId))}</span>${i.createdAt?`<span>raised ${shortDate(i.createdAt)}</span>`:""}${i.notes&&!compact?`<span>${esc(i.notes)}</span>`:""}${linkedTxt}${i.status==="solved"&&i.solvedAt?`<span>solved ${shortDate(i.solvedAt)}</span>`:""}${worked}</div></div><button class="btn ${compact?"ghost ":""}sm" data-act="openIds" data-id="${i.id}">IDS</button>${S.canWrite===false||compact?"":(i.status==="solved"?`<button class="btn ghost sm" data-act="reopenIssue" data-id="${i.id}">Reopen</button>`:`<button class="btn ghost sm" data-act="solveIssue" data-id="${i.id}">Solved</button><button class="btn ghost sm" data-act="editIssue" data-id="${i.id}">Edit</button>`)}</li>`;
}

// IDS page: one issue, full width, three working sections that save as you type.
const IDS_SECTIONS=[["identify","Identify","What is the real issue? Separate the symptom from the root cause. Agree on one sentence."],["discuss","Discuss","Everyone says what they need to once, no tangents. Capture the facts, options and trade-offs."],["solve","Solve","The decision. Who does what by when. Each action becomes a to-do below."]];
function idsContext(i){
  const line=(label,v)=>v&&v.trim()?`${label}: ${v.trim()}`:"";
  return [`Issue: ${i.title}`,line("Identified",i.identify||i.notes),line("Discussed",i.discuss),line("Solution",i.solve)].filter(Boolean).join("\n");
}
function vIds(){
  const i=S.issues.find(x=>x.id===S.idsId); if(!i) return vIssues();
  const ro=S.canWrite===false; const solved=i.status==="solved";
  const linked=S.todos.filter(t=>t.issueId===i.id).sort((a,b)=>(a.done?1:0)-(b.done?1:0)||(a.due||"9").localeCompare(b.due||"9"));
  const metric=i.metricId?S.metrics.find(m=>m.id===i.metricId):null;
  return `<div class="head"><div><div class="eyebrow"><button class="linkish" data-view="issues">Issues</button> · Identify · Discuss · Solve</div><h1>${esc(i.title)}</h1><p><span>${esc(memberName(i.ownerId)||"Unassigned")}</span>${i.createdAt?` · raised ${longDate(i.createdAt)}`:""}${i.priority&&i.priority<4?` · priority #${i.priority}`:""}${solved?` · <span class="pill good">Solved${i.solvedAt?" "+shortDate(i.solvedAt):""}</span>`:""}${metric?` · from measurable <strong>${esc(metric.name)}</strong>`:""}</p>${i.notes?`<p style="margin-top:6px">${esc(i.notes)}</p>`:""}</div>
    <div class="actions">${S.mtg?`<button class="btn" data-view="meeting">Back to meeting</button>`:""}${ro?"":`<button class="btn" data-act="editIssue" data-id="${i.id}">Edit</button>${solved?`<button class="btn" data-act="reopenIssue" data-id="${i.id}">Reopen</button>`:`<button class="btn primary" data-act="solveIssue" data-id="${i.id}">Mark solved</button>`}`}</div></div>
  <div class="ids">${IDS_SECTIONS.map(([k,label,hint],n)=>`<div class="card ids-sec"><div class="cap"><h3><span class="num" style="color:var(--muted);margin-right:8px">${n+1}</span>${label}</h3><span class="ids-saved" id="saved-${k}"></span></div><div class="body"><p class="hint">${hint}</p><textarea data-ids="${k}" ${ro?"readonly":""} placeholder="${esc(label)} notes…">${esc(k==="identify"?(i.identify??""):(i[k]??""))}</textarea></div></div>`).join("")}</div>
  <div class="card" style="margin-top:14px"><div class="cap"><h3>To-dos from this IDS</h3><div class="actions">${ro?"":`<button class="btn primary sm" data-act="idsTodo" data-id="${i.id}">+ Context-aware to-do</button>`}</div></div>
    ${linked.length?`<ul class="list">${linked.map(todoRow).join("")}</ul>`:emptyState("No to-dos yet","A context-aware to-do carries the Identify, Discuss and Solve notes into its details, so the owner has the whole picture.")}</div>`;
}
function vIssues(){
  const head=`<div class="head"><div><div class="eyebrow">Identify · Discuss · Solve</div><h1>Issues</h1><p>Anything in the way. Pick the top three before IDS, solve them one at a time, and turn each solution into a to-do.</p></div><div class="actions"><div class="seg"><button class="${!S.showSolvedIssues?"on":""}" data-act="issueFilter" data-v="open">Open</button><button class="${S.showSolvedIssues?"on":""}" data-act="issueFilter" data-v="solved">Solved</button></div>${addBtn("addIssue","Issue")}</div></div>`;
  const list=S.showSolvedIssues?[...S.issues.filter(i=>i.status==="solved")].sort((a,b)=>(b.solvedAt||"").localeCompare(a.solvedAt||"")):sortIssues(openIssues());
  if(!list.length) return head+`<div class="card">${emptyState(S.showSolvedIssues?"No solved issues yet":"Issues list is clear","Raise issues as they come up; the list is where the Level 10 spends most of its time.",S.showSolvedIssues?"":addBtn("addIssue","Add an issue"))}</div>`;
  return head+`<div class="card"><ul class="list">${list.map(i=>issueRow(i,false)).join("")}</ul></div>`;
}

// Meeting summary, generated at Conclude from what changed on the board this week and this meeting.
function meetingSummary(mt){
  const cut=fmtKey(addDays(parseKey(mt.date),-7)); const w=weekCompletion(mt.date);
  const who=id=>memberName(id)||"Unassigned"; const first=id=>memberShort(id);
  const byOwner=list=>{ const g={}; list.forEach(t=>{ (g[t.ownerId||""]=g[t.ownerId||""]||[]).push(t); }); return Object.keys(g).sort((a,b)=>who(a).localeCompare(who(b))).map(k=>[k,g[k]]); };
  const isNew=t=>(t.createdTs&&t.createdTs>=mt.start)||(!t.createdTs&&t.createdAt===mt.date);
  const completed=S.todos.filter(t=>t.done&&t.completedAt&&t.completedAt>cut&&t.completedAt<=mt.date);
  const started=S.todos.filter(t=>isNew(t));
  const open=openTodos();
  const touched=mt.idsTouched||{};
  const idsIssues=S.issues.filter(i=>touched[i.id]||(i.solvedAt===mt.date)||[i.identifyAt,i.discussAt,i.solveAt].includes(mt.date));
  const solved=idsIssues.filter(i=>i.status==="solved"); const stillOpen=idsIssues.filter(i=>i.status!=="solved");
  const trim=(s,n=240)=>{ s=(s||"").trim().replace(/\s+/g," "); return s.length>n?s.slice(0,n-1)+"…":s; };
  const L=[];
  L.push(`LEVEL 10 — ${S.settings.teamName} — ${longDate(mt.date)}`);
  L.push(`Rating ${mt.rating!=null?mt.rating+"/10":"—"} · ${Math.round((Date.now()-mt.start)/60000)} min · To-do completion this week ${w.rate!=null?w.rate+"%":"—"} (${w.done} done, ${w.missed} past due) · Issues solved ${mt.solved}`);
  L.push("", `TO-DOS COMPLETED THIS WEEK (${completed.length})`);
  if(completed.length) byOwner(completed).forEach(([k,l])=>l.forEach(t=>L.push(`- ${first(k)}: ${t.title} (done ${shortDate(t.completedAt)})`))); else L.push("- none");
  L.push("", `TO-DOS STARTED THIS MEETING (${started.length})`);
  if(started.length) byOwner(started).forEach(([k,l])=>l.forEach(t=>L.push(`- ${first(k)}: ${t.title}${t.due?" — due "+shortDate(t.due):""}`))); else L.push("- none");
  L.push("", "IDS");
  if(!idsIssues.length) L.push("- no issues worked this meeting");
  if(solved.length){ L.push("Solved:"); solved.forEach(i=>{ L.push(`- ${i.title} (${first(i.ownerId)})`); if(i.solve) L.push(`  Conclusion: ${trim(i.solve)}`); const td=S.todos.filter(t=>t.issueId===i.id&&!t.done); td.forEach(t=>L.push(`  → ${first(t.ownerId)}: ${t.title}${t.due?" by "+shortDate(t.due):""}`)); }); }
  if(stillOpen.length){ L.push("Discussed, still open:"); stillOpen.forEach(i=>{ L.push(`- ${i.title} (${first(i.ownerId)})`); const note=i.solve||i.discuss||i.identify; if(note) L.push(`  Where it stands: ${trim(note)}`); }); }
  L.push("", "ACTION STEPS BY PERSON (open to-dos going into next week)");
  if(!open.length) L.push("- nothing open");
  byOwner(open).forEach(([k,l])=>{ L.push(who(k)); l.sort((a,b)=>(a.due||"9").localeCompare(b.due||"9")).forEach(t=>{ const late=t.due&&t.due<mt.date; L.push(`  [${isNew(t)?"NEW":"CARRY OVER"}] ${t.title}${t.due?" — due "+shortDate(t.due):""}${late?" (overdue)":""}`); }); });
  if(mt.notes&&mt.notes.trim()) L.push("", "CASCADING MESSAGES / NOTES", mt.notes.trim());
  return L.join("\n");
}

// Scorecard as shown inside the Level 10: the reporting period (last week / month / quarter) outlined and
// editable, the periods before it for context, on/off at a glance, and one click to raise an issue.
function meetingScorecard(){
  const n={weekly:5,monthly:4,quarterly:4};
  return CADENCES.map(([c,label])=>{
    const ms=[...S.metrics].filter(m=>cadenceOf(m)===c).sort((a,b)=>(a.order??0)-(b.order??0)); if(!ms.length) return "";
    const rep=lastPeriod(c); const all=periodKeys(c); const upto=all.filter(k=>k<=rep); const live=showsToDate(c)?currentPeriod(c):null; const cols=upto.slice(-n[c]).concat(live?[live]:[]);
    const on=ms.filter(m=>metricHit(m,m.values&&m.values[rep])===true).length, off=ms.filter(m=>metricHit(m,m.values&&m.values[rep])===false).length, blank=ms.length-on-off;
    const rows=ms.map(m=>{ const v=m.values&&m.values[rep]; const h=metricHit(m,v);
      return `<tr><td><div class="mname"><span class="mn">${esc(m.name)}${infoBtn(m)}</span></div><div class="mown">${esc(memberName(m.ownerId)||"Unassigned")}</div></td><td class="goal num">${esc(m.op)} ${fmtVal(m,m.goal)}</td>
      ${cols.map(k=>{ const x=m.values&&m.values[k]; const hh=k===live?null:metricHit(m,x); const cls=`v ${hh===true?"good":hh===false?"bad":""} ${k===rep?"cur":""} ${k===live?"live":""}`; return (k===rep||k===live)&&S.canWrite!==false?`<td class="${cls}"><input type="text" inputmode="decimal" data-metric="${m.id}" data-week="${k}" value="${esc(inVal(m,x))}" aria-label="${esc(m.name)} ${periodLabel(c,k)}"></td>`:`<td class="${cls} num" style="padding:8px 6px;text-align:center">${esc(fmtVal(m,x))}</td>`; }).join("")}
      <td class="hit">${h===true?`<span class="pill good">On</span>`:h===false?`<span class="pill bad">Off</span>`:`<span class="pill">—</span>`}</td><td class="hit"><button class="btn ${h===false?"":"ghost "}sm" data-act="metricIssue" data-id="${m.id}">Issue</button></td></tr>`; }).join("");
    return `<div class="sub-h" style="padding:0 14px"><h3>${label} · ${periodLabel(c,rep)}</h3><span class="m" style="display:flex;gap:10px;font-size:12px;color:var(--muted)"><span class="pill good">${on} on</span><span class="pill bad">${off} off</span>${blank?`<span class="pill">${blank} blank</span>`:""}</span></div>
    <div class="scroll" style="border-left:0;border-right:0;border-radius:0;box-shadow:none"><table class="sc"><thead><tr><th>Measurable</th><th>Goal</th>${cols.map(k=>`<th class="${k===rep?"cur":""}">${periodLabel(c,k)}${k===live?`<div class="td">to date</div>`:""}</th>`).join("")}<th></th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }).join("")+`<p style="color:var(--muted);font-size:12px;padding:8px 14px">Report numbers only; type a missing number straight into the outlined column. Anything that needs discussion becomes an issue.</p>`;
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
    <div class="card"><div class="cap"><h3>Past meetings</h3>${avg?`<span class="pill accent">avg ${avg.toFixed(1)}</span>`:""}</div>${past.length?`<ul class="list">${past.slice(0,12).map(p=>`<li><div class="grow"><div class="t">${longDate(p.date)}</div><div class="m">${p.todosDone!=null?`<span>${p.todosDone}% to-dos done</span>`:""}${p.issuesSolved!=null?`<span>${p.issuesSolved} issues solved</span>`:""}${p.notes?`<span>${esc(p.notes)}</span>`:""}</div></div>${p.summary?`<button class="btn ghost sm" data-act="showSummary" data-id="${p.id}">Summary</button>`:""}<span class="pill ${p.rating>=8?"good":p.rating>=6?"warn":"bad"}">${p.rating?Number(p.rating).toFixed(1):"—"}</span></li>`).join("")}</ul>`:emptyState("No meetings logged","Run one and rate it at the end. The history shows up here.")}</div></div>`;
  }
  const i=mt.seg; const wk=weeks(); const prev=wk[11];
  const elapsed=Math.floor((Date.now()-mt.segStart)/1000); const budget=durs[i]*60; const left=budget-elapsed;
  const totalEl=Math.floor((Date.now()-mt.start)/1000);
  const clock=`${left<0?"-":""}${pad(Math.floor(Math.abs(left)/60))}:${pad(Math.abs(left)%60)}`;
  let body="";
  if(i===0) body=`<p>Go around the room. Each person shares one personal and one business best from the last seven days. No discussion.</p>`;
  if(i===1){ const l=S.rocks.filter(r=>r.status!=="done").sort((a,b)=>ownerOrder(a.ownerId||"",b.ownerId||"")||(a.due||"").localeCompare(b.due||"")); body=l.length?`<ul class="list">${l.map(r=>rockRow(r).replace("</li>",`${r.status==="offtrack"?`<button class="btn sm" data-act="dropIssue" data-text="${esc("Rock off track: "+r.title)}" data-owner="${r.ownerId||""}">Drop to issues</button>`:""}</li>`)).join("")}</ul><p style="color:var(--muted);font-size:12px;padding:8px 14px">On track or off track only. Off-track rocks drop to the issues list.</p>`:emptyState("No rocks","Set them on the Rocks page."); }
  if(i===2){ body=S.metrics.length?meetingScorecard():emptyState("No measurables","Add them on the Scorecard page."); }
  if(i===3) body=`<p>Customer and employee headlines: good news and bad news in a sentence each. Anything that needs discussion drops to the issues list.</p><div class="f"><label for="hl">Headline</label><div style="display:flex;gap:8px"><input type="text" id="hl" placeholder="e.g. ECOS executive presentation went well"><button class="btn primary" data-act="saveHeadline" data-from="hl">Save headline</button><button class="btn" data-act="dropIssue" data-from="hl">Drop to issues</button></div></div>`+headlineList(mt.date);
  if(i===4){ const cut=fmtKey(addDays(today(),-7)); const l=S.todos.filter(t=>!t.done||(t.completedAt&&t.completedAt>cut)).sort((a,b)=>(a.done?1:0)-(b.done?1:0)||(a.due||"9").localeCompare(b.due||"9")); body=`<div style="padding:12px 14px 0">${completionTile()||`<p class="eyebrow">No to-dos due yet</p>`}</div>`+(l.length?`<ul class="list">${l.map(todoRow).join("")}</ul><p style="color:var(--muted);font-size:12px;padding:8px 14px">Done or not done. Anything completed during the week already counts; tick off the rest here. Not done twice becomes an issue.</p>`:emptyState("No to-dos","Nothing to review.")); }
  if(i===5){ const l=sortIssues(openIssues()); body=`<div style="padding:10px 14px;display:flex;gap:8px;flex-wrap:wrap;align-items:center"><span class="eyebrow">Solved this meeting: ${mt.solved}</span><button class="btn sm" data-act="addIssue">+ Issue</button><button class="btn sm" data-act="addTodo">+ To-do</button></div>`+(l.length?`<ul class="list">${l.map(x=>issueRow(x,false)).join("")}</ul><p style="color:var(--muted);font-size:12px;padding:8px 14px">Open an issue's IDS page to work it: identify, discuss, solve, then turn the solution into to-dos.</p>`:emptyState("Issues list is clear","Add one above or move on to conclude.")); }
  if(i===6){ const td=openTodos(); if(!mt.summaryEdited) mt.summary=meetingSummary(mt); body=`<div class="body"><p>Recap new to-dos (${td.length} open), agree the cascading messages, then everyone rates the meeting 1 to 10.</p>
    <div class="f"><label>Your rating</label><div class="rating">${[1,2,3,4,5,6,7,8,9,10].map(n=>`<button class="${mt.rating===n?"on":""}" data-act="rate" data-v="${n}">${n}</button>`).join("")}</div></div>
    <div class="f"><label for="mnotes">Cascading messages / notes</label><textarea id="mnotes">${esc(mt.notes||"")}</textarea></div>
    <div class="f"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><label for="msummary">Meeting summary</label><span class="actions"><button type="button" class="btn ghost sm" data-act="regenSummary">Regenerate</button><button type="button" class="btn sm" data-act="copySummary">Copy</button></span></div><textarea id="msummary" class="summary" spellcheck="false">${esc(mt.summary||"")}</textarea><p class="hint">Built from this week's to-dos, the IDS notes and what's still open. Edit anything before saving; it's kept with the meeting.</p></div>
    ${S.canWrite===false?"":`<button class="btn primary" data-act="finishMtg">Save and end meeting</button>`}</div>`; }
  return `<div class="head"><div><div class="eyebrow">Level 10 · ${longDate(mt.date)}</div><h1>${SEGS[i]}</h1></div><div class="timer"><div class="clock ${left<0?"over":""}" id="clock">${clock}</div><div class="tot">${durs[i]} min segment · ${pad(Math.floor(totalEl/60))}:${pad(totalEl%60)} total of ${total}</div><button class="btn" data-act="prevSeg" ${i===0?"disabled":""}>Back</button>${i<6?`<button class="btn primary" data-act="nextSeg">Next: ${SEGS[i+1]}</button>`:""}<button class="btn ghost" data-act="abortMtg">Discard</button><div class="mtg-add" style="display:flex;gap:6px;align-items:center;margin-top:6px;flex-basis:100%;justify-content:flex-end"><span class="eyebrow">Add</span><button class="btn sm" data-act="addRock">+ Rock</button><button class="btn sm" data-act="addIssue">+ Issue</button><button class="btn sm" data-act="addHeadline">+ Headline</button></div></div></div>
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

function metricInfoDialog(m){
  if(!m) return;
  const ov=document.createElement("div"); ov.className="ov";
  const para=t=>t?esc(t).split(/\n+/).map(x=>`<p style="margin:0 0 8px">${x}</p>`).join(""):`<p style="margin:0 0 8px;color:var(--muted)">Not written yet. Use Edit to add it.</p>`;
  ov.innerHTML=`<div class="dlg" role="dialog" aria-modal="true" aria-label="${esc(m.name)}"><h2>${esc(m.name)}</h2>
    <div class="m" style="color:var(--muted);font-size:12px;margin-bottom:12px">${esc(memberName(m.ownerId)||"Unassigned")} · ${CADENCES.find(([v])=>v===cadenceOf(m))[1]} · goal ${esc(m.op)} ${fmtVal(m,m.goal)}</div>
    <h3 style="font-size:13px;margin:0 0 4px">What it measures</h3>${para(m.definition)}
    <h3 style="font-size:13px;margin:12px 0 4px">How it is collected</h3>${para(m.source)}
    <div class="foot"><div></div><div style="display:flex;gap:8px">${S.canWrite===false?"":`<button type="button" class="btn" id="infoEdit">Edit</button>`}<button type="button" class="btn primary" id="infoClose">Close</button></div></div></div>`;
  document.body.appendChild(ov);
  const close=()=>ov.remove();
  ov.addEventListener("click",e=>{ if(e.target===ov) close(); });
  ov.addEventListener("keydown",e=>{ if(e.key==="Escape") close(); });
  $("#infoClose",ov).onclick=close;
  const ed=$("#infoEdit",ov); if(ed) ed.onclick=()=>{ close(); metricDialog(m); };
  $("#infoClose",ov).focus();
}
function metricDialog(m){
  m=m||{};
  dialog(m.id?"Edit measurable":"New measurable", txt("mName","Name",m.name,"e.g. First meetings booked")+ownerSel("mOwner",m.ownerId)+`<div class="frow">${txt("mGoal","Goal",m.goal,"a number, or Yes/No")}<div class="f"><label for="mOp">Goal rule</label><select id="mOp">${[[">=","At least (≥)"],["<=","At most (≤)"],["=","Exactly (=)"]].map(([v,l])=>`<option value="${v}" ${(m.op||">=")===v?"selected":""}>${l}</option>`).join("")}</select></div></div><div class="frow"><div class="f"><label for="mUnit">Unit</label><select id="mUnit">${[["#","Count"],["$","Dollars"],["%","Percent"]].map(([v,l])=>`<option value="${v}" ${(m.unit||"#")===v?"selected":""}>${l}</option>`).join("")}</select></div><div class="f"><label for="mCad">Cadence</label><select id="mCad">${CADENCES.map(([v,l])=>`<option value="${v}" ${cadenceOf(m)===v?"selected":""}>${l}</option>`).join("")}</select></div></div><div class="f"><label for="mDef">What it measures</label><textarea id="mDef" placeholder="The definition: what counts and what doesn't">${esc(m.definition??"")}</textarea></div><div class="f"><label for="mSrc">How it is collected</label><textarea id="mSrc" placeholder="Where the number comes from, who enters it and when">${esc(m.source??"")}</textarea></div>`,
    get=>{ const g=get("mGoal"); const data={name:get("mName"),ownerId:get("mOwner"),goal:g!==""&&!isNaN(Number(g))?Number(g):g,op:get("mOp"),unit:get("mUnit"),cadence:get("mCad"),definition:get("mDef"),source:get("mSrc")}; if(!data.name) return; if(m.id) upd("metrics",m.id,data); else add("metrics",{...data,order:S.metrics.length,values:{},createdAt:todayKey()}); },
    m.id?()=>del("metrics",m.id):null);
}
function rockDialog(r){
  r=r||{}; const ms=(r.milestones||[]).slice();
  dialog(r.id?"Edit rock":"New rock", txt("rTitle","Rock",r.title,"Specific, measurable, done by quarter end")+ownerSel("rOwner",r.ownerId)+txt("rDue","Due",r.due||fmtKey(quarterEnd(today())),"","date")+`<div class="f"><label>Milestones</label><div class="ms" id="msList"></div><button type="button" class="btn sm" id="msAdd">+ Milestone</button></div>`,
    get=>{ const data={title:get("rTitle"),ownerId:get("rOwner"),due:get("rDue"),milestones:readMs().filter(x=>x.t)}; if(!data.title) return; if(r.id) upd("rocks",r.id,data); else add("rocks",{...data,status:"ontrack",quarter:quarterOf(today()),createdAt:todayKey()}); },
    r.id?()=>del("rocks",r.id):null);
  const list=$("#msList");
  const readMs=()=>[...list.querySelectorAll(".row")].map(row=>{ const s=row.querySelector("select").value; return {t:row.querySelector("input[type=text]").value.trim(),due:row.querySelector("input[type=date]").value,status:s,done:s==="complete"}; });
  const draw=()=>{ list.innerHTML=(ms.length?"":"")+ms.map((x,i)=>`<div class="row ms-row"><input type="text" value="${esc(x.t)}" placeholder="Milestone" aria-label="Milestone description"><input type="date" value="${esc(x.due||"")}" aria-label="Milestone due date"><select aria-label="Milestone status">${MS_STATUS.map(([v,l])=>`<option value="${v}" ${msStatus(x)===v?"selected":""}>${l}</option>`).join("")}</select><button type="button" class="btn ghost sm" data-i="${i}" title="Remove">×</button></div>`).join(""); list.querySelectorAll("button").forEach(b=>b.onclick=()=>{ sync(); ms.splice(Number(b.dataset.i),1); draw(); }); };
  const sync=()=>{ readMs().forEach((x,i)=>{ ms[i]=x; }); };
  $("#msAdd").onclick=()=>{ sync(); ms.push({t:"",due:"",status:"notstarted"}); draw(); list.querySelector(".row:last-child input[type=text]").focus(); };
  draw();
}
function todoDialog(t,preset){
  t=t||{}; preset=preset||{};
  const statusSel=`<div class="f"><label for="tStatus">Status</label><select id="tStatus"><option value="open" ${t.done?"":"selected"}>Open</option><option value="done" ${t.done?"selected":""}>Done</option></select></div>`;
  dialog(t.id?"Edit to-do":"New to-do", txt("tTitle","To-do",t.title||preset.title,preset.titlePh||"One action, one owner")+`<div class="frow">${ownerSel("tOwner",t.ownerId||preset.ownerId)}${txt("tDue","Due",t.due||fmtKey(addDays(today(),7)),"","date")}</div>`+statusSel+`<div class="f"><label for="tDesc">Details</label><textarea id="tDesc" placeholder="Context, agreed approach, who else is involved">${esc(t.description??preset.description??"")}</textarea></div>`,
    get=>{ const done=get("tStatus")==="done"; const data={title:get("tTitle"),ownerId:get("tOwner"),due:get("tDue"),description:get("tDesc"),done,completedAt:done?(t.completedAt||todayKey()):null}; if(!data.title) return; if(preset.issueId) data.issueId=preset.issueId; if(t.id) upd("todos",t.id,data); else add("todos",{...data,createdAt:todayKey(),createdTs:Date.now()}); },
    t.id?()=>del("todos",t.id):null);
}
function mtgHeadlines(date){ return S.headlines.filter(h=>h.date===date).sort((a,b)=>(a.createdTs||0)-(b.createdTs||0)); }
function headlineList(date){ const l=mtgHeadlines(date); return l.length?`<ul class="list">${l.map(h=>`<li><div style="flex:1"><b>${esc(h.kind==="employee"?"Employee":"Customer")}</b> · ${esc(h.title)}<div class="mown">${esc(memberName(h.ownerId)||"")}</div></div><button class="btn ghost sm" data-act="dropIssue" data-text="${esc(h.title)}" data-owner="${h.ownerId||""}">Drop to issues</button><button class="btn ghost sm" data-act="editHeadline" data-id="${h.id}">Edit</button></li>`).join("")}</ul>`:`<p style="color:var(--muted);font-size:12px;padding:8px 14px">No headlines saved for this meeting yet.</p>`; }
function headlineDialog(h,preset){
  h=h||{}; preset=preset||{}; const kind=h.kind||"customer";
  dialog(h.id?"Edit headline":"New headline", txt("hTitle","Headline",h.title||preset.title,"Good or bad news, one sentence")+`<div class="frow">${ownerSel("hOwner",h.ownerId)}<div class="f"><label for="hKind">Type</label><select id="hKind"><option value="customer" ${kind==="customer"?"selected":""}>Customer</option><option value="employee" ${kind==="employee"?"selected":""}>Employee</option></select></div></div>`,
    get=>{ const data={title:get("hTitle"),ownerId:get("hOwner"),kind:get("hKind")}; if(!data.title) return; if(h.id) upd("headlines",h.id,data); else add("headlines",{...data,date:(S.mtg&&S.mtg.date)||todayKey(),createdTs:Date.now()}); },
    h.id?()=>del("headlines",h.id):null);
}
function issueDialog(i,preset){
  i=i||{}; preset=preset||{};
  dialog(i.id?"Edit issue":"New issue", txt("iTitle","Issue",i.title||preset.title,"State the real issue, not the symptom")+ownerSel("iOwner",i.ownerId||preset.ownerId)+`<div class="f"><label for="iNotes">Notes</label><textarea id="iNotes">${esc(i.notes||preset.notes||"")}</textarea></div>`,
    get=>{ const data={title:get("iTitle"),ownerId:get("iOwner"),notes:get("iNotes")}; if(!data.title) return; if(preset.metricId) data.metricId=preset.metricId; if(i.id) upd("issues",i.id,data); else add("issues",{...data,status:"open",priority:9,createdAt:todayKey()}); },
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
  m.querySelectorAll("textarea[data-ids]").forEach(ta=>{
    let timer=null; const field=ta.dataset.ids; const issueId=S.idsId;
    const save=()=>{ clearTimeout(timer); timer=null; const i=S.issues.find(x=>x.id===issueId); if(!i) return; const v=ta.value; if((i[field]||"")===v) return; if(S.mtg){ S.mtg.idsTouched=S.mtg.idsTouched||{}; S.mtg.idsTouched[issueId]=true; } upd("issues",issueId,{[field]:v,[field+"At"]:todayKey()}); const s=$("#saved-"+field); if(s){ s.textContent="Saved"; setTimeout(()=>{ if(s.textContent==="Saved") s.textContent=""; },1500); } };
    ta.addEventListener("input",()=>{ const s=$("#saved-"+field); if(s) s.textContent="…"; clearTimeout(timer); timer=setTimeout(save,900); });
    ta.addEventListener("blur",()=>{ if(timer) save(); });
  });
  m.querySelectorAll("input[data-metric]").forEach(inp=>{
    const save=async()=>{ const v=inp.value.trim(); const met=S.metrics.find(x=>x.id===inp.dataset.metric); if(!met) return; const old=met.values&&met.values[inp.dataset.week]; if(inVal(met,old)===v) return; const val=parseIn(met,v); if((old??null)===val) return; await upd("metrics",met.id,{values:{[inp.dataset.week]:val}}); };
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
    case "metricInfo": return metricInfoDialog(byId("metrics"));
    case "addRock": return rockDialog();
    case "editRock": return rockDialog(byId("rocks"));
    case "rockStatus": return upd("rocks",id,{status:v,completedAt:v==="done"?todayKey():null});
    case "rockFilter": S.rockFilter=v; return render();
    case "addTodo": return todoDialog();
    case "editTodo": return todoDialog(byId("todos"));
    case "todoFilter": S.showDoneTodos=v==="done"; return render();
    case "addIssue": return issueDialog();
    case "addHeadline": return headlineDialog();
    case "editHeadline": return headlineDialog(S.headlines.find(x=>x.id===b.dataset.id));
    case "saveHeadline": { const el=$("#"+b.dataset.from); const text=el?el.value.trim():""; if(!text) return headlineDialog(); el.value=""; return headlineDialog(null,{title:text}); }
    case "editIssue": return issueDialog(byId("issues"));
    case "issueFilter": S.showSolvedIssues=v==="solved"; return render();
    case "issuePrio": { const i=byId("issues"); const p=Number(v); const np=i.priority===p?9:p; if(np<4){ const other=S.issues.find(x=>x.id!==id&&x.priority===np&&x.status!=="solved"); if(other) await upd("issues",other.id,{priority:9}); } return upd("issues",id,{priority:np}); }
    case "solveIssue": if(S.mtg) S.mtg.solved++; return upd("issues",id,{status:"solved",solvedAt:todayKey(),priority:9});
    case "reopenIssue": return upd("issues",id,{status:"open",solvedAt:null});
    case "addMember": return memberDialog();
    case "editMember": return memberDialog(byId("members"));
    case "saveSettings": { const l10=SEGS.map((s,k)=>Math.max(1,Number($("#seg"+k).value)||1)); return setDoc("settings/app",{teamName:$("#setName").value.trim()||"Leadership Team",meetingDay:Number($("#setDay").value),l10}); }
    case "dropIssue": { let text=b.dataset.text; if(b.dataset.from){ const el=$("#"+b.dataset.from); text=el.value.trim(); if(!text) return; el.value=""; } return issueDialog(null,{title:text,ownerId:b.dataset.owner||""}); }
    case "openIds": { S.idsId=id; S.view="ids"; history.replaceState(null,"","#ids"); render(); $("#main").scrollTop=0; return; }
    case "idsTodo": { const i=byId("issues"); if(!i) return; return todoDialog(null,{issueId:i.id,ownerId:i.ownerId||"",titlePh:"The action that comes out of this IDS",description:idsContext(i)}); }
    case "metricIssue": { const m=byId("metrics"); if(!m) return; const c=cadenceOf(m); const wk=periodKeys(c); const has=k=>m.values&&m.values[k]!=null&&m.values[k]!==""; const recent=wk.filter(has).slice(-5).map(k=>`${periodLabel(c,k)}: ${fmtVal(m,m.values[k])}`); const last=[...wk].reverse().find(k=>has(k)&&k<=lastPeriod(c)); const title=last?`${m.name}: ${fmtVal(m,m.values[last])} vs goal ${m.op} ${fmtVal(m,m.goal)} (${periodLabel(c,last)})`:`${m.name}: no number entered`; return issueDialog(null,{title,ownerId:m.ownerId||"",metricId:m.id,notes:recent.length?`Recent — ${recent.join(" · ")}`:""}); }
    case "startMtg": S.mtg={date:todayKey(),start:Date.now(),seg:0,segStart:Date.now(),solved:0,rating:null,notes:"",openTodosAtStart:openTodos().length}; startClock(); return render();
    case "nextSeg": case "prevSeg": case "gotoSeg": { if(!S.mtg) return; const n=act==="nextSeg"?S.mtg.seg+1:act==="prevSeg"?S.mtg.seg-1:Number(v); if(n<0||n>6) return; const ta=$("#mnotes"); if(ta) S.mtg.notes=ta.value; captureSummary(); S.mtg.seg=n; S.mtg.segStart=Date.now(); return render(); }
    case "rate": S.mtg.rating=Number(v); { const ta=$("#mnotes"); if(ta) S.mtg.notes=ta.value; captureSummary(); if(!S.mtg.summaryEdited) S.mtg.summary=null; } return render();
    case "regenSummary": { const ta=$("#mnotes"); if(ta) S.mtg.notes=ta.value; S.mtg.summaryEdited=false; S.mtg.summary=null; return render(); }
    case "copySummary": { const ta=$("#msummary"); if(!ta) return; captureSummary(); try{ await navigator.clipboard.writeText(ta.value); toast("Summary copied"); }catch(_){ ta.select(); toast("Select the text and copy it"); } return; }
    case "abortMtg": S.mtg=null; stopClock(); return render();
    case "finishMtg": { const mt=S.mtg; const ta=$("#mnotes"); const notes=ta?ta.value.trim():mt.notes; mt.notes=notes; captureSummary(); if(!mt.summaryEdited) mt.summary=meetingSummary(mt); const todosDone=weekCompletion(mt.date).rate; await add("meetings",{date:mt.date,rating:mt.rating,notes,issuesSolved:mt.solved,todosDone,minutes:Math.round((Date.now()-mt.start)/60000),summary:mt.summary||""}); S.mtg=null; stopClock(); toast("Meeting saved"); return render(); }
    case "showSummary": { const m=byId("meetings"); if(!m||!m.summary) return; const ov=document.createElement("div"); ov.className="ov"; ov.innerHTML=`<div class="dlg" style="width:min(720px,100%)"><h2>Level 10 · ${longDate(m.date)}</h2><pre class="summary">${esc(m.summary)}</pre><div class="foot"><div></div><div style="display:flex;gap:8px"><button class="btn" data-copy>Copy</button><button class="btn primary" data-close>Close</button></div></div></div>`; document.body.appendChild(ov); ov.addEventListener("click",async e=>{ if(e.target===ov||e.target.closest("[data-close]")) ov.remove(); if(e.target.closest("[data-copy]")){ try{ await navigator.clipboard.writeText(m.summary); toast("Summary copied"); }catch(_){ toast("Couldn't copy"); } } }); return; }
  }
});
document.addEventListener("change", e=>{
  const c=e.target.closest("[data-act=toggleTodo]"); if(c){ upd("todos",c.dataset.id,{done:c.checked,completedAt:c.checked?todayKey():null}); }
});
// Keep the edited summary when the Conclude view re-renders; a hand-edited one is no longer regenerated.
function captureSummary(){ const ta=$("#msummary"); if(!ta||!S.mtg) return; if(ta.value!==(S.mtg.summary||"")){ S.mtg.summary=ta.value; S.mtg.summaryEdited=true; } }
document.addEventListener("input",e=>{ if(e.target.id==="msummary"&&S.mtg){ S.mtg.summary=e.target.value; S.mtg.summaryEdited=true; } });
let clockTimer=null;
function startClock(){ stopClock(); clockTimer=setInterval(()=>{ if(!S.mtg) return stopClock(); const el=$("#clock"); if(!el) return; const durs=S.settings.l10||[5,5,5,5,5,60,5]; const left=durs[S.mtg.seg]*60-Math.floor((Date.now()-S.mtg.segStart)/1000); el.textContent=`${left<0?"-":""}${pad(Math.floor(Math.abs(left)/60))}:${pad(Math.abs(left)%60)}`; el.classList.toggle("over",left<0); },1000); }
function stopClock(){ if(clockTimer) clearInterval(clockTimer); clockTimer=null; }
function toast(t){ const d=document.createElement("div"); d.className="toast"; d.textContent=t; document.body.appendChild(d); setTimeout(()=>d.remove(),2200); }


// ---- data (Supabase) ----
const COLS=["members","metrics","rocks","todos","issues","meetings","headlines"];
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
  // People are matched by name, so a file's "tim" and the board's existing Tim become one person.
  const byName={}; S.members.forEach(m=>{ byName[(m.name||"").trim().toLowerCase()]=m.id; });
  const idMap={}; (j.members||[]).forEach(m=>{ if(!m||!m.id) return; const ex=byName[(m.name||"").trim().toLowerCase()]; if(ex&&ex!==m.id) idMap[m.id]=ex; });
  const rows=[]; COLS.forEach(c=>(j[c]||[]).forEach(it=>{ if(!it||!it.id) return; let {id,...data}=it; if(c==="members"&&idMap[id]) return; if(data.ownerId&&idMap[data.ownerId]) data={...data,ownerId:idMap[data.ownerId]}; rows.push({board:BOARD,col:c,id:String(id),data,updated_at:new Date().toISOString()}); }));
  if(j.settings) rows.push({board:BOARD,col:"settings",id:"app",data:j.settings,updated_at:new Date().toISOString()});
  if(!rows.length) return toast("Nothing to load in that file");
  for(let i=0;i<rows.length;i+=200){ const {error}=await sb.from("items").upsert(rows.slice(i,i+200)); if(error){ console.warn(error); return toast("Loading stopped part way; try again"); } }
  toast(`Loaded ${rows.length} items`); await loadBoard();
});

window.addEventListener("hashchange",()=>{ const v=location.hash.slice(1); if(VIEWS.some(x=>x[0]===v)&&v!==S.view){ S.view=v; render(); } });
boot();

})();
