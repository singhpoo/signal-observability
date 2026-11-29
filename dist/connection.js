import {parseLogFileWithReport} from './import.js';
export const BROWSER_AGENT_ENDPOINT='browser:northstar-care';

const hash=value=>{let n=2166136261;for(const c of value)n=Math.imul(n^c.charCodeAt(0),16777619);return (n>>>0).toString(36);};
export function validateEndpoint(value){
  if(value===BROWSER_AGENT_ENDPOINT)return value;
  let url;try{url=new URL(String(value).trim());}catch{throw new Error('Enter a complete URL, such as http://127.0.0.1:4174/api/signal.');}
  const loopback=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  if(url.protocol!=='https:'&&!(url.protocol==='http:'&&loopback))throw new Error('Use HTTPS, or HTTP on localhost for a local agent.');
  if(url.username||url.password||url.search||url.hash)throw new Error('Use a credential-free endpoint without a query string or fragment. API keys belong on the agent server.');
  return url.href;
}
export function parseAgentFeed(text,endpoint){
  const url=validateEndpoint(endpoint);
  let feed;try{feed=JSON.parse(text);}catch{throw new Error('The agent did not return JSON. Check that the URL points to its Signal feed.');}
  if(feed?.schema!=='signal.agent.v1'||!feed.agent||typeof feed.agent.name!=='string'||!feed.agent.name.trim()||feed.agent.name.length>120||!Array.isArray(feed.runs))throw new Error('Expected a signal.agent.v1 feed with an agent name and a runs array.');
  if(feed.runs.some(run=>!run||!['id','originalId','run_id'].some(key=>typeof run[key]==='string'&&run[key].trim())||!['timestamp','created_at','started_at'].some(key=>run[key]!==null&&run[key]!==undefined)))throw new Error('Each feed run needs a stable string ID and a recorded timestamp so refreshing cannot duplicate it.');
  const sourceId=`agent-${hash(url)}`;
  const parsed=feed.runs.length?parseLogFileWithReport(JSON.stringify({runs:feed.runs}),'agent-feed.json'):{runs:[],report:{acceptedRuns:0,capturedMessages:0,notes:[]}};
  if(parsed.runs.some(run=>run.agent!==feed.agent.name))throw new Error('The feed contains runs for a different agent. Check the endpoint before connecting.');
  if(new Set(parsed.runs.map(identity)).size!==parsed.runs.length)throw new Error('The feed contains duplicate run IDs. Return one current record per completed run.');
  return {agent:{name:feed.agent.name,environment:['test','staging','production'].includes(feed.agent.environment)?feed.agent.environment:null,testData:feed.agent.testData===true,runtime:['local-rules','openai-sdk'].includes(feed.agent.runtime)?feed.agent.runtime:null},sourceId,endpoint:url,runs:parsed.runs.map(run=>({...run,connectedSourceId:sourceId,captureFingerprint:hash(fingerprint(run))})),report:parsed.report};
}
export async function fetchAgentFeed(endpoint){
  const url=validateEndpoint(endpoint);
  if(url===BROWSER_AGENT_ENDPOINT){
    const text=localStorage.getItem('northstar-care-runs-v1')||JSON.stringify({schema:'signal.agent.v1',agent:{name:'Northstar Care',environment:'test',testData:true,runtime:'local-rules'},runs:[]});
    if(new TextEncoder().encode(text).length>5*1024*1024)throw new Error('The browser capture exceeds 5 MB. Export and clear older agent captures first.');
    return parseAgentFeed(text,url);
  }
  const response=await fetch(url,{signal:AbortSignal.timeout(8000),credentials:'omit',cache:'no-store',redirect:'error',headers:{Accept:'application/json'}});
  if(!response.ok)throw new Error(`The agent returned HTTP ${response.status}. Check that its Signal feed is running and permits this Signal origin.`);
  const reader=response.body.getReader();let size=0,parts=[];
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>5*1024*1024){await reader.cancel();throw new Error('The agent feed exceeds 5 MB. Return a smaller batch of recent runs.');}parts.push(value);}
  const bytes=new Uint8Array(size);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.byteLength;}
  return parseAgentFeed(new TextDecoder().decode(bytes),url);
}
const identity=run=>run.originalId?`${run.agent}\0${run.originalId}`:run.traceId?`${run.agent}\0${run.traceId}`:`${run.agent}\0${hash(JSON.stringify([run.timestamp,run.title,run.transcript]))}`;
export const captureKey=run=>identity(run);
const fingerprint=run=>{const {id,connectedSourceId,...content}=run;return JSON.stringify(content);};
/** Upsert by supplied identity; refreshes never multiply the same captured run. */
export function mergeAgentRuns(existing,incoming){
  const runs=existing.map(run=>({...run})),positions=new Map(runs.map((run,index)=>[identity(run),index]));let added=0,updated=0,unchanged=0;
  for(let value of incoming){
    const key=identity(value),index=positions.get(key);
    if(index!==undefined){
      if(!value.connectedSourceId&&runs[index].connectedSourceId)value={...value,connectedSourceId:runs[index].connectedSourceId,captureFingerprint:runs[index].captureFingerprint};
      if(fingerprint(runs[index])===fingerprint(value)&&runs[index].connectedSourceId===value.connectedSourceId){unchanged++;continue;}
      runs[index]={...value,id:runs[index].id};updated++;
    }else{positions.set(key,runs.length);runs.push({...value,id:`import-${crypto.randomUUID()}`});added++;}
  }
  if(runs.length>2000)throw new Error('This browser workspace has reached 2,000 imported records. Export or remove older records before syncing more.');
  return {runs,added,updated,unchanged};
}
