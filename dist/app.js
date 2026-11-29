import { AGENTS, SEED_RUNS } from './data.js';
import { DEFAULT_STATE, getFilteredRuns, summarize, interpretQuery } from './engine.js';
import { parseLogFile, parseLogFileWithReport } from './import.js';
import { inspectDataset } from './health.js';
import { DEFAULT_ALERTS, SEED_WORKBOOKS, interpretOperation } from './operations.js';
import { DEFAULT_COLLECTION_RULES, applyCollectionRules, interpretCollectionQuery } from './collection.js';
import { createControlViews } from './control-views.js';
import { buildBuckets, aggregateMetric, chartScale } from './charts.js';
import {createServiceViews,interpretServiceQuery,isServiceRun,OUTCOMES} from './service.js';
import {createAgentConnection} from './onboarding.js';
import {mergeAgentRuns,validateEndpoint} from './connection.js';
import {formatDuration} from './format.js';
import {WORKSPACE_KEY,readWorkspace,writeWorkspace,restoreCaptures} from './workspace.js';

const paths = {
  pulse:'M3 12h4l3-8 4 16 3-8h4', grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  runs:'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01', chart:'M4 20V10m6 10V4m6 16v-7m5 7H2',
  chat:'M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8z',
  database:'M20 6c0 2.2-16 2.2-16 0s16-2.2 16 0v12c0 2.2-16 2.2-16 0V6M4 12c0 2.2 16 2.2 16 0',
  chevron:'m8 10 4 4 4-4', plus:'M12 5v14M5 12h14', sparkle:'m12 3 2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4L12 3zM20 2v4M18 4h4',
  calendar:'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14H3V6a2 2 0 0 1 2-2z', download:'M12 3v12m-4-4 4 4 4-4M5 15v5h14v-5',
  filter:'M4 5h16l-6 7v7l-4-2v-5L4 5z', check:'m5 12 4 4L19 6', close:'m6 6 12 12M6 18 18 6', alert:'M12 8v5m0 4h.01M10.3 3.8 1.8 18.5a1.2 1.2 0 0 0 1 1.8h18.4a1.2 1.2 0 0 0 1-1.8L13.7 3.8a2 2 0 0 0-3.4 0z',
  clock:'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z', dollar:'M12 2v20m5-16H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6',
  layers:'m12 3 10 5-10 5L2 8l10-5zM2 12l10 5 10-5M2 16l10 5 10-5', code:'m8 6-6 6 6 6m8-12 6 6-6 6m-3-15-2 18',
  search:'m21 21-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0z', globe:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM3 12h18M12 3a17 17 0 0 1 0 18 17 17 0 0 1 0-18z',
  shield:'m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3zM8 12l3 3 5-6', settings:'M4 7h16M4 17h16M8 4v6M16 14v6',
  reset:'M3 10a9 9 0 1 1 1 8M3 3v7h7', upload:'M12 16V3m-4 4 4-4 4 4M4 15v6h16v-6',
  keyboard:'M4 5h16a1 1 0 0 1 1 1v12H3V6a1 1 0 0 1 1-1zM6 9h1m3 0h1m3 0h1m3 0h.01M6 12h1m3 0h1m3 0h1m3 0h.01M8 15h8',
  link:'M10 13a5 5 0 0 0 7 .5l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7-.5l-3 3a5 5 0 0 0 7 7l2-2',
  document:'M14 2H4v20h16V8l-6-6zM14 2v6h6M8 12h8M8 16h8', info:'M12 11v6m0-10h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  eye:'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z', headset:'M3 14v-2a9 9 0 0 1 18 0v2M3 13h4v7H3v-7zM17 13h4v7h-4v-7z',
};
const icon = (name,cls='') => `<svg class="icon ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]||paths.pulse}"/></svg>`;
const escape = value => String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num = value => Number(value||0).toLocaleString('en-US');
const compact = value => new Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:1}).format(value||0);
const money = value => typeof value==='number'?`$${value.toFixed(2)}`:'—';
const duration = formatDuration;
const dateLabel = value => new Date(value).toLocaleDateString('en-US',{month:'short',day:'numeric'});
const timeLabel = value => new Date(value).toLocaleTimeString('en-US',{hour:'2-digit',minute:'2-digit'});
const rangeLabel = {'24h':'Last 24 hours','7d':'Last 7 days','30d':'Last 30 days',all:'All time'};
const sourceLabel={all:'All sources',recorded:'Recorded data',transcript:'This chat',imported:'Your imports',mock:'Demo data'};
const isDemo=run=>run.source==='mock'||run.synthetic===true;
const pageLabel = {overview:'Overview',runs:'Agent logs',analytics:'Analytics',alerts:'Alerts',workbooks:'Workbooks',coverage:'Coverage',collection:'Collection rules',conversations:'Conversations'};
const metricLabel = {volume:'Run activity',latency:'Response latency',cost:'Recorded cost',errors:'Failed runs',tokens:'Token usage'};
const agentIcon = name => /research/i.test(name)?'globe':/support/i.test(name)?'headset':/code/i.test(name)?'code':'layers';
const agentColor = name => AGENTS.find(a=>a.name===name)?.color||'#b9f4c8';
const storageKey=WORKSPACE_KEY;
let stored={};try{stored=readWorkspace(localStorage);}catch{}
let imported=[];try{imported=restoreCaptures(stored.imported);}catch{}
let data=[...SEED_RUNS,...imported];
let alerts=Array.isArray(stored.alerts)?stored.alerts.filter(r=>r&&typeof r.id==='string'&&typeof r.agent==='string'&&Number.isFinite(r.threshold)&&['errorRate','latency','cost','tokens'].includes(r.metric)).slice(0,100):structuredClone(DEFAULT_ALERTS);
let workbooks=Array.isArray(stored.workbooks)?stored.workbooks.filter(w=>w&&typeof w.id==='string'&&typeof w.name==='string').slice(0,100):structuredClone(SEED_WORKBOOKS).map(w=>({...w,template:true}));
let collectionRules=Array.isArray(stored.collectionRules)&&stored.collectionRules.length?stored.collectionRules.filter(r=>r&&typeof r.id==='string'&&typeof r.agent==='string'&&Number.isFinite(r.sampleSuccessPercent)&&r.sampleSuccessPercent>=0&&r.sampleSuccessPercent<=100).slice(0,100):structuredClone(DEFAULT_COLLECTION_RULES);
if(!collectionRules.length)collectionRules=structuredClone(DEFAULT_COLLECTION_RULES);
let pendingDraft=null,storageHealthy=true;
const controls=createControlViews({icon,escape});
const service=createServiceViews({icon,escape});
let onboarding=null;
let state={...DEFAULT_STATE};
if(stored.state&&typeof stored.state==='object'){
  for(const [key,values] of Object.entries({page:Object.keys(pageLabel),metric:Object.keys(metricLabel),range:Object.keys(rangeLabel),status:['all','success','error','warning','unknown'],source:Object.keys(sourceLabel),chart:['line','bar'],groupBy:['time','agent'],outcome:['all',...Object.keys(OUTCOMES)],environment:['all','test','staging','production'],serviceView:['','outcomes','tools','versions','diagnosis'],runtime:['all','local-rules','openai-sdk']}))if(values.includes(stored.state[key]))state[key]=stored.state[key];
  if(typeof stored.state.agent==='string'&&data.some(r=>r.agent===stored.state.agent))state.agent=stored.state.agent;
  for(const key of ['minDuration','minCost','minTokens'])if(Number.isFinite(stored.state[key])&&stored.state[key]>=0)state[key]=stored.state[key];
  if(typeof stored.state.showHealth==='boolean')state.showHealth=stored.state.showHealth;
  if(typeof stored.state.toolErrors==='boolean')state.toolErrors=stored.state.toolErrors;
  if(typeof stored.state.version==='string'&&stored.state.version.length<=80)state.version=stored.state.version;
  if(typeof stored.state.connectionId==='string'&&stored.state.connectionId.length<=120)state.connectionId=stored.state.connectionId;
  if(typeof stored.state.search==='string')state.search=stored.state.search.slice(0,1000);
}
let lastEvidenceState=stored.lastEvidenceState&&['overview','runs','analytics','conversations'].includes(stored.lastEvidenceState.page)?{...DEFAULT_STATE,...stored.lastEvidenceState,selectedRunId:null}:{...DEFAULT_STATE,...state,selectedRunId:null};
let selectedWorkbookId=null;
let messages=Array.isArray(stored.messages)?stored.messages.filter(m=>m&&['user','assistant'].includes(m.role)&&typeof m.content==='string').slice(-40).map(m=>({role:m.role,content:m.content.slice(0,10000),suggestions:Array.isArray(m.suggestions)?m.suggestions.filter(s=>typeof s==='string').slice(0,3):[],updated:typeof m.updated==='string'?m.updated:'',understood:typeof m.understood==='string'?m.understood.slice(0,1000):''})):[];
let detailTab='transcript',mobileCanvas=false,pendingImport=null,conversationLimit=12,runLimit=12,busy=false,toastTimer;
const root=document.querySelector('#app');
const allAgents=()=>[...new Set(data.map(r=>r.agent))];
const filtered=()=>getFilteredRuns(data,state);
const shownCount=()=>state.page==='conversations'?filtered().filter(r=>r.transcript.length).length:filtered().length;
const save=(options={})=>{try{
  const previousCount=imported.length;
  const saved=writeWorkspace(localStorage,{state:{...state,selectedRunId:null},messages:messages.slice(-40),imported,alerts,workbooks,collectionRules,lastEvidenceState,connection:onboarding?.persisted||null},options);
  imported=saved.imported;data=[...SEED_RUNS,...imported];storageHealthy=true;
  if(imported.length!==previousCount&&document.querySelector('#workspace'))renderWorkspace();
  return true;
}catch{storageHealthy=false;const status=document.querySelector('#storage-status');if(status)status.innerHTML=`${icon('alert')}Session only · browser storage is unavailable`;toast('Storage is full. Changes are available for this session.');return false;}};

