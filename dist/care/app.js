import {MODE,SIGNAL_URL} from './config.js';
import {runLocalSupport} from './core/agent.js';
import {scenarios} from './core/scenarios.js';

const messages=document.querySelector('#messages'),form=document.querySelector('#chat-form'),input=document.querySelector('#message'),send=document.querySelector('#send'),sampleButton=document.querySelector('#run-samples');
const storageKey='northstar-care-runs-v1';
let conversationId=null,busy=false,batch=false,history=[],sessionRuns=[];
const outcomeLabel={resolved:'Question answered',escalated:'Human review needed',needs_information:'Waiting for information',pending_approval:'Approval needed',unknown:'Outcome not established'};
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const duration=seconds=>seconds<.001?'<1ms':seconds<1?`${(seconds*1000).toFixed(1)}ms`:`${seconds.toFixed(2)}s`;
document.querySelector('.signal-link').href=SIGNAL_URL;
try{const stored=JSON.parse(localStorage.getItem(storageKey)||'{}');if(Array.isArray(stored.runs))sessionRuns=stored.runs.slice(-2000);}catch{}
function feed(){return {schema:'signal.agent.v1',agent:{name:'Northstar Care',environment:'test',testData:true,runtime:'local-rules',usageApplicable:false,model:'No language model'},runs:sessionRuns};}
function saveRun(run){sessionRuns.push(run);sessionRuns=sessionRuns.slice(-2000);try{localStorage.setItem(storageKey,JSON.stringify(feed()));}catch{bubble('Browser storage is unavailable. Download the capture before leaving this page to keep these runs.','error');}}
function bubble(content,role){const node=document.createElement('div');node.className=`bubble ${role}`;node.textContent=content;messages.append(node);messages.scrollTop=messages.scrollHeight;return node;}
function renderRun(run){
  const tools=run.spans.filter(span=>span.type==='tool');
  document.querySelector('#run-summary').innerHTML=`<dl><dt>Execution</dt><dd>${escape(run.status)}</dd><dt>Customer outcome</dt><dd>${escape(outcomeLabel[run.outcome])}</dd><dt>Measured duration</dt><dd>${duration(run.duration)}</dd><dt>API tokens / cost</dt><dd>Not applicable</dd><dt>Engine</dt><dd>Local rules & tools</dd><dt>Version</dt><dd>${escape(run.agentVersion)}</dd></dl>${tools.map(step=>`<div class="step ${step.status}"><span>${escape(step.name)}${step.attempt>1?` · retry ${step.attempt-1}`:''}</span><span>${step.status==='error'?'Failed':duration(step.duration)}</span></div>`).join('')}`;
}
async function ask(message,options={}){
  if(busy||!message.trim())return;busy=true;send.disabled=true;sampleButton.disabled=true;
  messages.querySelector('.welcome')?.remove();bubble(message,'user');input.value='';const pending=bubble('Looking into that…','assistant');
  try{
    const version=options.version||document.querySelector('#version').value;
    const simulateOutage=options.simulateOutage??document.querySelector('#outage').checked;
    let result;
    if(MODE==='browser'){
      result=await runLocalSupport(message,{version,history,conversationId,executionLocation:'browser',scenario:options.scenario||'interactive',fault:simulateOutage?'order_timeout':null});
      result.conversationId=result.run.conversationId;history=result.history;saveRun(result.run);
    }else{
      const response=await fetch('/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message,conversationId,version,simulateOutage,scenario:options.scenario})});
      result=await response.json();if(!response.ok)throw new Error(result.error||'Request failed.');
    }
    conversationId=result.conversationId;pending.textContent=result.reply;
    const tag=document.createElement('span');tag.className='outcome';tag.textContent=outcomeLabel[result.run.outcome];pending.append(tag);renderRun(result.run);
    if(result.run.status==='error')bubble(result.run.error,'error');
    return result;
  }catch(error){pending.remove();bubble(error.message,'error');}
  finally{busy=false;send.disabled=batch;sampleButton.disabled=batch;messages.scrollTop=messages.scrollHeight;if(!batch)input.focus();}
}
form.addEventListener('submit',event=>{event.preventDefault();if(!batch)void ask(input.value.trim());});
input.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();form.requestSubmit();}});
document.querySelectorAll('[data-prompt]').forEach(button=>button.addEventListener('click',()=>{input.value=button.dataset.prompt;input.focus();}));
document.querySelector('#new-chat').addEventListener('click',()=>{if(busy||batch)return;conversationId=null;history=[];messages.replaceChildren();bubble('Hi! What can I help you with?','assistant');input.focus();});
sampleButton.addEventListener('click',async()=>{
  if(busy||batch)return;batch=true;sampleButton.disabled=true;send.disabled=true;const version=document.querySelector('#version').value;
  for(const item of scenarios){conversationId=null;history=[];await ask(item.input,{version,scenario:item.id,simulateOutage:item.fault==='order_timeout'});}
  batch=false;sampleButton.disabled=false;send.disabled=false;bubble(`Captured six ${version} sample conversations. Open Signal to inspect their outcomes and tool steps.`,'assistant');
});
document.querySelector('#export').addEventListener('click',async()=>{
  const capture=MODE==='browser'?feed():await (await fetch('/api/signal')).json();
  const url=URL.createObjectURL(new Blob([JSON.stringify(capture,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='northstar-care-runs.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
});

document.querySelector('#view-feed').addEventListener('click',async()=>{
  try{
    const capture=MODE==='browser'?feed():await (await fetch('/api/signal')).json();
    const dialog=document.createElement('dialog');dialog.className='capture-dialog';dialog.setAttribute('aria-label','Captured agent feed');
    const heading=document.createElement('h2');heading.textContent='Captured agent feed';const close=document.createElement('button');close.textContent='Close capture';close.addEventListener('click',()=>dialog.close());
    const pre=document.createElement('pre');pre.textContent=JSON.stringify(capture,null,2);dialog.append(heading,close,pre);document.body.append(dialog);dialog.addEventListener('close',()=>dialog.remove(),{once:true});dialog.showModal();
  }catch(error){bubble(error.message,'error');}
});
