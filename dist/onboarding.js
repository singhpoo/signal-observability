import {fetchAgentFeed,validateEndpoint,mergeAgentRuns,captureKey,BROWSER_AGENT_ENDPOINT} from './connection.js';
import {applyCollectionRules} from './collection.js';
import {classifyFailure} from './service.js';

/** Explicit opt-in browser polling. No key, proxy, or server upload is involved. */
export function createAgentConnection({escape,icon,initial,getRuns,getRules,onData,onSave,onError,onSources}){
  let connection=null,draft=null,busy=false,error='',timer=null,endpoint=BROWSER_AGENT_ENDPOINT;
  try{if(initial?.endpoint){endpoint=validateEndpoint(initial.endpoint);connection={endpoint,name:String(initial.name||'Agent').slice(0,120),sourceId:String(initial.sourceId||'').slice(0,120),runtime:['local-rules','openai-sdk'].includes(initial.runtime)?initial.runtime:null,lastSyncAt:typeof initial.lastSyncAt==='string'?initial.lastSyncAt:null,seen:Array.isArray(initial.seen)?initial.seen.filter(pair=>Array.isArray(pair)&&pair.length===2&&pair.every(value=>typeof value==='string'&&value.length<=512)).slice(-2000):[]};}}catch{}
  const local=()=>['localhost','127.0.0.1'].includes(location.hostname);
  const fresh=()=>connection?.lastSyncAt&&Date.now()-Date.parse(connection.lastSyncAt)<15000;
  function statusText(){return connection?`${connection.name} · ${error?'feed unavailable':busy?'checking feed':fresh()?'feed connected':'feed not recently checked'}${connection.lastSyncAt?` · last sync ${new Date(connection.lastSyncAt).toLocaleTimeString('en-US',{hour:'2-digit',minute:'2-digit',second:'2-digit'})}`:''}`:'No agent feed connected';}
  function nodes(){
    const target=document.querySelector('#agent-connection-badge');
    if(target)target.innerHTML=connection?`<button class="connection-nav ${error||!fresh()?'stale':''}" data-action="sources"><span class="connection-dot"></span>${escape(statusText())}</button>`:'';
    const status=document.querySelector('#agent-connection-status');if(status){status.textContent=error||statusText();status.classList.toggle('error',Boolean(error));}
    const dialog = document.querySelector('#sources-dialog');
    if (dialog?.open) {
      for (const button of dialog.querySelectorAll('[data-action="sync-agent"], [data-action="preview-agent"], [data-action="preview-browser-agent"]')) {
        button.disabled = busy;
      }
    }
  }
  function card(){
    const browserSource=endpoint===BROWSER_AGENT_ENDPOINT;
    return `<section class="onboard-card">
      <h3>${connection?'Your agent, connected.':'Bring your first agent into view.'}</h3>
      <p>${connection?'Keep the conversation and its supporting evidence together. New captures appear while this workspace is open.':'Try the customer service agent, then preview what it captured. The local workflow needs no API key.'}</p>
      ${connection?`<div class="connection-summary"><strong>${escape(connection.name)}</strong><br>${connection.endpoint===BROWSER_AGENT_ENDPOINT?'Captured in this browser':`<code>${escape(connection.endpoint)}</code>`}<div id="agent-connection-status" class="connection-status ${error?'error':''}">${escape(error||statusText())}</div><div class="connection-actions"><button class="btn" data-action="sync-agent" ${busy?'disabled':''}>Sync now</button><button class="text-btn" data-action="disconnect-agent">Disconnect · keep captures</button></div></div>`:'<ol class="onboarding-steps"><li>Open the customer agent and send a message.</li><li>Preview its captured conversations and tools.</li><li>Connect, then ask what needs attention.</li></ol>'}
      <div class="connection-actions"><a class="btn" href="care/" target="_blank" rel="noopener">Open customer agent ↗</a><button class="btn btn-primary" data-action="preview-browser-agent" ${busy?'disabled':''}>Preview this browser’s agent</button></div>
      <details class="connection-advanced" ${browserSource?'':'open'}><summary>Connect another agent feed</summary><label for="agent-endpoint">Agent feed URL</label><input class="onboard-input" id="agent-endpoint" type="text" value="${escape(endpoint)}" placeholder="http://127.0.0.1:4174/api/signal" autocomplete="off"><button class="btn" data-action="preview-agent" ${busy?'disabled':''}>${busy?'Checking agent…':'Preview agent data'}</button><p class="capture-note">Use a signal.agent.v1 feed that permits this Signal origin. API keys stay on the agent server.</p>${!local()?'<p class="capture-note">If the browser restricts a localhost feed, use local Signal or import an exported capture.</p>':''}</details>
      ${draft?`<div class="connection-summary"><strong>${escape(draft.agent.name)}</strong><br>${draft.runs.length} captured runs · ${draft.agent.runtime==='local-rules'?'local rules, no language model · ':''}${draft.agent.environment?escape(draft.agent.environment)+' environment':'environment not supplied'}${draft.agent.testData?' · test customer data':''}<br>${draft.runs.filter(run=>run.status==='error').length} execution failures · ${draft.runs.filter(run=>run.outcome&&run.outcome!=='unknown').length} reported customer outcomes<br>${draft.runs.some(run=>classifyFailure(run)?.kind==='api-quota')?'The provider reports exhausted API credits. A reachable feed does not mean requests are succeeding.':''}<div class="connection-actions" style="margin-top:12px"><button class="btn btn-primary" data-action="connect-agent">Connect and keep fresh</button><button class="text-btn" data-action="cancel-agent-preview">Cancel preview</button></div></div>`:''}
      ${!connection?`<div id="agent-connection-status" class="connection-status ${error?'error':''}">${escape(error||'Preview first. Nothing is saved until you connect.')}</div>`:''}
      <p class="capture-note"><button class="text-btn" data-action="example-agent">Preview a recorded Northstar capture</button> · actual local executions with fictional test requests.</p>
      <p class="capture-note">Captures stay in this browser. Collection rules apply to new or updated runs. Disconnecting keeps the evidence already captured.</p>
    </section>`;
  }
  async function preview(value){
    if(busy)return;endpoint=value||document.querySelector('#agent-endpoint')?.value||endpoint;busy=true;error='';nodes();
    try{draft=await fetchAgentFeed(endpoint);endpoint=draft.endpoint;}
    catch(cause){draft=null;error=cause.name==='TypeError'?'Cannot reach this agent feed. Start the agent, check its URL and CORS, or use local Signal for a localhost agent.':cause.message;}
    finally{busy=false;onSources();nodes();}
  }
  function accept(feed,{first=false}={}){
    const scopeChanged=first||Boolean(feed.agent.runtime&&connection?.runtime!==feed.agent.runtime);
    const seen=new Map(connection?.endpoint===feed.endpoint?connection.seen:[]);
    const incoming=feed.runs.filter(run=>seen.get(captureKey(run))!==run.captureFingerprint);
    const collected=applyCollectionRules(incoming,getRules());
    const merged=mergeAgentRuns(getRuns(),collected.runs);
    connection={endpoint:feed.endpoint,name:feed.agent.name,sourceId:feed.sourceId,runtime:feed.agent.runtime,lastSyncAt:new Date().toISOString(),seen:feed.runs.map(run=>[captureKey(run),run.captureFingerprint])};
    error='';
    if (first) { draft = null; endpoint = feed.endpoint; }
    if(scopeChanged||merged.added||merged.updated)onData(merged.runs,{first:scopeChanged,agent:feed.agent,sourceId:feed.sourceId,added:merged.added,updated:merged.updated,report:collected.report});
    if(scopeChanged||incoming.length)onSave({connectionChanged:first,restoreImports:first});nodes();return merged;
  }
  async function sync({ manual = false } = {}) {
    const dialogOpen = () => Boolean(document.querySelector('#sources-dialog')?.open);
    const reviewingSource = () => !manual && dialogOpen();
    if (busy || !connection || document.hidden || reviewingSource()) return;

    const selected = connection;
    let refreshPanel = false;
    busy = true;
    nodes();
    try {
      const feed = await fetchAgentFeed(selected.endpoint);
      if (selected !== connection || reviewingSource()) return;
      refreshPanel = manual && dialogOpen();
      if (refreshPanel) endpoint = document.querySelector('#agent-endpoint')?.value ?? endpoint;
      accept(feed);
    } catch (cause) {
      if (selected === connection && !reviewingSource()) {
        error = cause.name === 'TypeError' ? 'The feed is unavailable. Check the agent server and its allowed origins.' : cause.message;
      }
    } finally {
      busy = false;
      if (refreshPanel) onSources();
      nodes();
    }
  }
  function start(){clearInterval(timer);if(connection)timer=setInterval(()=>{void sync();},5000);}
  function disconnect({persist=true}={}){connection=null;draft=null;error='';clearInterval(timer);if(persist)onSave({connectionChanged:true});nodes();}
  function handleAction(action){
    if(action==='preview-browser-agent'){void preview(BROWSER_AGENT_ENDPOINT);return true;}
    if(action==='preview-agent'){void preview();return true;}
    if(action==='connect-agent'){if(draft){try{accept(draft,{first:true});start();document.querySelector('#sources-dialog')?.close();}catch(cause){error=cause.message;onSources();}}return true;}
    if (action === 'sync-agent') { void sync({ manual: true }); return true; }
    if(action==='disconnect-agent'){disconnect();onSources();return true;}
    if(action==='cancel-agent-preview'){draft=null;onSources();return true;}
    return false;
  }
  if(connection){start();setTimeout(()=>{void sync();},0);}nodes();
  document.addEventListener('visibilitychange',()=>{nodes();if(!document.hidden)void sync();});
  window.addEventListener('storage',event=>{if(event.key==='northstar-care-runs-v1'&&connection?.endpoint===BROWSER_AGENT_ENDPOINT)void sync();});
  return {card,handleAction,disconnect,nodes,coverageNote(){return connection?`<div class="run-context-note"><strong>${escape(statusText())}</strong><br>This verifies access to the feed only. Execution health, customer outcomes, and captured-field coverage are evaluated separately. <button class="text-btn" data-action="sources">Manage connection</button></div>`:'';},get persisted(){return connection?structuredClone(connection):null;},get connection(){return connection;},setEndpoint(value){endpoint=validateEndpoint(value);}};
}
