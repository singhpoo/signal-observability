import {parseLogFile} from './import.js';
import {mergeAgentRuns,captureKey} from './connection.js';
export const WORKSPACE_KEY='signal-workspace-v2';
const LEGACY_KEY='signal-workspace-v1';
const object=value=>value&&typeof value==='object'&&!Array.isArray(value);
function decode(text){try{const value=JSON.parse(text||'{}');return object(value)?value:{};}catch{return {};}}
export function readWorkspace(storage){const current=storage.getItem(WORKSPACE_KEY);return decode(current===null?storage.getItem(LEGACY_KEY):current);}
export function restoreCaptures(records){
  if(!Array.isArray(records)||!records.length)return [];
  return parseLogFile(JSON.stringify(records),'saved-captures.json').map((run,index)=>({...run,id:typeof records[index]?.id==='string'&&/^import-[a-zA-Z0-9-]{1,150}$/.test(records[index].id)?records[index].id:`import-${crypto.randomUUID()}`}));
}
/** Preserve newer captures/configuration when another tab saves a stale snapshot. */
export function writeWorkspace(storage,snapshot,{replaceImports=false,restoreImports=false,connectionChanged=false}={}){
  const latest=decode(storage.getItem(WORKSPACE_KEY));
  const previous=restoreCaptures(latest.imported),current=snapshot.imported||[];
  const removed=new Set(Array.isArray(latest.removedCaptureKeys)?latest.removedCaptureKeys.filter(key=>typeof key==='string'):[]);
  if(replaceImports)for(const run of previous)if(!current.some(value=>captureKey(value)===captureKey(run)))removed.add(captureKey(run));
  if(restoreImports)for(const run of current)removed.delete(captureKey(run));
  const knownIds=new Map([...current,...previous].map(run=>[captureKey(run),run.id]));
  const imported=(replaceImports?current:mergeAgentRuns(previous,current).runs).filter(run=>!removed.has(captureKey(run))).map(run=>({...run,id:knownIds.get(captureKey(run))||run.id}));
  const connection=connectionChanged||!Object.hasOwn(latest,'connection')||latest.connection?.endpoint===snapshot.connection?.endpoint?snapshot.connection:latest.connection;
  const result={...snapshot,imported,connection:connection||null,formatVersion:2,revision:(Number(latest.revision)||0)+1,removedCaptureKeys:[...removed].slice(-4000)};
  storage.setItem(WORKSPACE_KEY,JSON.stringify(result));return result;
}