function toast(text){const el=document.querySelector('#toast');el.textContent=text;el.classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('visible'),4000);}

function shell(){
root.innerHTML=`<div class="shell ${mobileCanvas?'canvas-open':''}">
  <aside class="sidebar" aria-label="Main navigation">
    <a class="brand" href="#overview" aria-label="Signal home"><span class="brand-mark"><svg viewBox="0 0 34 34" fill="none" aria-hidden="true"><path d="M5 21V13M13 28V6M21 24V10M29 20V14" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg></span><span class="brand-name">signal</span><sup>BETA</sup></a>
    <div class="workspace"><span class="workspace-icon">P</span>Personal workspace${icon('chevron','chevron')}</div>
    <div class="nav-label">WORKSPACE</div>
    <nav>${Object.entries(pageLabel).map(([key,label])=>`<button class="nav-item ${state.page===key?'active':''}" data-page="${key}" title="${label}" ${state.page===key?'aria-current="page"':''}>${icon({overview:'grid',runs:'runs',analytics:'chart',alerts:'alert',workbooks:'document',coverage:'shield',collection:'filter',conversations:'chat'}[key])}<span>${label}</span>${key==='runs'?`<span class="nav-count">${data.length}</span>`:''}</button>`).join('')}</nav>
    <div class="nav-divider"></div><button class="nav-item source-nav" data-action="sources" title="Manage data sources">${icon('database')}<span>Data sources</span></button>
    <div class="sidebar-bottom"><div class="data-card">${icon('link')}<h3>Every run has a story.</h3><p>Bring your conversations and agent logs into one place.</p><button data-action="sources">${icon('link')}Connect an agent</button><button data-action="import">${icon('plus')}Import your logs</button><div id="agent-connection-badge"></div></div>
    <div class="profile"><span class="avatar">P</span><div><strong>Personal workspace</strong><span>Demo & captured data</span></div>${icon('shield')}</div></div>
  </aside>
  <main class="main" id="main"><header class="topbar"><div class="breadcrumb">Evidence<span class="slash">/</span><strong id="breadcrumb-page">${pageLabel[state.page]}</strong></div><span class="demo-pill">${icon('database')}Demo workspace</span><button class="mobile-chat-toggle" data-action="hide-evidence">${icon('chat')}Back to chat</button></header><div class="main-content" id="workspace"></div></main>
  <section class="chat-panel" aria-label="Signal chat"><div class="chat-header"><span class="chat-avatar">${icon('sparkle')}</span><div><strong>Your investigation</strong><small>Signal · a conversation with your agents</small></div><button class="chat-clear" data-action="clear-chat" title="Start a new conversation" aria-label="Start a new conversation">${icon('plus')}</button><button class="btn canvas-toggle" data-action="show-evidence">${icon('layers')}Evidence</button></div><div class="chat-context" id="chat-context"></div><div class="chat-messages" id="chat-messages" role="log" aria-label="Chat messages" aria-live="polite"></div><div class="chat-compose"><form class="composer" id="chat-form"><textarea id="chat-input" aria-label="Ask about your agent data" placeholder="Tell me what you’re trying to understand…" maxlength="2000" rows="2"></textarea><div class="compose-tools"><button class="attach-btn" type="button" data-action="import" title="Import a log or transcript">${icon('plus')}Add context</button><button class="send-btn" type="submit">Send${icon('sparkle')}</button></div></form><div class="compose-disclaimer" id="storage-status">${icon(storageHealthy?'shield':'alert')}${storageHealthy?'Demo analyst · your imported data stays in this browser':'Session only · browser storage is unavailable'}</div></div></section>
</div><div id="detail-root"></div><dialog id="sources-dialog" aria-labelledby="sources-title"></dialog><dialog id="import-dialog" aria-labelledby="import-title"></dialog>`;
renderWorkspace();renderChat();renderDetail();
}
function update(patch,{scroll=false}={}){
  const focusControl=document.activeElement?.dataset.state;const oldPage=state.page;state={...state,...patch};if(['overview','runs','analytics','conversations'].includes(state.page))lastEvidenceState={...state,selectedRunId:null};
  document.querySelectorAll('[data-page]').forEach(b=>{b.classList.toggle('active',b.dataset.page===state.page);if(b.dataset.page===state.page)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
  document.querySelector('#breadcrumb-page').textContent=pageLabel[state.page];
  renderWorkspace();renderContext();renderDetail();save();
  if(focusControl)document.querySelector(`[data-state="${focusControl}"]`)?.focus();
  if(scroll||oldPage!==state.page)document.querySelector('#main').scrollTo({top:0,behavior:'instant'});
}
function filterChip(label,key){return `<button class="filter-chip" data-clear="${key}">${escape(label)}${icon('close')}</button>`;}
function serviceToolbar(){
  if(['alerts','collection','workbooks'].includes(state.page))return '';
  const scope=getFilteredRuns(data,{...state,status:'all',outcome:'all',version:'all',environment:'all',toolErrors:false});
  if(!scope.some(isServiceRun))return '';
  const versions=[...new Set(scope.map(run=>run.agentVersion).filter(Boolean))].sort();
  return `<div class="service-filters"><label class="select-wrap"><select data-state="runtime" aria-label="Agent engine">${[['all','All engines'],['local-rules','Local rules · no API'],['openai-sdk','OpenAI SDK']].map(([key,label])=>`<option value="${key}" ${state.runtime===key?'selected':''}>${label}</option>`).join('')}</select></label><label class="select-wrap"><select data-state="outcome" aria-label="Customer outcome"><option value="all">All customer outcomes</option>${Object.entries(OUTCOMES).map(([key,label])=>`<option value="${key}" ${state.outcome===key?'selected':''}>${label}</option>`).join('')}</select></label><label class="select-wrap"><select data-state="environment" aria-label="Agent environment">${[['all','All environments'],['test','Test'],['staging','Staging'],['production','Production']].map(([key,label])=>`<option value="${key}" ${state.environment===key?'selected':''}>${label}</option>`).join('')}</select></label><label class="select-wrap"><select data-state="version" aria-label="Agent version"><option value="all">All agent versions</option>${versions.map(version=>`<option value="${escape(version)}" ${state.version===version?'selected':''}>${escape(version)}</option>`).join('')}</select></label></div>${state.connectionId!=='all'||state.toolErrors?`<div class="context-filters">${state.connectionId!=='all'?filterChip('Connected agent captures','connectionId'):''}${state.toolErrors?filterChip('Contains a failed tool attempt','toolErrors'):''}</div>`:''}`;
}
function serviceContext(run){
  if(!isServiceRun(run))return '';
  return `<div class="run-context-note"><span class="outcome-tag">Customer outcome: ${escape(OUTCOMES[run.outcome]||OUTCOMES.unknown)}</span>${run.agentVersion?`<span class="source-tag">${escape(run.agentVersion)}</span>`:''}${run.environment?`<span class="source-tag">${escape(run.environment)}</span>`:''}<br>${run.testData?'Fictional customer inputs · recorded execution telemetry. ':''}${run.runtime==='local-rules'?'Local rules and tools · no API key or language model. API tokens and cost do not apply. ':''}Outcome source: ${escape(run.outcomeSource||'not recorded')}.${run.ticketId?` Ticket: ${escape(run.ticketId)}.`:''}${run.conversationId?` Conversation: ${escape(run.conversationId)}.`:''}${run.scenario?` Scenario: ${escape(run.scenario)}.`:''}</div>`;
}
function renderWorkspace(){
  const runs=filtered(),mode=state.serviceView;
  if(state.page==='overview'&&!state.showHealth&&(runs.some(isServiceRun)||['outcomes','diagnosis'].includes(mode))||state.page==='analytics'&&['tools','versions'].includes(mode)){
    const copy=mode==='tools'?['TOOL RELIABILITY','Follow the failed step.','Keep failed attempts visible, even when the request recovers.']:mode==='versions'?['RELEASE REVIEW','See what changed.','Compare the captured evidence for each version.']:['CUSTOMER SERVICE','What happened to each request.','Customer outcomes and execution health, with their evidence together.'];
    const content=`<div class="page-heading"><div><div class="eyebrow">${copy[0]}</div><h1>${copy[1]}</h1><p>${copy[2]}</p></div></div>${toolbar()}${serviceToolbar()}${mode==='tools'?service.tools(runs):mode==='versions'?service.versions(runs):service.outcomes(runs)+service.diagnosis(runs)+metrics(runs)+runTable(runs)}<div class="main-footer">${runs.length} captured runs in this selection · Customer outcomes and execution status are separate</div>`;
    document.querySelector('#workspace').innerHTML=`<div class="page-enter">${content}</div>`;
  }else renderWorkspaceBase();
  const pill=document.querySelector('.demo-pill');if(pill){pill.textContent=!runs.length?'No matching records':runs.every(isDemo)?'Demo data':runs.some(isDemo)?'Mixed sources':runs.every(run=>run.environment==='test')?'Captured test data':'Captured data';}
  onboarding?.nodes();
}
function toolbar(){if(['alerts','collection','workbooks'].includes(state.page))return `<div class="toolbar control-toolbar"><span>${state.page==='alerts'?'Each rule keeps its own condition and scope.':state.page==='collection'?'Policies apply when new files are added.':'Questions and context, saved together.'}</span><button class="btn" data-action="export">${icon('download')}Export ${state.page==='workbooks'?'workbooks':'rules'}</button></div>`;return `<div class="toolbar"><div class="toolbar-left"><label class="select-wrap has-icon">${icon('calendar')}<select aria-label="Date range" data-state="range">${Object.entries(rangeLabel).map(([key,label])=>`<option value="${key}" ${key===state.range?'selected':''}>${label}</option>`).join('')}</select></label><label class="select-wrap has-icon">${icon('filter')}<select aria-label="Filter by agent" data-state="agent"><option value="all">All agents</option>${allAgents().map(a=>`<option ${a===state.agent?'selected':''}>${escape(a)}</option>`).join('')}</select></label><label class="select-wrap source-select"><select aria-label="Data source" data-state="source">${Object.entries(sourceLabel).map(([key,label])=>`<option value="${key}" ${key===state.source?'selected':''}>${label}</option>`).join('')}</select></label></div><div class="toolbar-right"><button class="text-btn" data-action="reset" title="Reset all workspace filters">${icon('reset')}Reset</button><button class="btn" data-action="export">${icon('download')}Export</button></div></div>${(state.agent!=='all'||state.status!=='all'||state.search||state.source!=='all'||['minDuration','minCost','minTokens'].some(k=>state[k]!==null&&state[k]!==undefined))?`<div class="context-filters">${state.agent!=='all'?filterChip(state.agent,'agent'):''}${state.status!=='all'?filterChip(state.status==='error'?'Failed runs':state.status==='success'?'Successful runs':state.status==='unknown'?'Outcome unknown':'Warnings','status'):''}${state.search?filterChip(`Search: ${state.search}`,'search'):''}${state.source!=='all'?filterChip(sourceLabel[state.source],'source'):''}${['minDuration','minCost','minTokens'].filter(k=>state[k]!==null&&state[k]!==undefined).map(k=>filterChip(`${{minDuration:'Duration',minCost:'Cost',minTokens:'Tokens'}[k]} > ${k==='minCost'?'$':''}${state[k]}${k==='minDuration'?'s':''}`,k)).join('')}</div>`:''}`;}
function heading(){const copy=state.showHealth&&state.page==='overview'?['CAPTURE & COVERAGE','Know what you can trust.','See what arrived, what was measured, and what is still unknown.']:{overview:['WORKSPACE OVERVIEW','Your agents, at a glance.','A clear view of what’s running, what’s working, and what needs you.'],runs:['FOLLOW THE EXECUTION','Every run. Every step.','Follow a request from the first message to the final answer.'],analytics:['FIND THE PATTERNS','Make sense of the signals.','Explore performance, usage, and the patterns behind your agents.'],alerts:['AGENT ALERTS','Know what needs you.','Conditions, supporting evidence, and one clear next step.'],workbooks:['SAVED INVESTIGATIONS','Keep the useful questions.','Reusable views with the question and context that made them useful.'],coverage:['MONITORING COVERAGE','See the gaps before they matter.','Captured evidence and configured monitoring, agent by agent.'],collection:['DATA COLLECTION','Collect what helps.','Simple rules for useful evidence and less unnecessary content.'],conversations:['KEEP THE CONTEXT','The conversation behind the run.','Read the messages, tool calls, and decisions in one place.']}[state.page];return `<div class="page-heading"><div><div class="eyebrow">${copy[0]}</div><h1>${copy[1]}</h1><p>${copy[2]}</p></div><div class="heading-symbol">${icon({overview:'pulse',runs:'layers',analytics:'chart',conversations:'chat'}[state.page])}</div></div>`;}
function metricSpark(runs,metric){
  const points=buildBuckets(runs,data,{...state,groupBy:'time'}).map(b=>aggregateMetric(b.runs,metric));
  const known=points.filter(v=>v!==null);if(known.length<2)return '';
  const min=Math.min(...known),max=Math.max(...known),span=max-min||1;
  let started=false;const path=points.map((v,i)=>{if(v===null){started=false;return '';}const command=started?'L':'M';started=true;return `${command}${(i/(points.length-1)*58+1).toFixed(1)},${(21-(v-min)/span*18).toFixed(1)}`;}).join(' ');
  return `<svg class="metric-spark" viewBox="0 0 60 24" fill="none" aria-hidden="true"><path d="${path}" stroke="#aedcb9" stroke-width="1.5"/></svg>`;
}
function metrics(runs){
  const s=summarize(runs);
  const values=[['volume','Total runs',num(s.total),`${allAgents().length} agents in workspace`,'layers','volume','Explore run volume'],['errors','Execution success',s.successRate===null?'—':`${s.successRate.toFixed(1)}%`,`${num(s.errors)} failed${s.unknown?` · ${num(s.unknown)} unknown`:` · ${num(s.warnings)} warnings`}`,'check','successRate','Explore failed runs'],['latency','Avg. duration',duration(s.avgDuration),`${s.measured} measured runs`,'clock','latency','Explore response latency'],['cost','Recorded cost',s.usageNotApplicable===s.total&&s.total?'N/A':s.costMeasured?money(s.cost):'—',s.usageNotApplicable===s.total&&s.total?'No language model used':`${s.costMeasured}/${s.total-s.usageNotApplicable} applicable runs measured`,'dollar','cost','Explore recorded cost']];
  return `<div class="metrics">${values.map(([metric,label,value,note,ic,spark,action])=>`<button class="metric-card ${state.page==='analytics'&&state.metric===metric?'selected':''}" data-metric="${metric}" aria-label="${action}"><span class="metric-label">${label}${icon(ic)}</span><div class="metric-value">${value}</div><div class="metric-note">${escape(note)}</div>${metricSpark(runs,spark)}</button>`).join('')}</div>`;
}
const chartValue=aggregateMetric;
function valueLabel(value,metric=state.metric){if(value===null)return 'No measurement';return metric==='latency'?duration(value):metric==='cost'?money(value):compact(value);}
function chartBuckets(runs){return buildBuckets(runs,data,state).map(b=>({...b,color:state.groupBy==='agent'?agentColor(b.key):'#bcf5ce'}));}
function chart(runs){
  const buckets=chartBuckets(runs).map(b=>({...b,value:chartValue(b.runs,state.metric)}));
  const W=720,H=220,L=48,R=18,T=22,B=34,pw=W-L-R,ph=H-T-B,maxRaw=Math.max(...buckets.map(b=>b.value??0),0),max=chartScale(maxRaw,['volume','errors','tokens'].includes(state.metric)).max;
  const noMeasurements=buckets.every(b=>b.value===null);
  const isBar=state.chart==='bar'||state.groupBy==='agent',step=pw/Math.max(1,buckets.length-(isBar?0:1));
  const x=i=>L+(isBar?(i+.5)*step:i*step),y=v=>T+ph-(v/max)*ph;
  const grid=Array.from({length:4},(_,i)=>{const v=max*i/3;return `<line class="chart-grid" x1="${L}" x2="${W-R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L-12}" y="${y(v)+3}" text-anchor="end">${escape(valueLabel(v))}</text>`;}).join('');
  const series=isBar?buckets.map((b,i)=>`<rect x="${x(i)-Math.min(38,step*.25)}" y="${y(b.value??0)}" width="${Math.min(76,step*.5)}" height="${Math.max(b.value===null?0:2,ph-(y(b.value??0)-T))}" rx="4" fill="${state.groupBy==='agent'?b.color:'#bcf5ce'}" fill-opacity=".83"/>`).join(''):(()=>{let path='',segments=[],segment=[];buckets.forEach((b,i)=>{if(b.value===null){if(segment.length)segments.push(segment);segment=[];}else segment.push([x(i),y(b.value)]);});if(segment.length)segments.push(segment);return segments.map(points=>{path=points.map(([px,py],i)=>`${i?'L':'M'}${px},${py}`).join(' ');return `<path d="${path} L${points.at(-1)[0]},${T+ph} L${points[0][0]},${T+ph} Z" fill="url(#chart-fill)"/><path d="${path}" fill="none" stroke="#bcf5ce" stroke-width="2.2" stroke-linejoin="round"/>`;}).join('')+buckets.map((b,i)=>b.value!==null?`<circle cx="${x(i)}" cy="${y(b.value)}" r="3" fill="#bcf5ce" stroke="#17251c" stroke-width="2"/>`:'').join('');})();
  const hits=buckets.map((b,i)=>`<g><text x="${x(i)}" y="${H-10}" text-anchor="middle">${escape(b.label)}</text><rect class="chart-hit" tabindex="0" role="${state.groupBy==='agent'?'button':'img'}" aria-label="${escape(`${b.label}: ${valueLabel(b.value)}${state.groupBy==='agent'?'. Open runs':''}`)}" x="${isBar?L+i*step:Math.max(L,x(i)-step/2)}" y="${T}" width="${isBar?step:Math.min(step,W-R-Math.max(L,x(i)-step/2))}" height="${ph}" fill="transparent" data-tip="${escape(`${b.label} · ${valueLabel(b.value)} · ${b.runs.length} runs`)}" ${state.groupBy==='agent'?`data-agent-bar="${escape(b.key)}"`:''}/></g>`).join('');
  return `<section class="panel chart-panel"><div class="panel-head chart-header"><div class="panel-title"><h2>${metricLabel[state.metric]}</h2></div><div class="segmented" aria-label="Chart metric">${(state.page==='analytics'?['volume','latency','cost','errors','tokens']:['volume','latency','cost']).map(m=>`<button class="${state.metric===m?'active':''}" data-chart-metric="${m}">${{volume:'Volume',latency:'Latency',cost:'Cost',errors:'Errors',tokens:'Tokens'}[m]}</button>`).join('')}</div></div><div class="chart-legend"><span><i class="legend-dot"></i>${state.agent==='all'?'All agents':escape(state.agent)}</span><span>${state.groupBy==='agent'?'Grouped by agent':rangeLabel[state.range]}</span>${state.metric==='latency'?'<span>Mean duration · seconds</span>':''}</div><div class="chart-area"><svg class="chart-svg" ${!runs.length||noMeasurements?'style="visibility:hidden"':''} viewBox="0 0 ${W} ${H}" role="group" aria-label="${metricLabel[state.metric]} ${state.groupBy==='agent'?'by agent':'over time'}"><defs><linearGradient id="chart-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#bcf5ce" stop-opacity=".14"/><stop offset="100%" stop-color="#bcf5ce" stop-opacity=".005"/></linearGradient></defs>${grid}${series}${hits}</svg>${!runs.length||noMeasurements?`<div class="chart-no-data" role="status">${icon(!runs.length?'search':'info')}<strong>${!runs.length?'No matching runs':runs.every(run=>run.usageApplicable===false)&&['cost','tokens'].includes(state.metric)?'No language model used':'No recorded measurements'}</strong><p>${!runs.length?'Clear a filter or choose a different source to see activity.':runs.every(run=>run.usageApplicable===false)&&['cost','tokens'].includes(state.metric)?'API token usage and cost do not apply to these local executions.':'These records have no telemetry for this metric. Import measured logs or choose run volume.'}</p></div>`:''}</div><div class="chart-foot"><span>${icon('info')}${['latency','cost','tokens','errors'].includes(state.metric)?`${{latency:summarize(runs).measured,cost:summarize(runs).costMeasured,tokens:summarize(runs).tokensMeasured,errors:summarize(runs).outcomesMeasured}[state.metric]}/${runs.length} runs measured`:'Based on captured runs'}</span><button class="text-btn" data-query="${state.groupBy==='agent'?`Show ${state.metric} over time`:`Compare ${state.metric} by agent`}">${icon(state.groupBy==='agent'?'pulse':'chart')}${state.groupBy==='agent'?'View over time':'Compare agents'}</button></div></section>`;
}
function agentHealth(runs){const agents=[...new Set(runs.map(r=>r.agent))];return `<section class="panel"><div class="panel-head"><div class="panel-title"><h2>Agent health</h2><span class="count">${agents.length}</span></div><button class="text-btn" data-query="Compare errors by agent" aria-label="Compare agent failures">${icon('chart')}</button></div><div class="agent-list">${agents.map(agent=>{const list=runs.filter(r=>r.agent===agent),s=summarize(list);return `<button class="agent-row" data-agent-bar="${escape(agent)}" style="width:100%;text-align:left"><span class="agent-symbol" style="color:${agentColor(agent)}">${icon(agentIcon(agent))}</span><span class="agent-info"><strong>${escape(agent)}</strong><small>${s.total} runs · ${s.errors} failed</small></span><span class="agent-rate">${s.successRate===null?'—':s.successRate.toFixed(0)+'%'}<span class="mini-track"><i style="width:${s.successRate??0}%"></i></span></span></button>`;}).join('')}</div></section>`;}
function insight(runs){
  const summary=summarize(runs),failed=runs.filter(r=>r.status==='error'),counts={};
  failed.forEach(r=>counts[r.agent]=(counts[r.agent]||0)+1);
  const top=Object.entries(counts).sort((a,b)=>b[1]-a[1])[0],found=top?failed.find(r=>r.agent===top[0]):null;
  const unknownOnly=runs.length>0&&!summary.outcomesMeasured;
  const title=top?`${top[0]} needs attention`:unknownOnly?'Outcomes were not recorded':'No recorded failures in this view';
  const description=top?`${top[1]} failed runs in this selection. ${found?.error?.split(':')[0]||'Execution errors'} appears in the recorded errors.`:unknownOnly?'These records preserve the conversation, but no execution outcome was captured. Open a transcript to understand the exchange.':'Your current selection has no recorded errors. Explore the matching conversations or compare measured latency.';
  const query=top?`Show failed ${top[0]} runs`:unknownOnly?'Show conversations':'Compare latency by agent';
  return `<section class="panel"><div class="panel-head"><div class="panel-title">${icon('sparkle')}<h2>Worth a closer look</h2></div></div><div class="insight-card"><div class="insight-callout">${icon(top?'alert':unknownOnly?'info':'check')}<div><h3>${escape(title)}</h3><p>${escape(description)}</p></div></div><button class="text-btn" data-query="${escape(query)}">${icon(top?'search':unknownOnly?'chat':'chart')}${top?'Investigate these failures':unknownOnly?'Explore conversations':'Explore response latency'}</button><div class="insight-foot">${icon('info')}Based on the current selection</div></div></section>`;
}
function statusTag(status){return `<span class="status ${escape(status)}">${icon(status==='error'?'close':status==='warning'?'alert':status==='unknown'?'info':'check')}${status==='error'?'Failed':status==='warning'?'Warning':status==='unknown'?'Outcome unknown':'Success'}</span>`;}
function empty(title='No matching runs',description='Try another date range, clear a filter, or import your own logs.'){return `<div class="empty-state">${icon('search')}<h3>${title}</h3><p>${description}</p><button class="btn" data-action="reset">${icon('reset')}Reset filters</button></div>`;}
function runTable(runs,limit=6,full=false){return `<section class="panel"><div class="panel-head"><div class="panel-title"><h2>${full?'Agent runs':'Recent runs'}</h2><span class="count">${runs.length}</span></div>${full?`<label class="select-wrap"><select aria-label="Run status" data-state="status">${[['all','All statuses'],['success','Successful'],['error','Failed'],['warning','Warnings'],['unknown','Outcome unknown']].map(([k,v])=>`<option value="${k}" ${k===state.status?'selected':''}>${v}</option>`).join('')}</select></label>`:'<button class="text-btn" data-page="runs">View all runs</button>'}</div>${runs.length?`<div class="table-wrap"><table><thead><tr><th>RUN / AGENT</th><th>STATUS</th><th>DURATION</th><th>COST</th>${full?'<th>STARTED</th>':''}</tr></thead><tbody>${runs.slice(0,limit).map(r=>`<tr class="run-row" tabindex="0" role="button" data-run="${escape(r.id)}" aria-label="Open ${escape(r.title)}"><td><div class="run-name" title="${escape(r.title)}">${escape(r.title)}<small>${escape(r.agent)}<span style="margin:0 5px">·</span>${isDemo(r)?r.source==='imported'?'IMPORTED DEMO':'DEMO':r.source==='imported'?'IMPORTED':'CHAT TRANSCRIPT'}</small></div></td><td>${statusTag(r.status)}</td><td>${duration(r.duration)}</td><td>${r.usageApplicable===false?'N/A':typeof r.cost==='number'?`$${r.cost.toFixed(4)}`:'—'}</td>${full?`<td>${dateLabel(r.timestamp)} · ${timeLabel(r.timestamp)}</td>`:''}</tr>`).join('')}</tbody></table></div>`:empty()}<div class="table-footer"><span>${runs.length?`Showing ${Math.min(limit,runs.length)} of ${runs.length} runs`:'No matching data'}</span>${full&&runs.length>limit?'<button class="text-btn" data-action="more-runs">Load more</button>':`<span>${icon('document')} Select a run to explore</span>`}</div></section>`;}
function conversations(runs){runs=runs.filter(r=>r.transcript.length);const real=runs.filter(r=>r.source==='transcript').length,local=runs.filter(r=>r.source==='imported').length;return `<div class="source-banner">${icon('document')}<p><strong>${real} chat transcript${real===1?'':'s'}${local?` · ${local} imported`:''} · ${runs.length-real-local} demo conversations</strong><br>Real transcripts preserve messages. Missing telemetry stays unmeasured.</p><button class="btn" data-action="import">${icon('plus')}Import</button></div>${runs.length?`<div class="conversation-grid">${runs.slice(0,conversationLimit).map(r=>`<button class="panel conversation-card" data-run="${escape(r.id)}"><div class="conv-top"><span class="agent-symbol" style="color:${agentColor(r.agent)}">${icon(agentIcon(r.agent))}</span><span class="source-tag ${!isDemo(r)?'authentic':''}">${isDemo(r)?r.source==='imported'?'IMPORTED DEMO':'DEMO':r.source==='imported'?'IMPORTED':'THIS CHAT'}</span></div><h3>${escape(r.title)}</h3><p>${escape(r.transcript.find(m=>m.role==='user')?.content||'No message text was captured for this run.')}</p><div class="conv-bottom"><span>${escape(r.agent)}</span><span>${r.transcript.length} messages · ${dateLabel(r.timestamp)}</span></div></button>`).join('')}</div>${runs.length>conversationLimit?'<div style="text-align:center;margin:20px"><button class="btn" data-action="more-conversations">Load more conversations</button></div>':''}`:empty('No conversations match')}`;}
function renderWorkspaceBase(){const runs=filtered();let content=heading()+toolbar()+serviceToolbar(runs);if(state.page==='overview'&&state.showHealth){content+=healthPanel(runs);}else if(state.page==='overview'){content+=metrics(runs)+chart(runs)+`<div class="lower-grid">${agentHealth(runs)}${insight(runs)}</div>`+runTable(runs);}else if(state.page==='alerts'){content+=controls.alertsView(data,alerts);}else if(state.page==='workbooks'){content+=controls.workbooksView(workbooks,selectedWorkbookId,data);}else if(state.page==='coverage'){content+=(onboarding?.coverageNote()||'')+controls.coverageView(runs,{agents:state.agent!=='all'?[state.agent]:[...new Set(getFilteredRuns(data,{...DEFAULT_STATE,range:'all',source:state.source}).map(run=>run.agent))],alerts,collectionRules});}else if(state.page==='collection'){content+=controls.collectionView(collectionRules);}else if(state.page==='runs'){content+=`<div class="toolbar"><label class="search-field">${icon('search')}<input id="run-search" type="search" placeholder="Search runs and transcripts" value="${escape(state.search)}" aria-label="Search runs and transcripts"></label><span class="muted" style="font-size:11px">${num(runs.length)} matching runs</span></div>`+runTable(runs,runLimit,true);}else if(state.page==='analytics'){content+=metrics(runs)+`<div class="toolbar"><div class="segmented" aria-label="Chart grouping"><button class="${state.groupBy==='time'?'active':''}" data-group="time">Over time</button><button class="${state.groupBy==='agent'?'active':''}" data-group="agent">By agent</button></div><div class="segmented" aria-label="Chart type"><button class="${state.chart==='line'?'active':''}" data-chart="line">Line</button><button class="${state.chart==='bar'?'active':''}" data-chart="bar">Bar</button></div></div>`+chart(runs)+`<div class="lower-grid">${agentHealth(runs)}${insight(runs)}</div>`;}else content+=conversations(runs);content+=`<div class="main-footer">${icon('database')}${data.filter(r=>r.source==='transcript').length} chat transcript · ${data.filter(r=>r.source==='mock').length} demo runs${imported.length?` · ${imported.length} imported`:''} · Synthetic telemetry is labeled</div>`;document.querySelector('#workspace').innerHTML=`<div class="page-enter">${content}</div>`;}
function renderContext(){if(['alerts','collection','workbooks'].includes(state.page)){document.querySelector('#chat-context').innerHTML=`${icon('eye')}<span>Working with</span><span class="context-value">${pageLabel[state.page]}</span><span class="context-dot">·</span><span class="context-value">${state.page==='workbooks'?'Saved investigations':'Local rules'}</span>`;return;}document.querySelector('#chat-context').innerHTML=`${icon('eye')}<span>Working with</span><span class="context-value">${pageLabel[state.page]}</span><span class="context-dot">·</span><span class="context-value">${state.range==='7d'?'7 days':state.range==='24h'?'24 hours':state.range==='30d'?'30 days':'All time'}</span>${state.agent!=='all'?`<span class="context-dot">·</span><span class="context-value">${escape(state.agent.replace(' agent',''))}</span>`:''}${state.source!=='all'?`<span class="context-dot">·</span><span class="context-value">${sourceLabel[state.source]}</span>`:''}`;}
function renderChat(){
  renderContext();const chat=document.querySelector('#chat-messages');
  const welcome=`<div class="chat-intro"><div class="chat-intro-icon">${icon('sparkle')}</div><div class="eyebrow">A LITTLE CLARITY, TOGETHER</div><h2>What’s happening<br>with your agents?</h2><p>Tell me what feels off, or what you want to understand. I’ll keep the right evidence beside our conversation.</p><div class="starter-questions"><button class="suggestion" data-query="My agents are getting slower">${icon('clock')}My agents are getting slower</button><button class="suggestion" data-query="What went wrong with support?">${icon('alert')}What went wrong with support?</button><button class="suggestion" data-query="Can I trust this data?">${icon('shield')}Help me understand this data</button></div><button class="welcome-import text-btn" data-action="sources">${icon('plus')}Bring your own conversation or logs</button><div class="chat-hint">${icon('layers')}Start with the demo, or use your own data. Your context stays with us as the evidence changes.</div></div>`;
  chat.innerHTML=`${messages.length?'':welcome}${messages.map(m=>m.role==='user'?`<div class="chat-message message-user">${escape(m.content)}</div>`:`<div class="chat-message message-assistant"><div class="message-byline">${icon('sparkle')}Signal<span class="muted">· demo analyst</span></div>${m.understood?`<h3 class="message-understood">${escape(m.understood)}</h3>`:''}<p>${escape(m.content)}</p>${m.updated?`<button class="view-updated" data-action="show-evidence">${icon('layers')}${escape(m.updated)}<span>See evidence</span></button>`:''}<div class="message-followups">${(m.suggestions||[]).map(q=>`<button class="followup" data-query="${escape(q)}">${escape(q)}</button>`).join('')}</div>${m.draftId&&pendingDraft?.id===m.draftId?controls.draftCard(pendingDraft):''}</div>`).join('')}${busy?'<div class="thinking" role="status">'+icon('sparkle')+'Looking at your data<span class="loading-dots">···</span></div>':''}`;
  chat.scrollTop=messages.length?chat.scrollHeight:0;
}
async function ask(query){
  query=String(query||'').trim().slice(0,2000);if(!query||busy)return;
  busy=true;messages.push({role:'user',content:query});
  document.querySelector('#chat-input').value='';document.querySelector('.send-btn').disabled=true;renderChat();
  await new Promise(resolve=>setTimeout(resolve,240));
  try{
    if(/\b(?:connect|onboard)\b/i.test(query)&&/\b(?:agent|northstar)\b/i.test(query)){
      messages.push({role:'assistant',understood:'Let’s bring your agent into view.',content:'Start the agent and preview its Signal feed. I’ll show the agent identity, environment, captured runs, and any setup failures before you connect.',suggestions:[]});busy=false;document.querySelector('.send-btn').disabled=false;renderChat();save();openSources();return;
    }
    const operation=interpretCollectionQuery(query,{state,rules:collectionRules,runs:data})||interpretOperation(query,{state:/\bworkbooks?\b/i.test(query)?lastEvidenceState:state,runs:data,alerts,workbooks,collectionRules});
    let result;
    if(operation){
      let patch={page:operation.page,showHealth:false,selectedRunId:null};
      if(operation.workbookId){selectedWorkbookId=operation.workbookId;patch={page:'workbooks',showHealth:false,selectedRunId:null};}
      if(operation.draft){pendingDraft={...operation.draft,id:crypto.randomUUID()};}
      result={...operation,understood:typeof operation.understood==='string'?operation.understood:operation.understood?'You want control over what gets captured.':'Let’s make that collection rule precise.',patch};
    }else {result=interpretServiceQuery(query,state,data);if(!result){result=interpretQuery(query,state,data);result.patch={serviceView:'',...result.patch};}}
    update(result.patch,{scroll:true});
    const changed=Object.keys(result.patch||{}).some(k=>k!=='selectedRunId');
    messages.push({role:'assistant',content:result.response,understood:result.understood||'',suggestions:result.suggestions||[],draftId:operation?.draft?pendingDraft.id:null,updated:result.patch?.selectedRunId?'Supporting run opened':changed?`${state.showHealth?'Data health':pageLabel[state.page]} · ${['alerts','workbooks','coverage','collection'].includes(state.page)?'Context ready':`${shownCount()} matching ${state.page==='conversations'?'conversations':'records'}`}`:''});
  }catch{messages.push({role:'assistant',content:'I couldn’t apply that view. Your data and saved rules are still available. Try a specific agent, measurement, or collection setting.',suggestions:['Show agent alerts','Check monitoring coverage','Show agent logs']});}
  messages=messages.slice(-40);busy=false;document.querySelector('.send-btn').disabled=false;renderChat();save();
}
function renderDetail(){const rect=document.querySelector('#main').getBoundingClientRect();if(rect.width){document.documentElement.style.setProperty('--canvas-left',`${rect.left}px`);document.documentElement.style.setProperty('--canvas-width',`${rect.width}px`);}const container=document.querySelector('#detail-root'),run=data.find(r=>r.id===state.selectedRunId);if(!run){container.innerHTML='';return;}container.innerHTML=`<div class="drawer-backdrop" data-action="close-detail"></div><section class="drawer" role="dialog" aria-label="Run details: ${escape(run.title)}"><div class="drawer-header"><div><span class="mono">${escape(run.id)}</span><h2>${escape(run.title)}</h2></div><button class="close-btn" data-action="close-detail" aria-label="Close run details">${icon('close')}</button></div><div class="drawer-body"><div class="capture-caption">${run.transcript.length} captured messages · ${run.spans.length} recorded steps</div><div class="detail-badges">${statusTag(run.status)}<span class="source-tag ${!isDemo(run)?'authentic':''}">${isDemo(run)?run.source==='imported'?'IMPORTED DEMO · SYNTHETIC TELEMETRY':'DEMO RUN · SYNTHETIC TELEMETRY':run.source==='imported'?'IMPORTED LOG':'AUTHENTIC CHAT TRANSCRIPT'}</span><span class="muted" style="font-size:11px">${escape(run.agent)}</span></div>${serviceContext(run)}<div class="detail-metrics"><div><small>DURATION</small><strong>${duration(run.duration)}</strong></div><div><small>TOKENS</small><strong>${run.usageApplicable===false?'N/A':typeof run.tokens==='number'?num(run.tokens):'—'}</strong></div><div><small>COST</small><strong>${run.usageApplicable===false?'N/A':typeof run.cost==='number'?`$${run.cost.toFixed(4)}`:'—'}</strong></div></div>${run.error?`<div class="detail-error">${icon('alert')} ${escape(run.error)}</div>`:''}<div class="detail-tabs"><button class="${detailTab==='transcript'?'active':''}" data-detail-tab="transcript">Transcript <span class="muted">${run.transcript.length}</span></button><button class="${detailTab==='trace'?'active':''}" data-detail-tab="trace">Execution steps <span class="muted">${run.spans.length}</span></button><button class="${detailTab==='metadata'?'active':''}" data-detail-tab="metadata">Metadata</button></div>${detailTab==='transcript'?run.transcript.length?run.transcript.map(m=>`<div class="transcript-message" data-role="${escape(m.role)}"><div class="transcript-role">${escape(m.role)}</div><div class="transcript-content">${escape(m.content)}</div></div>`).join(''):'<p class="detail-note">This log contains no captured messages.</p>':detailTab==='trace'?run.spans.length?run.spans.map(s=>`<div class="span-item ${s.status}"><div class="span-head"><strong>${escape(s.name)}</strong><span>${escape(s.type)}${s.attempt>1?` · retry ${s.attempt-1}`:''} · ${duration(s.duration)}</span></div><div class="span-track" ${typeof s.duration==='number'?'':'hidden'}><i style="width:${Math.max(2,Math.min(100,(s.duration/(run.duration||1))*100))}%"></i></div><p><span class="muted">Input</span> ${escape(s.input||'Not captured')}</p><p style="margin-top:8px"><span class="muted">Output</span> ${escape(s.output||'Not captured')}</p>${s.captureWarning?`<p class="capture-warning">${icon('info')}${escape(s.captureWarning)}</p>`:''}${s.callId?`<p class="mono muted">Call ${escape(s.callId)}</p>`:''}</div>`).join(''):'<p class="detail-note">No execution steps were recorded. Import a log with spans to inspect tool calls and agent handoffs.</p>':`<div class="transcript-message"><div class="transcript-role">Run metadata</div><div class="transcript-content mono">Agent: ${escape(run.agent)}\nModel: ${escape(run.model||'Not captured')}\nStarted: ${escape(new Date(run.timestamp).toLocaleString())}\nSource: ${escape(run.source)}${run.originalId?`\nOriginal ID: ${escape(run.originalId)}`:''}${run.traceId?`\nTrace ID: ${escape(run.traceId)}`:''}${run.parentId?`\nParent ID: ${escape(run.parentId)}`:''}\nStatus: ${escape(run.status)}\n\n${isDemo(run)?'This entire run is synthetic demo data, including its outcome and telemetry.':run.source==='transcript'?'The user message comes from this chat. Duration, token usage, cost, and execution steps were not captured.':'Imported locally by you. Only fields present in the uploaded log are shown.'}</div></div>`}${run.duration===null?'<p class="detail-note">A dash means the measurement was not captured. No telemetry is estimated from transcript text.</p>':''}</div><div class="drawer-footer"><button class="btn" data-action="explain-run">${icon('sparkle')}Ask Signal about this run</button><button class="btn" data-action="export-run">${icon('download')}Export run</button></div></section>`;}
function download(filename,value){const blob=new Blob([JSON.stringify(value,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('JSON export downloaded.');}
function openImport(){document.querySelector('#file-input').click();}
async function loadExample(){
  try{
    const response=await fetch('examples/northstar-local.json');if(!response.ok)throw new Error('The recorded capture is unavailable.');
    const {runs,report}=parseLogFileWithReport(await response.text(),'northstar-local.json');
    const collected=applyCollectionRules(runs,collectionRules);
    if(mergeAgentRuns(imported,collected.runs).runs.length>2000)throw new Error('This workspace has reached its import capacity.');
    pendingImport={runs:collected.runs.map(run=>({...run,id:`import-${crypto.randomUUID()}`})),report,policyReport:collected.report,filename:'Northstar Care · recorded keyless scenarios'};
    document.querySelector('#sources-dialog')?.close();renderImportPreview();
  }catch(error){toast(error.message);}
}
function openSources(){
  const dialog=document.querySelector('#sources-dialog');
  const groups=[['transcript','This chat',data.filter(r=>r.source==='transcript').length,'The request and response from this chat. Execution outcome and telemetry were not captured.','document'],['mock','Demo data',data.filter(isDemo).length,'Synthetic runs, conversations, and telemetry. Always labeled, including after reimport.','layers'],['imported','Your imports',imported.length,'Imported files and connected agent captures, stored in this browser. Captured logs are not uploaded.','database']];
  dialog.innerHTML=`<div class="sources-header"><div><div class="eyebrow">WORKSPACE DATA</div><h2 id="sources-title">Know what’s in view.</h2></div><button class="close-btn" data-action="close-sources" aria-label="Close data sources">${icon('close')}</button></div><div class="sources-body">${onboarding?.card()||''}${groups.map(([key,label,count,description,symbol])=>`<div class="source-row"><span class="source-icon">${icon(symbol)}</span><div><h3>${label}<span class="count">${count}</span></h3><p>${description}</p></div><button class="btn" data-action="source-view" data-source="${key}" ${count?'':'disabled'}>View</button></div>`).join('')}<div class="import-explainer"><h3>Bring a conversation or agent log.</h3><p>JSON, JSONL, or TXT · up to 5 MB per file.<br>Supports exported chats, message arrays, agent runs, and plain-text transcripts.</p><button class="btn btn-primary" data-action="import">${icon('upload')}Choose a file</button></div></div><div class="sources-footer"><span>${icon('shield')}Your imports stay in this browser.</span><button class="text-btn" data-action="clear-imports" ${imported.length?'':'disabled'}>Remove imported records</button></div>`;
  if(!dialog.open)dialog.showModal();
}
function clearImports(){
  onboarding?.disconnect();imported=[];data=[...SEED_RUNS];state={...DEFAULT_STATE};
  shell();save({replaceImports:true});openSources();toast('Imported records removed from this browser. Your source files are unchanged.');
}

root.addEventListener('click',e=>{const b=e.target.closest('button,a,[data-run],[data-agent-bar],[data-action]');if(!b)return;
  if(b.matches('.brand')){e.preventDefault();update({page:'overview',selectedRunId:null},{scroll:true});}
  if(onboarding?.handleAction(b.dataset.action))return;
  if(b.dataset.stateVersion)update({version:b.dataset.stateVersion,page:'runs',serviceView:'',selectedRunId:null},{scroll:true});
  if(b.dataset.page)update({page:b.dataset.page,serviceView:'',selectedRunId:null,showHealth:false},{scroll:true});
  if(b.dataset.query)ask(b.dataset.query);
  if(b.dataset.metric)update({page:'analytics',metric:b.dataset.metric,serviceView:'',showHealth:false},{scroll:true});
  if(b.dataset.chartMetric)update({metric:b.dataset.chartMetric});
  if(b.dataset.group)update({groupBy:b.dataset.group,chart:b.dataset.group==='agent'?'bar':state.chart});
  if(b.dataset.chart)update({chart:b.dataset.chart,groupBy:b.dataset.chart==='line'?'time':state.groupBy});
  if(b.dataset.clear)update({[b.dataset.clear]:b.dataset.clear==='toolErrors'?false:b.dataset.clear==='search'?'':['minDuration','minCost','minTokens'].includes(b.dataset.clear)?null:'all'});
  if(b.dataset.run){if(innerWidth<=900)showEvidence();detailTab=b.dataset.openTrace?'trace':'transcript';update({selectedRunId:b.dataset.run});document.querySelector('.drawer .close-btn')?.focus();}
  if(b.dataset.agentBar)update({agent:b.dataset.agentBar,page:'runs',selectedRunId:null},{scroll:true});
  if(b.dataset.detailTab){detailTab=b.dataset.detailTab;renderDetail();document.querySelector(`[data-detail-tab="${detailTab}"]`)?.focus();}
  switch(b.dataset.action){
    case 'apply-draft':if(pendingDraft?.id===b.dataset.draftId)applyDraft();break;
    case 'cancel-draft':if(pendingDraft?.id===b.dataset.draftId){pendingDraft=null;renderChat();toast('Proposed change canceled.');}break;
    case 'toggle-alert':alerts=alerts.map(r=>r.id===b.dataset.ruleId?{...r,enabled:!r.enabled}:r);renderWorkspace();save();break;
    case 'toggle-collection':collectionRules=collectionRules.map(r=>r.id===b.dataset.ruleId?{...r,enabled:!r.enabled}:r);renderWorkspace();save();break;
    case 'open-workbook':openWorkbook(b.dataset.workbookId);break;
    case 'close-workbook':selectedWorkbookId=null;renderWorkspace();break;
    case 'open-workbook-section':openWorkbookSection(b.dataset.workbookId,b.dataset.sectionId);break;
    case 'remove-workbook':workbooks=workbooks.filter(w=>w.id!==b.dataset.workbookId);renderWorkspace();save();break;
    case 'sources':openSources();break;
    case 'close-sources':document.querySelector('#sources-dialog').close();break;
    case 'source-view':document.querySelector('#sources-dialog').close();update({...DEFAULT_STATE,page:b.dataset.source==='transcript'?'conversations':'runs',source:b.dataset.source,range:'all'},{scroll:true});break;
    case 'clear-imports':clearImports();break;
    case 'example-agent':loadExample();break;
    case 'import':openImport();break;
    case 'confirm-import':confirmImport();break;
    case 'cancel-import':document.querySelector('#import-dialog').close();pendingImport=null;break;
    case 'show-evidence':showEvidence();break;
    case 'hide-evidence':hideEvidence();break;
    case 'health':update({page:'overview',showHealth:true,selectedRunId:null},{scroll:true});if(innerWidth<=900)showEvidence();break;
    case 'reset':pendingDraft=null;update({...DEFAULT_STATE},{scroll:true});toast('Workspace filters reset.');break;
    case 'export':if(state.page==='alerts')download('signal-alert-rules.json',{exportedAt:new Date().toISOString(),rules:alerts});else if(state.page==='collection')download('signal-collection-rules.json',{exportedAt:new Date().toISOString(),rules:collectionRules});else if(state.page==='workbooks')download('signal-workbooks.json',{exportedAt:new Date().toISOString(),workbooks});else download('signal-runs.json',{exportedAt:new Date().toISOString(),filters:state,runs:filtered()});break;
    case 'export-run':download('signal-run.json',data.find(r=>r.id===state.selectedRunId));break;
    case 'close-detail':update({selectedRunId:null});break;
    case 'explain-run':if(innerWidth<=900)hideEvidence();ask('Explain this run and what happened');break;
    case 'clear-chat':messages=[];renderChat();save();document.querySelector('#chat-input').focus();break;

    case 'more-runs':runLimit+=20;renderWorkspace();break;
    case 'more-conversations':conversationLimit+=12;renderWorkspace();break;
  }
});
root.addEventListener('change',e=>{if(e.target.dataset.state){runLimit=12;conversationLimit=12;update({[e.target.dataset.state]:e.target.value});}});
let searchTimer;root.addEventListener('input',e=>{if(e.target.id==='run-search'){const value=e.target.value,position=e.target.selectionStart;clearTimeout(searchTimer);searchTimer=setTimeout(()=>{state.search=value.slice(0,1000);renderWorkspace();renderContext();save();const input=document.querySelector('#run-search');input?.focus();if(input?.type!=='search')input?.setSelectionRange(position,position);},220);}});
root.addEventListener('submit',e=>{if(e.target.id==='chat-form'){e.preventDefault();ask(document.querySelector('#chat-input').value);}});
root.addEventListener('keydown',e=>{if(e.target.id==='chat-input'&&e.key==='Enter'&&!e.shiftKey){e.preventDefault();ask(e.target.value);}if((e.key==='Enter'||e.key===' ')&&e.target.matches('[data-run],[data-agent-bar]')&&!e.target.matches('button')){e.preventDefault();e.target.dispatchEvent(new MouseEvent('click',{bubbles:true}));}});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){if(document.querySelector('#sources-dialog')?.open||document.querySelector('#import-dialog')?.open)return;if(state.selectedRunId)update({selectedRunId:null});else if(mobileCanvas){hideEvidence();}}if((e.metaKey||e.ctrlKey)&&e.key==='k'){e.preventDefault();if(innerWidth<=900)hideEvidence();document.querySelector('#chat-input').focus();}});
root.addEventListener('pointerover',e=>{const target=e.target.closest('[data-tip]');if(!target)return;document.querySelector('.chart-tip')?.remove();const tip=document.createElement('div');tip.className='chart-tip';tip.textContent=target.dataset.tip;target.closest('.chart-area').append(tip);});
root.addEventListener('pointerout',e=>{if(e.target.closest('[data-tip]'))document.querySelector('.chart-tip')?.remove();});
root.addEventListener('focusin',e=>{const target=e.target.closest('[data-tip]');if(target){document.querySelector('.chart-tip')?.remove();const tip=document.createElement('div');tip.className='chart-tip';tip.textContent=target.dataset.tip;target.closest('.chart-area').append(tip);}});
root.addEventListener('focusout',e=>{if(e.target.closest('[data-tip]'))document.querySelector('.chart-tip')?.remove();});
document.querySelector('#file-input').addEventListener('change',async e=>{
  const file=e.target.files?.[0];if(!file)return;
  try{
    if(file.size>5*1024*1024)throw new Error('Choose a file smaller than 5 MB.');
    const {runs,report}=parseLogFileWithReport(await file.text(),file.name);
    const collected=applyCollectionRules(runs,collectionRules);
    if(mergeAgentRuns(imported,collected.runs).runs.length>2000)throw new Error('The workspace supports up to 2,000 kept imported runs.');
    pendingImport={runs:collected.runs.map(r=>({...r,id:`import-${crypto.randomUUID()}`})),report,policyReport:collected.report,filename:file.name};
    document.querySelector('#sources-dialog')?.close();renderImportPreview();
  }catch(error){toast(error.message||'This file could not be imported.');}
  e.target.value='';
});
function applyDraft(){
  if(!pendingDraft)return;const proposal=pendingDraft;pendingDraft=null;
  if(proposal.kind==='alert'){
    const rule={...proposal.rule};alerts=[...alerts.filter(r=>r.id!==rule.id),rule];
    update({page:'alerts',showHealth:false,selectedRunId:null},{scroll:true});
    messages.push({role:'assistant',understood:'Your alert is ready to evaluate.',content:`Saved “${rule.name}”. It evaluates captured logs in its selected scope. The Alerts view shows the current result and supporting evidence; external delivery is not connected.`,suggestions:['Show agent alerts','Check monitoring coverage'],updated:'Alerts · rule saved'});
  }else if(proposal.kind==='workbook'){
    const workbook={...proposal.workbook,template:false};selectedWorkbookId=workbook.id;workbooks=[...workbooks.filter(w=>w.id!==workbook.id),workbook];
    update({page:'workbooks',showHealth:false,selectedRunId:null},{scroll:true});
    messages.push({role:'assistant',understood:'We can pick this investigation up later.',content:`Saved “${workbook.name}” with its question and view context. Open it from Workbooks whenever you want to return to the same investigation.`,suggestions:['Show workbooks','Compare latency by agent'],updated:'Workbooks · investigation saved'});
  }else if(proposal.kind==='collection'){
    const rule={...proposal.rule};collectionRules=[...collectionRules.filter(r=>r.agent!==rule.agent),rule];
    update({page:'collection',showHealth:false,selectedRunId:null},{scroll:true});
    messages.push({role:'assistant',understood:'Let’s keep the evidence that matters.',content:`Saved “${rule.name}”. This policy applies when new files are imported. The review step will show what was kept, omitted, sampled, or redacted before anything is added.`,suggestions:['Show collection rules','Check monitoring coverage','Can I trust this data?'],updated:'Collection rules · policy saved'});
  }
  renderChat();save();
}
function openWorkbook(id){
  const workbook=workbooks.find(w=>w.id===id);if(!workbook)return;
  selectedWorkbookId=id;update({page:'workbooks',showHealth:false,selectedRunId:null},{scroll:true});
  messages.push({role:'assistant',understood:`Back to ${workbook.name}.`,content:`The workbook keeps its saved questions and view context together. Each section uses its own source and filters with the records currently in this workspace. Open a supporting view to continue the investigation.`,suggestions:[`Add this view to workbook ${workbook.name}`,'Check monitoring coverage'],updated:'Workbooks · saved investigation opened'});renderChat();save();if(innerWidth<=900)showEvidence();
}
function openWorkbookSection(bookId,sectionId){
  const workbook=workbooks.find(w=>w.id===bookId);if(!workbook)return;
  const section=workbook.sections?.find(item=>item.id===sectionId)||{state:workbook.state,name:workbook.name,query:workbook.query};
  update({...DEFAULT_STATE,...section.state,page:['overview','runs','analytics','conversations'].includes(section.state?.page)?section.state.page:'analytics',selectedRunId:null},{scroll:true});
  messages.push({role:'assistant',understood:`Following ${section.name||workbook.name}.`,content:`I restored the section’s saved filters and source. ${section.query?`The saved question is “${section.query}”. `:''}The underlying records stay available beside our conversation.`,suggestions:['Show runs slower than 10s',`Add this view to workbook ${workbook.name}`],updated:`${pageLabel[state.page]} · supporting view restored`});renderChat();save();
}
function showEvidence(){mobileCanvas=true;document.querySelector('.shell').classList.add('canvas-open');document.querySelector('#main').scrollTo({top:0,behavior:'smooth'});renderDetail();}
function hideEvidence(){mobileCanvas=false;document.querySelector('.shell').classList.remove('canvas-open');document.querySelector('#chat-input').focus();}
function coverageTiles(health){
  const labels={outcomes:'Execution outcomes',duration:'Response timing',tokens:'Token usage',cost:'Recorded cost',transcripts:'Conversations'};
  return `<div class="coverage-grid">${Object.entries(labels).map(([key,label])=>{const c=health.coverage[key];return `<div class="coverage-tile"><div>${label}</div><strong>${c.notApplicable===health.total&&health.total?'N/A':`${c.captured}<span> / ${c.total}</span>`}</strong><div class="coverage-track"><i style="width:${c.percent??0}%"></i></div><small>${c.notApplicable===health.total&&health.total?'No language model used':c.captured===0?'Not recorded':c.captured===c.total?'Present in all records':'Present in some records'}</small></div>`;}).join('')}</div>`;
}
function healthPanel(runs){
  const health=inspectDataset(runs);
  return `<div class="health-intro"><span class="source-icon">${icon('shield')}</span><div><h2>${health.total?'Here’s what we have to work with.':'Nothing matches this view yet.'}</h2><p>${health.total?`${num(health.total)} captured records · ${num(health.messages)} messages · ${num(health.spans)} execution steps`:'Your source may contain data outside these filters. Clear the filters or bring in a log.'}</p></div></div>${coverageTiles(health)}<section class="panel health-checks"><div class="panel-head"><h2>What needs context</h2><span class="source-tag">Evidence only</span></div>${health.issues.length?health.issues.map(issue=>`<div class="health-issue">${icon(issue.severity==='warning'?'alert':'info')}<div><h3>${escape(issue.title)}</h3><p>${escape(issue.detail)}</p>${issue.runIds?.length?`<button class="text-btn" data-run="${escape(issue.runIds[0])}">${icon('document')}Inspect a supporting record</button>`:''}</div></div>`).join(''):'<div class="health-issue">'+icon('check')+'<div><h3>No capture gaps detected in the supplied fields</h3><p>This checks the records in view. It does not prove that earlier messages or external events were captured.</p></div></div>'}</section><div class="capture-note">${icon('info')}This checks captured data in your workspace. No live collector or external permissions are being tested.</div><button class="btn" data-action="sources">${icon('database')}Manage data sources</button>`;
}
function renderImportPreview(){
  const {runs,report,policyReport,filename}=pendingImport,health=inspectDataset(runs),dialog=document.querySelector('#import-dialog');
  dialog.innerHTML=`<div class="sources-header"><div><div class="eyebrow">REVIEW YOUR CAPTURE</div><h2 id="import-title">Your data is ready to explore.</h2></div><button class="close-btn" data-action="cancel-import" aria-label="Cancel import">${icon('close')}</button></div><div class="sources-body"><div class="import-file">${icon('document')}<div><strong>${escape(filename)}</strong><small>${escape(report.format)} · validated locally</small></div><span class="source-tag">Nothing uploaded</span></div><div class="import-receipt"><div><strong>${runs.length}</strong><span>records kept by policy</span></div><div><strong>${health.messages}</strong><span>messages captured</span></div><div><strong>${report.skippedEvents??0}</strong><span>context events skipped</span></div></div>${coverageTiles(health)}${health.firstTimestamp?`<p class="capture-note">Captured date range: ${dateLabel(health.firstTimestamp)} – ${dateLabel(health.lastTimestamp)}</p>`:''}${policyReport?`<div class="policy-receipt">${policyReport.received} received · ${policyReport.accepted} kept · ${policyReport.sampledOut} sampled out · ${policyReport.redactedFields} text fields redacted · ${policyReport.omittedMessages} messages omitted · ${policyReport.omittedSpans} tool steps omitted</div>`:''}${policyReport?.notes?.map(note=>`<p class="capture-note">${escape(note)}</p>`).join('')||''}${report.notes?.map(note=>`<p class="capture-note">${escape(note)}</p>`).join('')||''}${health.issues.slice(0,3).map(issue=>`<div class="import-capture-issue">${icon('info')}<span>${escape(issue.detail)}</span></div>`).join('')}<p class="capture-note">Missing measurements stay unknown. A validated file does not mean a live collector is connected.</p></div><div class="sources-footer"><span>${icon('shield')}Saved only in this browser</span><button class="btn btn-primary" data-action="confirm-import" ${runs.length?'':'disabled'}>Explore ${runs.length} ${runs.length===1?'record':'records'}</button></div>`;
  dialog.showModal();
}
function confirmImport(){
  if(!pendingImport)return;const {runs}=pendingImport;
  const merged=mergeAgentRuns(imported,runs);imported=merged.runs;data=[...SEED_RUNS,...imported];pendingImport=null;
  state={...DEFAULT_STATE,page:runs.some(r=>r.transcript.length)?'conversations':'runs',source:'imported',range:'all',runtime:runs.length&&runs.every(run=>run.runtime===runs[0].runtime)?runs[0].runtime||'all':'all',agent:runs.every(r=>r.agent===runs[0].agent)?runs[0].agent:'all'};
  conversationLimit=12;shell();
  messages.push({role:'assistant',understood:'Let’s start with what you’ve captured.',content:`I reviewed ${runs.length} records: ${merged.added} new, ${merged.updated} updated, and ${merged.unchanged} already available. I’ve kept their messages and recorded measurements together. You can ask what happened, inspect a conversation, or check what wasn’t captured.`,suggestions:['Can I trust this data?','Show conversations','Show cost'],updated:`${pageLabel[state.page]} · ${runs.length} ${runs.length===1?'record':'records'} ready`});renderChat();const persisted=save({restoreImports:true});toast(persisted?`${merged.added} new, ${merged.updated} updated, ${merged.unchanged} unchanged. Your original file is unchanged.`:'Added for this session only. Browser storage is full. Export your records to keep a copy.');
}
window.addEventListener('resize',()=>{if(state.selectedRunId)renderDetail();});
shell();
onboarding=createAgentConnection({escape,icon,initial:stored.connection,getRuns:()=>imported,getRules:()=>collectionRules,onSave:save,onSources:openSources,onError:toast,onData:(runs,receipt)=>{
  imported=runs;data=[...SEED_RUNS,...imported];
  if(receipt.first){
    state={...DEFAULT_STATE,page:'overview',range:'all',source:'imported',agent:receipt.agent.name,environment:receipt.agent.environment||'all',runtime:receipt.agent.runtime||'all',connectionId:receipt.sourceId||'all',serviceView:'outcomes'};
    const failures=getFilteredRuns(data,state).filter(run=>run.status==='error');
    const diagnosis=failures.length?interpretServiceQuery(`Why is ${receipt.agent.name} failing?`,state,data):null;
    messages.push({role:'assistant',understood:`${receipt.agent.name} is in view.`,content:`Connected the agent feed. ${receipt.added} new records and ${receipt.updated} updated records are saved in this browser. I’ll refresh the feed while this page is open. ${diagnosis?.response||'Ask about customer outcomes, tool failures, or agent versions.'}`,suggestions:['Show customer outcomes','Which tools failed?','Compare agent versions'],updated:'Overview · connected agent evidence'});
    shell();
  }else {renderWorkspace();if(state.selectedRunId)renderDetail();}
}});
onboarding.nodes();
const connectRequest=new URLSearchParams(location.search).get('connect');
if(connectRequest){try{const endpoint=validateEndpoint(connectRequest);const connected=onboarding.connection;if(connected?.endpoint!==endpoint){onboarding.setEndpoint(endpoint);openSources();}else if(state.connectionId!==connected.sourceId){update({...DEFAULT_STATE,page:'overview',source:'imported',range:'all',agent:connected.name,runtime:connected.runtime||'all',connectionId:connected.sourceId||'all',serviceView:'outcomes'},{scroll:true});}}catch(error){toast(error.message);}}

window.addEventListener('storage',event=>{
  if(event.key!==storageKey||!event.newValue)return;
  try{
    const shared=JSON.parse(event.newValue);if(!Array.isArray(shared.imported))return;
    imported=restoreCaptures(shared.imported);data=[...SEED_RUNS,...imported];
    if(Array.isArray(shared.alerts))alerts=shared.alerts;
    if(Array.isArray(shared.workbooks))workbooks=shared.workbooks;
    if(Array.isArray(shared.collectionRules)&&shared.collectionRules.length)collectionRules=shared.collectionRules;
    if(shared.connection===null)onboarding?.disconnect({persist:false});
    renderWorkspace();renderDetail();
  }catch{}
});
